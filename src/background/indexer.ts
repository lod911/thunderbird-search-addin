// Der Einleser: füllt das Suchverzeichnis aus Thunderbird und hält es aktuell. Zuerst kommt alles
// von der Platte (sofort suchbar), dann der Abgleich: Kontakte, Kalender, Kopfdaten der Mails, und
// im Hintergrund je Konto der Fliesstext und der Inhalt der Anhänge.
import {
  attachmentDoc,
  attachmentKey,
  contactDoc,
  firmsOf,
  fullTitle,
  itemDoc,
  type MailPlace,
  mailDoc,
  parseAddress,
  readParts,
  sameHead,
} from '../core/convert'
import { extensionOf, SearchIndex } from '../core/engine'
import { extractText, isReadable, type PdfReader } from '../core/extract/extract'
import { type Activity, paceOf, restAfter } from '../core/pace'
import { SyncLog, withTimeout } from '../core/sync-log'
import { ARTEN, type Art, type Doc } from '../core/types'
import type { AccountInfo, AccountStatus, Settings, Status } from '../shared/protocol'
import type { Store } from './store'
import type { Tb, TbAccount, TbFolder, TbHeader, TbList } from './tb'

const FLUSH_MS = 1500
const FLUSH_COUNT = 300
const NOTIFY_MS = 300
const PAGE = 400
/** So viele Fehler in Folge, dann gilt der Server als nicht erreichbar */
const MAX_FAILS = 6
/** So lange darf Thunderbird für eine Mail, einen Anhang oder eine Liste brauchen */
export const READ_TIMEOUT_MS = 30_000
/** Nach dieser Zeit versucht ein Konto es von selbst wieder, dessen Server nicht antwortete */
export const RETRY_MS = 120_000
/** Nach dem Start holt Thunderbird bald Mails ab: So lange hält sich der Abgleich zurück */
export const START_GRACE_MS = 15_000
/** So lange nach der letzten Änderung an seinen Ordnern gilt ein Konto noch als beschäftigt */
export const SETTLE_MS = 10_000
/** Abstand der Blicke darauf, ob das Warten vorbei ist */
const WAIT_MS = 500
/** So lange gilt eine Auskunft über Thunderbirds Abholen */
const ACTIVITY_MS = 1000
/** Antwortet ein Schritt so lange nicht, kommt inzwischen das nächste Konto an die Reihe */
const TURN_LIMIT_MS = 2000
/** So lange liest ein Schritt kurze Mails am Stück; sonst wäre die Pause viel länger als das Lesen */
const SLICE_MS = 75
/** So viele Mails auf einmal: Liegt ihr Text auf dem Gerät? */
const LOCAL_BATCH = 200
/** Nur diese Konten holt Thunderbird vom Server ab */
const ONLINE_TYPES = new Set(['imap', 'pop3'])

const clock = (ms: number): string =>
  new Date(ms).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)
const JUNK = new Set(['junk', 'trash'])

const pause = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

type Kind = 'texts' | 'files'
/** Mails ohne Text und Anhänge ohne Inhalt, die neuesten zuletzt (von hinten wird genommen) */
type Lane = Record<Kind, string[]>

const KINDS: readonly Kind[] = ['texts', 'files']
const emptyLane = (): Lane => ({ texts: [], files: [] })

interface Queue {
  status: AccountStatus
  /** Noch nicht gefragt, ob der Text schon auf dem Gerät liegt */
  open: Lane
  /** Liegt auf dem Gerät */
  local: Lane
  /** Liegt nur auf dem Server: kommt nach allem Lokalen */
  remote: Lane
  /** So viele Mails am Ende von `open.texts` kamen eben erst an */
  fresh: number
  /** Zählt, wie oft die Reihen neu gefüllt wurden */
  round: number
  /** Was der User gerade braucht, kommt zuerst */
  urgent: string[]
  isRunning: boolean
  fails: number
  /** Was in Folge scheiterte: Antwortet der Server nicht, lag es nicht an diesen Einträgen */
  failedInRow: string[]
  retry: ReturnType<typeof setTimeout> | null
}

function setOpen(queue: Queue, open: Lane): void {
  queue.open = open
  queue.local = emptyLane()
  queue.remote = emptyLane()
  queue.fresh = 0
  queue.round += 1
}

const leftOf = (queue: Queue, kind: Kind): number =>
  queue.open[kind].length + queue.local[kind].length + queue.remote[kind].length

const readPdf: PdfReader = async (bytes, maxChars) => {
  const { pdfText } = await import('./pdf-text')
  return pdfText(bytes, maxChars)
}

export class Indexer {
  readonly index = new SearchIndex()
  readonly log = new SyncLog()
  private state: Status['state'] = 'laden'
  private readonly ids = new Map<string, number>()
  private readonly byFolder = new Map<string, Set<string>>()
  private readonly places = new Map<string, MailPlace>()
  private readonly queues = new Map<string, Queue>()
  private readonly accountOf = new Map<string, string>()
  private readonly inFlight = new Map<string, Promise<void>>()
  private readonly failed = new Set<string>()
  /** Ordner, deren Liste nicht kam: Kennung → Name */
  private readonly failedFolders = new Map<string, string>()
  private firms: { byAddress: Map<string, string>; own: Set<string> } = {
    byAddress: new Map(),
    own: new Set(),
  }
  private tagNames = new Map<string, string>()
  private dirtyDocs = new Map<string, Doc>()
  private dirtyTexts = new Map<string, string>()
  private removed = new Set<string>()
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private notifyTimer: ReturnType<typeof setTimeout> | null = null
  private readonly dirty = new Set<string>()
  private syncRun = 0
  private isSyncing = false
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private accounts: TbAccount[] = []
  private isSyncingDirty = false
  /** Die jüngste Auskunft, auch wenn sie noch unterwegs ist: Alle Konten warten auf dieselbe */
  private activity: Promise<Activity> = Promise.resolve({ busy: [], idleMs: null })
  private activityAt = Number.NEGATIVE_INFINITY
  private graceUntil = 0
  /** Wann sich in einem Konto zuletzt die Zahl der Mails änderte */
  private readonly arrivals = new Map<string, number>()
  /** Konten, die gerade warten, und worauf */
  private readonly waits = new Map<string, 'fetching' | 'user'>()
  /** Gedrosselt liest immer nur ein Konto: Der nächste Schritt beginnt nach diesem */
  private turn: Promise<void> = Promise.resolve()
  onChange: () => void = () => {}

  constructor(
    private readonly tb: Tb,
    private readonly store: Store,
    private settings: Settings,
    private readonly options: { graceMs: number } = { graceMs: START_GRACE_MS },
  ) {}

  // ---------- Start ----------

  async start(): Promise<void> {
    await this.store.eachDocs((docs) => {
      for (const doc of docs) this.track(doc)
    })
    this.notify()
    await this.store.eachTexts(async (keys, texts) => {
      keys.forEach((key, i) => {
        this.index.setText(key, texts[i] ?? '')
      })
      this.notify()
      await pause()
    })
    this.graceUntil = Date.now() + this.options.graceMs
    this.listen()
    await this.sync()
  }

  /** Nimmt einen Eintrag von der Platte ins Verzeichnis */
  private track(doc: Doc): void {
    this.index.put(doc)
    if (doc.art === 'mail' && doc.ref.folderId) this.folderKeys(doc.ref.folderId).add(doc.key)
  }

  private folderKeys(folderId: string): Set<string> {
    let keys = this.byFolder.get(folderId)
    if (!keys) {
      keys = new Set()
      this.byFolder.set(folderId, keys)
    }
    return keys
  }

  private listen(): void {
    const { tb } = this
    const later = (name: string, ms: number, run: () => Promise<void>) => () => {
      const old = this.timers.get(name)
      if (old) clearTimeout(old)
      this.timers.set(
        name,
        setTimeout(() => {
          this.timers.delete(name)
          run().catch((error: unknown) => console.error(`[Linus-Suche] ${name}`, error))
        }, ms),
      )
    }
    const resync = later('Abgleich', 3000, () => this.sync())
    tb.folders.onCreated.addListener(resync)
    tb.folders.onRenamed.addListener(resync)
    tb.folders.onMoved.addListener(resync)
    tb.folders.onDeleted.addListener(resync)
    // Ändert sich die Zahl der Mails eines Ordners, wird nur dieser Ordner neu abgeglichen:
    // So kommen auch gesendete, verschobene und gelöschte Mails ohne Verzug ins Verzeichnis
    const folderChanged = later('Ordner', 1500, () => this.syncDirty())
    tb.folders.onFolderInfoChanged.addListener((folder, info) => {
      // Gelesen, ungelesen und mit Stern meldet `onUpdated` je Mail
      if (info && info.totalMessageCount === undefined) return
      if (folder.accountId) this.arrivals.set(folder.accountId, Date.now())
      this.dirty.add(folder.id ?? `${folder.accountId}:/${folder.path}`)
      folderChanged()
    })
    const contacts = later('Kontakte', 2000, () => this.syncContacts())
    tb.contacts.onCreated.addListener(contacts)
    tb.contacts.onUpdated.addListener(contacts)
    tb.contacts.onDeleted.addListener(contacts)
    tb.searchTools.onCalendarChanged.addListener(later('Kalender', 1200, () => this.syncCalendar()))
    const safely = (name: string, run: () => Promise<void>) =>
      void run().catch((error: unknown) => console.error(`[Linus-Suche] ${name}`, error))
    tb.messages.onNewMailReceived.addListener((_folder, list) => {
      safely('Neue Mail', () => this.each(list, (header) => this.arrived(header)))
    }, true)
    tb.messages.onUpdated.addListener((header) => {
      const place = this.placeOf(header)
      if (place) this.mergeHead(this.headDoc(header, place, false), header.id)
    })
    tb.messages.onDeleted.addListener((list) => {
      safely('Gelöscht', () =>
        this.each(list, async (header) => {
          const place = this.placeOf(header)
          if (place) this.removeMail(this.headDoc(header, place, false).key)
        }),
      )
    })
    tb.messages.onMoved.addListener((original, moved) => {
      safely('Verschoben', () => this.carry(original, moved, true))
    })
    tb.messages.onCopied.addListener((original, copied) => {
      safely('Kopiert', () => this.carry(original, copied, false))
    })
  }

  private async each(list: TbList, run: (header: TbHeader) => Promise<void> | void): Promise<void> {
    let page = list
    for (;;) {
      for (const header of page.messages) await run(header)
      if (!page.id) return
      page = await withTimeout(this.tb.messages.continueList(page.id), READ_TIMEOUT_MS)
    }
  }

  // ---------- Rücksicht auf Thunderbird ----------

  private async currentActivity(): Promise<Activity> {
    if (Date.now() - this.activityAt >= ACTIVITY_MS) {
      this.activityAt = Date.now()
      // Ohne Auskunft gilt Thunderbird als ruhig: Der Abgleich bliebe sonst stehen
      this.activity = withTimeout(this.tb.searchTools.mailActivity(), TURN_LIMIT_MS).catch(() => ({
        busy: [],
        idleMs: null,
      }))
    }
    const activity = await this.activity
    const now = Date.now()
    const recent = this.accounts
      .filter(({ id, type }) => {
        if (!ONLINE_TYPES.has(type)) return false
        const arrivedAt = this.arrivals.get(id) ?? Number.NEGATIVE_INFINITY
        return now < this.graceUntil || now - arrivedAt < SETTLE_MS
      })
      .map(({ id }) => id)
    return { ...activity, busy: [...new Set([...activity.busy, ...recent])] }
  }

  /** Das Tempo für den nächsten Schritt dieses Kontos; `null`: Es muss warten */
  private async paceFor(accountId: string, isRemote = false): Promise<'slow' | 'fast' | null> {
    const pace = paceOf(this.settings, await this.currentActivity(), accountId, isRemote)
    if (pace === 'slow' || pace === 'fast') {
      if (this.waits.delete(accountId)) this.notify()
      return pace
    }
    if (this.waits.get(accountId) !== pace) {
      this.waits.set(accountId, pace)
      this.notify()
    }
    return null
  }

  /** Ein Schritt des Abgleichs. Gedrosselt kommt je einer an die Reihe, danach folgt eine Pause. */
  private async step<T>(pace: 'slow' | 'fast', run: () => Promise<T>): Promise<T> {
    if (pace === 'fast') return run()
    const before = this.turn
    let release = () => {}
    this.turn = new Promise((resolve) => {
      release = resolve
    })
    await before
    const begin = Date.now()
    const limit = setTimeout(release, TURN_LIMIT_MS)
    try {
      return await run()
    } finally {
      clearTimeout(limit)
      setTimeout(release, restAfter(Date.now() - begin))
    }
  }

  /** Liest einen Ordner, sobald und so schnell es die Einstellungen erlauben */
  private async readFolderInTurn(place: MailPlace): Promise<void> {
    const accountId = this.accountOf.get(place.folderId) ?? ''
    for (;;) {
      const pace = await this.paceFor(accountId)
      if (pace) {
        await this.step(pace, () => {
          // Was sich bis hierher änderte, liest dieser Schritt mit
          this.dirty.delete(place.folderId)
          return this.readFolder(place)
        })
        return
      }
      await pause(WAIT_MS)
    }
  }

  // ---------- Abgleich ----------

  /** Gleicht alles mit Thunderbird ab. Läuft schon ein Abgleich, folgt danach ein weiterer. */
  async sync(): Promise<void> {
    this.syncRun += 1
    if (this.isSyncing) return
    this.isSyncing = true
    try {
      let run = 0
      while (run !== this.syncRun) {
        run = this.syncRun
        this.state = 'abgleich'
        this.notify()
        await this.syncOnce()
      }
    } finally {
      this.isSyncing = false
      this.settle()
    }
    await this.syncDirty()
  }

  /** Gleicht nur die Ordner ab, in denen sich etwas getan hat; nach einem laufenden Abgleich */
  private async syncDirty(): Promise<void> {
    if (this.isSyncing || this.isSyncingDirty) return
    const touched = new Set<string>()
    this.isSyncingDirty = true
    try {
      for (const id of this.dirty) {
        this.dirty.delete(id)
        const place = this.places.get(id)
        if (!place) continue
        await this.readFolderInTurn(place)
        touched.add(this.accountOf.get(id) ?? '')
      }
    } finally {
      this.isSyncingDirty = false
    }
    if (touched.size === 0) return
    for (const accountId of touched) {
      const queue = this.queues.get(accountId)
      if (!queue) continue
      this.fillQueue(accountId, queue)
      this.work(queue)
    }
    this.settle()
  }

  private async syncOnce(): Promise<void> {
    const { tb } = this
    const tags = await (tb.messages.tags?.list?.() ??
      tb.messages.listTags?.() ??
      Promise.resolve([]))
    this.tagNames = new Map(tags.map((tag) => [tag.key, tag.tag]))
    this.accounts = await tb.accounts.list(true)
    this.firms.own = new Set(
      this.accounts.flatMap((account) =>
        account.identities.map((each) => each.email.toLowerCase()),
      ),
    )
    await this.syncContacts()
    await this.syncCalendar()

    const excluded = new Set(this.settings.excludedAccounts)
    const wanted = this.accounts.filter(
      (account) => !excluded.has(account.id) && account.type !== 'nntp',
    )
    const folders = new Set<string>()
    this.places.clear()
    for (const account of wanted) {
      const roots = account.rootFolder?.subFolders ?? account.folders ?? []
      this.walk(account, roots, '', false, folders)
    }
    // Ordner und Konten, die es nicht mehr gibt
    for (const [folderId, keys] of this.byFolder) {
      if (folders.has(folderId)) continue
      for (const key of [...keys]) this.removeMail(key)
      this.byFolder.delete(folderId)
    }
    for (const id of [...this.queues.keys()]) {
      if (!wanted.some((account) => account.id === id)) this.queues.delete(id)
    }
    await Promise.all(wanted.map((account) => this.syncAccount(account)))
  }

  private walk(
    account: TbAccount,
    list: readonly TbFolder[],
    parent: string,
    isJunkAbove: boolean,
    out: Set<string>,
  ): void {
    for (const folder of list) {
      const folderId = folder.id ?? `${account.id}:/${folder.path}`
      const name = parent ? `${parent}/${folder.name ?? ''}` : (folder.name ?? folder.path)
      const use = folder.specialUse ?? (folder.type ? [folder.type] : [])
      const isJunk = isJunkAbove || use.some((each) => JUNK.has(each))
      // Gespeicherte Suchen zeigen nur Mails anderer Ordner: Die stehen dort schon
      if (!folder.isVirtual) {
        this.places.set(folderId, { folderId, account: account.name, folder: name, isJunk })
        this.accountOf.set(folderId, account.id)
        out.add(folderId)
      }
      if (folder.subFolders?.length) this.walk(account, folder.subFolders, name, isJunk, out)
    }
  }

  private queue(account: TbAccount): Queue {
    let queue = this.queues.get(account.id)
    if (!queue) {
      queue = {
        status: {
          id: account.id,
          name: account.name,
          phase: 'wartet',
          done: 0,
          total: 0,
          mails: 0,
          note: '',
          current: '',
          since: 0,
          failed: 0,
          failedFolders: [],
        },
        open: emptyLane(),
        local: emptyLane(),
        remote: emptyLane(),
        fresh: 0,
        round: 0,
        urgent: [],
        isRunning: false,
        fails: 0,
        failedInRow: [],
        retry: null,
      }
      this.queues.set(account.id, queue)
    }
    queue.status.name = account.name
    return queue
  }

  private async syncAccount(account: TbAccount): Promise<void> {
    const queue = this.queue(account)
    const folders = [...this.places.values()].filter(
      (place) => this.accountOf.get(place.folderId) === account.id,
    )
    // Dasselbe Objekt behalten: Ein laufendes Einlesen schreibt seinen Stand hinein
    Object.assign(queue.status, { phase: 'liste', done: 0, total: folders.length, note: '' })
    this.log.add(account.name, 'info', `Abgleich beginnt: ${folders.length} Ordner`)
    this.notify()
    for (const place of folders) {
      queue.status.current = place.folder
      queue.status.since = Date.now()
      await this.readFolderInTurn(place)
      queue.status.done += 1
      this.notify()
    }
    queue.status.current = ''
    this.fillQueue(account.id, queue)
    this.log.add(
      account.name,
      'info',
      `${queue.status.mails} Mails im Verzeichnis; Text fehlt bei ${leftOf(queue, 'texts')}, Inhalt bei ${leftOf(queue, 'files')} Anhängen`,
    )
    this.work(queue)
  }

  /** Liest einen Ordner und merkt, wenn seine Liste nicht kam */
  private async readFolder(place: MailPlace): Promise<boolean> {
    try {
      await this.syncFolder(place)
      this.failedFolders.delete(place.folderId)
      return true
    } catch (error) {
      console.error('[Linus-Suche] Ordner nicht gelesen', place.folder, error)
      this.failedFolders.set(place.folderId, place.folder)
      this.log.add(place.account, 'fehler', `Ordner ${place.folder}: ${reasonOf(error)}`)
      return false
    }
  }

  private failedFoldersOf(accountId: string): string[] {
    const names: string[] = []
    for (const [folderId, name] of this.failedFolders) {
      if (this.accountOf.get(folderId) === accountId) names.push(name)
    }
    return names
  }

  // Ob eine Mail Anhänge hat, zeigt sich beim Lesen ihres Textes. Thunderbirds Abfrage nach
  // Anhängen liest dafür jede Mail des Ordners ganz: In grossen Ordnern kam die Antwort nie.
  private async syncFolder(place: MailPlace): Promise<void> {
    const { tb } = this
    const seen = new Set<string>()
    const list = await withTimeout(
      tb.messages.query({ folderId: place.folderId, messagesPerPage: PAGE }),
      READ_TIMEOUT_MS,
    )
    await this.each(list, (header) => {
      const doc = this.headDoc(header, place, false)
      seen.add(doc.key)
      this.mergeHead(doc, header.id)
    })
    for (const key of [...this.folderKeys(place.folderId)]) {
      if (!seen.has(key)) this.removeMail(key)
    }
    await pause()
  }

  /** Konto und Ordner zu einer Ordner-Kennung, wie sie im Verzeichnis heissen */
  placeById(folderId: string): MailPlace | undefined {
    return this.places.get(folderId)
  }

  private placeOf(header: TbHeader): MailPlace | undefined {
    const folder = header.folder
    if (!folder) return undefined
    return this.places.get(folder.id ?? `${folder.accountId}:/${folder.path}`)
  }

  private headDoc(header: TbHeader, place: MailPlace, hasFiles: boolean): Doc {
    const doc = mailDoc(
      {
        headerMessageId: header.headerMessageId,
        subject: header.subject,
        author: header.author,
        recipients: [...header.recipients, ...header.ccList, ...header.bccList],
        date: header.date instanceof Date ? header.date.getTime() : new Date(header.date).getTime(),
        size: header.size,
        tags: header.tags.map((key) => this.tagNames.get(key) ?? key),
        isRead: header.read,
        isFlagged: header.flagged,
        isJunk: header.junk,
      },
      place,
      this.firms,
    )
    doc.anh = hasFiles
    return doc
  }

  /** Neue Kopfdaten; was schon aus dem Text der Mail bekannt ist, bleibt */
  private mergeHead(doc: Doc, id: number): void {
    this.ids.set(doc.key, id)
    const old = this.index.get(doc.key)?.doc
    if (old?.textDa) {
      doc.textDa = true
      doc.anh = old.anh
      if (old.dateien) doc.dateien = old.dateien
      if (old.verschl) doc.verschl = true
      if (old.sign) doc.sign = true
    } else if (old?.anh) doc.anh = true
    if (old) doc.titel = fullTitle(doc.titel, old.titel)
    if (old && sameHead(old, doc) && old.anh === doc.anh) return
    this.put(doc)
    if (doc.ref.folderId) this.folderKeys(doc.ref.folderId).add(doc.key)
    // Die Anhänge tragen Kennzeichen ihrer Mail mit
    if (old && Boolean(old.junk) !== Boolean(doc.junk)) {
      for (const file of doc.dateien ?? []) {
        const child = this.index.get(attachmentKey(doc.key, file.part))?.doc
        if (child)
          this.put({ ...attachmentDoc(doc, file), textDa: child.textDa, lesbar: child.lesbar })
      }
    }
  }

  private async arrived(header: TbHeader): Promise<void> {
    const place = this.placeOf(header)
    if (!place) return
    const doc = this.headDoc(header, place, false)
    this.mergeHead(doc, header.id)
    const queue = this.queues.get(this.accountOf.get(place.folderId) ?? '')
    // Betreff und Absender sind schon zu finden; der Text wartet wie alles andere
    if (!queue || this.index.get(doc.key)?.doc.textDa) return
    queue.open.texts.push(doc.key)
    queue.fresh += 1
    this.work(queue)
  }

  /** Verschobene und kopierte Mails nehmen ihren Text mit, statt ihn neu zu holen */
  private async carry(original: TbList, target: TbList, isMove: boolean): Promise<void> {
    const from: TbHeader[] = []
    const to: TbHeader[] = []
    await this.each(original, (header) => void from.push(header))
    await this.each(target, (header) => void to.push(header))
    await this.flush()
    for (const [i, header] of to.entries()) {
      const place = this.placeOf(header)
      const source = from[i]
      const sourcePlace = source ? this.placeOf(source) : undefined
      const oldKey =
        source && sourcePlace ? this.headDoc(source, sourcePlace, false).key : undefined
      const old = oldKey ? this.index.get(oldKey)?.doc : undefined
      if (place) {
        const doc = this.headDoc(header, place, Boolean(old?.anh))
        if (old?.textDa && oldKey) {
          doc.textDa = true
          if (old.dateien) doc.dateien = old.dateien
          if (old.verschl) doc.verschl = true
          if (old.sign) doc.sign = true
          this.ids.set(doc.key, header.id)
          this.put(doc, (await this.store.text(oldKey)) ?? '')
          this.folderKeys(place.folderId).add(doc.key)
          for (const file of old.dateien ?? []) {
            const childKey = attachmentKey(oldKey, file.part)
            const child = this.index.get(childKey)?.doc
            if (!child) continue
            const copy = { ...attachmentDoc(doc, file), textDa: child.textDa, lesbar: child.lesbar }
            this.put(copy, child.textDa ? ((await this.store.text(childKey)) ?? '') : undefined)
          }
        } else this.mergeHead(doc, header.id)
      }
      if (isMove && oldKey) this.removeMail(oldKey)
    }
  }

  private removeMail(key: string): void {
    const doc = this.index.get(key)?.doc
    if (!doc) return
    for (const file of doc.dateien ?? []) this.drop(attachmentKey(key, file.part))
    this.drop(key)
    this.ids.delete(key)
    if (doc.ref.folderId) this.byFolder.get(doc.ref.folderId)?.delete(key)
  }

  async syncContacts(): Promise<void> {
    const books = await this.tb.addressBooks.list(true)
    const seen = new Set<string>()
    const byAddress = new Map<string, string>()
    for (const book of books) {
      for (const contact of book.contacts ?? []) {
        if (contact.type !== 'contact') continue
        const doc = contactDoc({
          id: contact.id,
          bookId: book.id,
          book: book.name,
          properties: contact.properties,
        })
        seen.add(doc.key)
        const firm = doc.firma[0]
        if (firm) for (const adr of doc.an) byAddress.set(adr, firm)
        this.putIfChanged(doc)
      }
    }
    const old = this.firms.byAddress
    const isSame =
      old.size === byAddress.size && [...byAddress].every(([adr, firm]) => old.get(adr) === firm)
    this.firms.byAddress = byAddress
    this.sweep(['kontakt'], seen)
    if (!isSame) this.refirm()
    this.notify()
  }

  /**
   * Das Adressbuch nennt andere Firmen als bisher: Mails, Anhänge und Termine bekommen sie
   * aus ihren Adressen neu, ohne dass Thunderbird gefragt werden muss.
   */
  private refirm(): void {
    for (const { live, doc } of [...this.index.entries]) {
      if (!live || doc.art === 'kontakt') continue
      const firma = firmsOf(
        [doc.vonAdr, ...doc.an.map((each) => parseAddress(each).adr)],
        this.firms,
      )
      if (firma.join('\n') !== doc.firma.join('\n')) this.put({ ...doc, firma })
    }
  }

  async syncCalendar(): Promise<void> {
    const items = await this.tb.searchTools.listItems()
    const seen = new Set<string>()
    for (const item of items) {
      const doc = itemDoc(item, this.firms)
      seen.add(doc.key)
      this.putIfChanged(doc)
    }
    this.sweep(['termin', 'aufgabe'], seen)
    this.notify()
  }

  private putIfChanged(doc: Doc): void {
    const old = this.index.get(doc.key)?.doc
    if (old && JSON.stringify(old) === JSON.stringify(doc)) return
    this.put(doc)
  }

  /** Entfernt Einträge dieser Arten, die es in Thunderbird nicht mehr gibt */
  private sweep(arts: readonly Art[], seen: ReadonlySet<string>): void {
    for (const entry of this.index.entries) {
      if (entry.live && arts.includes(entry.doc.art) && !seen.has(entry.doc.key))
        this.drop(entry.doc.key)
    }
  }

  // ---------- Fliesstext und Anhänge ----------

  private fillQueue(accountId: string, queue: Queue): void {
    const texts: Doc[] = []
    const files: string[] = []
    let mails = 0
    for (const entry of this.index.entries) {
      if (!entry.live) continue
      const { doc } = entry
      const folderId = doc.ref.folderId
      if (!folderId || this.accountOf.get(folderId) !== accountId) continue
      if (doc.art === 'mail') {
        mails += 1
        if (!doc.textDa && !this.failed.has(doc.key)) texts.push(doc)
      } else if (doc.art === 'anhang' && !doc.textDa && !this.failed.has(doc.key))
        files.push(doc.key)
    }
    // Das Neueste zuerst: Es wird am ehesten gesucht
    texts.sort((a, b) => a.datum - b.datum)
    setOpen(queue, { texts: texts.map((doc) => doc.key), files })
    queue.fails = 0
    queue.failedInRow = []
    queue.status.mails = mails
  }

  /** Liest erneut, was beim letzten Mal nicht zu lesen war */
  async retryFailed(): Promise<void> {
    this.failed.clear()
    for (const folderId of [...this.failedFolders.keys()]) {
      const place = this.places.get(folderId)
      const queue = this.queues.get(this.accountOf.get(folderId) ?? '')
      if (!place || !queue) {
        this.failedFolders.delete(folderId)
        continue
      }
      // Das Schlusswort dieses Kontos fällt neu aus
      if (queue.status.phase === 'fertig') queue.status.phase = 'liste'
      queue.status.current = place.folder
      queue.status.since = Date.now()
      this.notify()
      await this.readFolder(place)
      queue.status.current = ''
    }
    for (const [accountId, queue] of this.queues) {
      if (queue.retry) clearTimeout(queue.retry)
      queue.retry = null
      this.fillQueue(accountId, queue)
      this.work(queue)
    }
    this.notify()
  }

  /** Holt, was die laufende Suche braucht, vor allem anderen */
  prioritize(keys: readonly string[]): void {
    const touched = new Set<Queue>()
    for (const key of keys) {
      const doc = this.index.get(key)?.doc
      const queue = this.queues.get(this.accountOf.get(doc?.ref.folderId ?? '') ?? '')
      if (!doc || doc.textDa || !queue || this.failed.has(key)) continue
      queue.urgent.push(key)
      touched.add(queue)
    }
    for (const queue of touched) this.work(queue)
  }

  private work(queue: Queue): void {
    if (queue.isRunning) return
    queue.isRunning = true
    void this.drain(queue)
      .catch((error: unknown) => console.error('[Linus-Suche] Einlesen abgebrochen', error))
      .finally(() => {
        queue.isRunning = false
        // Was im letzten Augenblick dazukam, darf nicht liegen bleiben
        const left = this.kinds().reduce((sum, kind) => sum + leftOf(queue, kind), 0)
        const hasMore = queue.urgent.length + left > 0
        if (hasMore && queue.status.phase !== 'fehler') this.work(queue)
        else this.settle()
      })
  }

  private kinds(): readonly Kind[] {
    return this.settings.readAttachments ? KINDS : ['texts']
  }

  /** Welche dieser Einträge Thunderbird lesen kann, ohne den Server zu fragen */
  private async localOf(keys: readonly string[]): Promise<Set<string>> {
    const known = new Map<string, number>()
    for (const key of keys) {
      const doc = this.index.get(key)?.doc
      const id = this.ids.get(doc?.art === 'anhang' ? (doc.mail ?? '') : key)
      if (id !== undefined) known.set(key, id)
    }
    if (known.size === 0) return new Set()
    try {
      const ids = await withTimeout(
        this.tb.searchTools.localMessages([...new Set(known.values())]),
        READ_TIMEOUT_MS,
      )
      const local = new Set(ids)
      return new Set([...known].filter(([, id]) => local.has(id)).map(([key]) => key))
    } catch (error) {
      console.warn('[Linus-Suche] unbekannt, was auf dem Gerät liegt', error)
      return new Set(keys)
    }
  }

  /** Teilt die nächsten Einträge auf: auf dem Gerät oder nur auf dem Server */
  private async sortOut(queue: Queue): Promise<void> {
    for (const kind of this.kinds()) {
      while (queue.open[kind].length > 0) {
        const fresh = kind === 'texts' ? Math.min(queue.fresh, queue.open.texts.length) : 0
        if (!fresh && queue.local[kind].length > 0) break
        const { round } = queue
        const batch = queue.open[kind].splice(-(fresh || LOCAL_BATCH))
        if (fresh) queue.fresh = 0
        const local = await this.localOf(batch)
        // Inzwischen neu gefüllt: Die Einträge stehen wieder in `open`
        if (round !== queue.round) return
        const here = batch.filter((key) => local.has(key))
        const there = batch.filter((key) => !local.has(key))
        for (const [lane, keys] of [
          [queue.local, here],
          [queue.remote, there],
        ] as const) {
          lane[kind] = fresh ? [...lane[kind], ...keys] : [...keys, ...lane[kind]]
        }
      }
    }
  }

  private nextLane(queue: Queue): { where: 'local' | 'remote'; kind: Kind } | null {
    for (const where of ['local', 'remote'] as const) {
      for (const kind of this.kinds()) if (queue[where][kind].length > 0) return { where, kind }
    }
    return null
  }

  private async read(queue: Queue, key: string): Promise<void> {
    const isAttachment = this.index.get(key)?.doc.art === 'anhang'
    this.mark(queue, key)
    const isOk = await (isAttachment ? this.fetchFile(key) : this.fetchText(key))
    this.count(queue, key, isOk)
  }

  private async drain(queue: Queue): Promise<void> {
    const { status } = queue
    const enter = (phase: AccountStatus['phase']) => {
      if (status.phase === phase) return
      status.phase = phase
      status.done = 0
    }
    for (;;) {
      if (this.settings.isPaused) {
        await pause(400)
        continue
      }
      if (queue.fails >= MAX_FAILS) {
        this.giveUp(queue)
        return
      }
      // Was der User gerade sucht, wartet auf niemanden
      const urgent = queue.urgent.pop()
      if (urgent) {
        await this.read(queue, urgent)
        this.notify()
        continue
      }
      await this.sortOut(queue)
      const next = this.nextLane(queue)
      if (!next) {
        if (this.kinds().some((kind) => leftOf(queue, kind) > 0)) continue
        break
      }
      const { where, kind } = next
      const pace = await this.paceFor(status.id, where === 'remote')
      if (!pace) {
        await pause(WAIT_MS)
        continue
      }
      await this.step(pace, async () => {
        const until = Date.now() + SLICE_MS
        do {
          const key = queue[where][kind].pop()
          if (!key) return
          enter(kind === 'texts' ? 'text' : 'anhang')
          await this.read(queue, key)
          status.done += 1
          status.total = status.done + leftOf(queue, kind)
          this.notify()
        } while (
          Date.now() < until &&
          !queue.urgent.length &&
          !this.settings.isPaused &&
          queue.fails < MAX_FAILS
        )
      })
    }
    this.waits.delete(status.id)
    if (status.phase !== 'fertig') {
      const failed = this.failedOf(status.id)
      const folders = this.failedFoldersOf(status.id)
      const gaps = [
        ...(failed ? [`nicht lesbar: ${failed}`] : []),
        ...(folders.length ? [`nicht gelesen: Ordner ${folders.join(', ')}`] : []),
      ]
      this.log.add(
        status.name,
        gaps.length ? 'fehler' : 'info',
        gaps.length ? `Fertig; ${gaps.join('; ')}` : 'Fertig: alles gelesen',
      )
    }
    status.phase = 'fertig'
    status.note = ''
    status.current = ''
    status.done = 0
    status.total = 0
  }

  /** Merkt, woran das Konto gerade liest: So ist zu sehen, wo es hängt */
  private mark(queue: Queue, key: string): void {
    const doc = this.index.get(key)?.doc
    queue.status.current = doc ? `${doc.ordner ?? ''} › ${doc.titel}` : ''
    queue.status.since = Date.now()
  }

  private count(queue: Queue, key: string, isOk: boolean): void {
    queue.status.current = ''
    if (isOk) {
      queue.fails = 0
      queue.failedInRow = []
    } else {
      queue.fails += 1
      queue.failedInRow.push(key)
    }
  }

  /** Der Server antwortet nicht: aufhören und es später von selbst wieder versuchen */
  private giveUp(queue: Queue): void {
    const { status } = queue
    // An den Einträgen lag es nicht: Sie gelten weiter als ausstehend
    for (const key of queue.failedInRow) this.failed.delete(key)
    const at = Date.now() + RETRY_MS
    status.phase = 'fehler'
    status.current = ''
    status.note = `Der Server antwortet nicht; neuer Versuch um ${clock(at)}.`
    this.log.add(status.name, 'fehler', `${MAX_FAILS} Fehler in Folge. ${status.note}`)
    setOpen(queue, emptyLane())
    queue.urgent = []
    if (queue.retry) clearTimeout(queue.retry)
    queue.retry = setTimeout(() => {
      queue.retry = null
      this.log.add(status.name, 'info', 'Neuer Versuch')
      this.fillQueue(status.id, queue)
      this.state = 'abgleich'
      this.work(queue)
    }, RETRY_MS)
  }

  private failedOf(accountId: string): number {
    let count = 0
    for (const key of this.failed) {
      const folderId = this.index.get(key)?.doc.ref.folderId
      if (folderId && this.accountOf.get(folderId) === accountId) count += 1
    }
    return count
  }

  private async idOf(doc: Doc): Promise<number | null> {
    const key = doc.art === 'anhang' ? (doc.mail ?? '') : doc.key
    const known = this.ids.get(key)
    if (known !== undefined) return known
    const { folderId, headerMessageId } = doc.ref
    if (!folderId || !headerMessageId) return null
    const found = await withTimeout(
      this.tb.messages.query({ folderId, headerMessageId }),
      READ_TIMEOUT_MS,
    )
    const id = found.messages[0]?.id
    if (id === undefined) return null
    this.ids.set(key, id)
    return id
  }

  /** Kennung der Mail in dieser Sitzung von Thunderbird, für Aktionen */
  async messageId(key: string): Promise<number | null> {
    const doc = this.index.get(key)?.doc
    return doc ? this.idOf(doc) : null
  }

  /** Holt den Text einer Mail jetzt, etwa für die Vorschau */
  fetchNow(key: string): Promise<void> {
    const doc = this.index.get(key)?.doc
    if (!doc || doc.textDa) return Promise.resolve()
    return (doc.art === 'anhang' ? this.fetchFile(key) : this.fetchText(key)).then(() =>
      this.notify(),
    )
  }

  private once(key: string, run: () => Promise<boolean>): Promise<boolean> {
    const running = this.inFlight.get(key)
    if (running) return running.then(() => true)
    const promise = run()
      .catch((error: unknown) => {
        console.warn('[Linus-Suche] nicht gelesen', key, error)
        this.failed.add(key)
        const doc = this.index.get(key)?.doc
        this.log.add(
          doc?.konto ?? '',
          'fehler',
          `${doc?.ordner ?? ''} › ${doc?.titel ?? key}: ${reasonOf(error)}`,
        )
        return false
      })
      .finally(() => this.inFlight.delete(key))
    this.inFlight.set(
      key,
      promise.then(() => {}),
    )
    return promise
  }

  private fetchText(key: string): Promise<boolean> {
    return this.once(key, async () => {
      const doc = this.index.get(key)?.doc
      if (!doc || doc.textDa) return true
      const id = await this.idOf(doc)
      if (id === null) {
        this.failed.add(key)
        return true
      }
      const body = readParts(
        await withTimeout(this.tb.messages.getFull(id, { decrypt: false }), READ_TIMEOUT_MS),
      )
      // Inzwischen kann die Mail verschoben oder gelöscht sein
      const now = this.index.get(key)?.doc
      if (!now) return true
      const next: Doc = {
        ...now,
        titel: fullTitle(now.titel, body.subject),
        textDa: true,
        anh: body.files.length > 0,
      }
      if (body.isEncrypted) {
        next.verschl = true
        next.anh = now.anh
      }
      if (body.isSigned) next.sign = true
      if (body.files.length) next.dateien = body.files
      else delete next.dateien
      this.put(next, body.text)
      const queue = this.queues.get(this.accountOf.get(next.ref.folderId ?? '') ?? '')
      for (const file of body.files) {
        const child = attachmentDoc(next, file)
        if (isReadable(extensionOf(file.n), file.size)) {
          this.put(child)
          queue?.open.files.push(child.key)
        } else this.put({ ...child, textDa: true }, '')
      }
      return true
    })
  }

  private fetchFile(key: string): Promise<boolean> {
    return this.once(key, async () => {
      const doc = this.index.get(key)?.doc
      if (!doc || doc.textDa) return true
      const id = await this.idOf(doc)
      if (id === null || !doc.ref.part) {
        this.failed.add(key)
        return true
      }
      const file = await withTimeout(
        this.tb.messages.getAttachmentFile(id, doc.ref.part),
        READ_TIMEOUT_MS,
      )
      let text = ''
      try {
        if (isReadable(extensionOf(doc.titel), file.size)) {
          text = await extractText(
            new Uint8Array(await file.arrayBuffer()),
            extensionOf(doc.titel),
            readPdf,
          )
        }
      } catch (error) {
        // Beschädigt oder mit Passwort: Der Name bleibt zu finden
        console.warn('[Linus-Suche] Anhang nicht lesbar', doc.titel, error)
      }
      const now = this.index.get(key)?.doc
      if (!now) return true
      this.put({ ...now, textDa: true, lesbar: text.length > 0, size: now.size || file.size }, text)
      return true
    })
  }

  // ---------- Schreiben und Melden ----------

  private put(doc: Doc, text?: string): void {
    this.index.put(doc, text)
    this.removed.delete(doc.key)
    this.dirtyDocs.set(doc.key, doc)
    if (text !== undefined && (doc.art === 'mail' || doc.art === 'anhang')) {
      this.dirtyTexts.set(doc.key, text)
    }
    this.touch()
  }

  private drop(key: string): void {
    this.index.remove(key)
    this.dirtyDocs.delete(key)
    this.dirtyTexts.delete(key)
    this.removed.add(key)
    this.touch()
  }

  private touch(): void {
    if (this.dirtyDocs.size + this.dirtyTexts.size + this.removed.size >= FLUSH_COUNT) {
      void this.flush()
    } else if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => void this.flush(), FLUSH_MS)
    }
    this.notify()
  }

  async flush(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.flushTimer = null
    if (!this.dirtyDocs.size && !this.dirtyTexts.size && !this.removed.size) return
    const changes = {
      docs: [...this.dirtyDocs.values()],
      texts: [...this.dirtyTexts],
      removed: [...this.removed],
    }
    this.dirtyDocs = new Map()
    this.dirtyTexts = new Map()
    this.removed = new Set()
    try {
      await this.store.write(changes)
    } catch (error) {
      console.error('[Linus-Suche] Verzeichnis nicht gespeichert', error)
    }
  }

  private notify(): void {
    if (this.notifyTimer) return
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null
      this.onChange()
    }, NOTIFY_MS)
  }

  private settle(): void {
    const isBusy = this.isSyncing || [...this.queues.values()].some((queue) => queue.isRunning)
    this.state = isBusy ? 'abgleich' : 'bereit'
    if (!isBusy) void this.flush()
    this.notify()
  }

  /** Worauf der ganze Abgleich wartet; `null`, solange ein Konto noch liest */
  private waitsFor(): Status['waitsFor'] {
    if (this.state !== 'abgleich') return null
    const open = [...this.queues.values()].filter(
      ({ status }) => status.phase !== 'fertig' && status.phase !== 'fehler',
    )
    const reasons = open.map(({ status }) => this.waits.get(status.id))
    if (reasons.length === 0 || reasons.includes(undefined)) return null
    return reasons.includes('fetching') ? 'fetching' : 'user'
  }

  status(): Status {
    const counts = Object.fromEntries(ARTEN.map((art) => [art, 0])) as Record<Art, number>
    let textMissing = 0
    let filesMissing = 0
    let failed = 0
    for (const entry of this.index.entries) {
      if (!entry.live) continue
      counts[entry.doc.art] += 1
      if (entry.doc.textDa) continue
      // Was sich nicht lesen liess, steht nicht mehr aus: Es zählt für sich
      if (this.failed.has(entry.doc.key)) failed += 1
      else if (entry.doc.art === 'mail') textMissing += 1
      else if (entry.doc.art === 'anhang') filesMissing += 1
    }
    return {
      state: this.settings.isPaused && this.state === 'abgleich' ? 'pause' : this.state,
      waitsFor: this.waitsFor(),
      counts,
      accounts: [...this.queues.values()].map((queue) => ({
        ...queue.status,
        failed: this.failedOf(queue.status.id),
        failedFolders: this.failedFoldersOf(queue.status.id),
      })),
      textMissing,
      filesMissing,
      failed,
      failedFolders: this.failedFolders.size,
      version: this.index.version,
    }
  }

  accountList(): AccountInfo[] {
    return this.accounts
      .filter((account) => account.type !== 'nntp')
      .map(({ id, name, type }) => ({ id, name, type }))
  }

  async applySettings(settings: Settings): Promise<void> {
    const old = this.settings
    this.settings = settings
    const isChanged =
      old.excludedAccounts.join('\n') !== settings.excludedAccounts.join('\n') ||
      old.readAttachments !== settings.readAttachments
    if (isChanged) await this.sync()
    else this.notify()
  }

  /** Verwirft das Verzeichnis und liest alles neu ein */
  async rebuild(): Promise<void> {
    await this.flush()
    await this.store.clear()
    this.index.clear()
    this.byFolder.clear()
    this.ids.clear()
    this.failed.clear()
    for (const queue of this.queues.values()) {
      setOpen(queue, emptyLane())
      queue.urgent = []
    }
    this.notify()
    await this.sync()
  }
}
