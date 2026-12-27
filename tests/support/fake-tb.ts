// Ein Thunderbird für die Tests des Einlesers: Konten, Ordner und Mails im Speicher. Einzelne
// Mails und Ordner lassen sich stumm schalten (die Antwort kommt nie) oder zum Fehler machen.
import type { Store } from '../../src/background/store'
import type { Tb, TbAccount, TbFolder, TbHeader, TbList, TbPart } from '../../src/background/tb'

export interface FakeMail {
  subject: string
  body?: string
  from?: string
}

export interface FakeFolder {
  name: string
  mails: FakeMail[]
  /** Ein gespeicherter Suchordner: zeigt Mails anderer Ordner */
  isVirtual?: boolean
}

export interface FakeAccount {
  id: string
  name: string
  folders: FakeFolder[]
}

const event = () => ({ addListener: () => {} })
const never = <T>(): Promise<T> => new Promise<T>(() => {})

export function fakeTb(accounts: FakeAccount[]) {
  const headers = new Map<number, { header: TbHeader; body: string }>()
  const byFolder = new Map<string, TbHeader[]>()
  /** Betreffe, deren Mail nie antwortet */
  const silent = new Set<string>()
  /** Namen von Ordnern, deren Liste nie kommt */
  const silentFolders = new Set<string>()
  /** Namen der Ordner, deren Liste verlangt wurde, in der Reihenfolge der Fragen */
  const asked: string[] = []
  const state = {
    isDown: false,
    fullCalls: 0,
    /** Konten, bei denen Thunderbird gerade abholt */
    busy: [] as string[],
    idleMs: 0 as number | null,
    /** So lange braucht Thunderbird für eine Mail */
    readMs: 5,
  }
  /** Betreffe, deren Mail nur auf dem Server liegt */
  const remote = new Set<string>()
  /** Betreffe der gelesenen Mails, in der Reihenfolge des Lesens */
  const read: string[] = []
  type FolderChanged = (folder: TbFolder, info: Record<string, unknown>) => void
  const folderListeners: FolderChanged[] = []
  /** Thunderbird meldet, dass sich an einem Ordner etwas geändert hat */
  const changeFolder = (folderId: string, info: Record<string, unknown>) => {
    const folder = byFolder.get(folderId)?.[0]?.folder
    if (!folder) throw new Error(`Ordner unbekannt: ${folderId}`)
    for (const listener of folderListeners) listener(folder, info)
  }
  let nextId = 1

  const tbAccounts: TbAccount[] = accounts.map((account) => {
    const subFolders: TbFolder[] = account.folders.map((folder) => {
      const id = `${account.id}://${folder.name}`
      const tbFolder: TbFolder = {
        id,
        accountId: account.id,
        path: `/${folder.name}`,
        name: folder.name,
        ...(folder.isVirtual ? { isVirtual: true } : {}),
      }
      byFolder.set(
        id,
        folder.mails.map((mail, at) => {
          const header: TbHeader = {
            id: nextId,
            date: new Date(Date.UTC(2026, 0, 1 + at)),
            author: mail.from ?? 'Mira Keller <mira@reisewerk.example>',
            recipients: ['ben@example.com'],
            ccList: [],
            bccList: [],
            subject: mail.subject,
            read: true,
            flagged: false,
            junk: false,
            tags: [],
            folder: tbFolder,
            headerMessageId: `${nextId}@test`,
            size: 100,
          }
          headers.set(nextId, { header, body: mail.body ?? `Text von ${mail.subject}` })
          nextId += 1
          return header
        }),
      )
      return tbFolder
    })
    return {
      id: account.id,
      name: account.name,
      type: 'imap',
      identities: [{ id: `${account.id}-id`, email: 'ben@example.com' }],
      rootFolder: { id: `${account.id}://`, accountId: account.id, path: '/', subFolders },
    }
  })

  const query = async (info: {
    folderId?: string
    headerMessageId?: string
    attachment?: boolean
  }): Promise<TbList> => {
    const list = byFolder.get(info.folderId ?? '') ?? []
    const name = list[0]?.folder?.name ?? ''
    if (info.folderId && !info.headerMessageId) asked.push(name)
    if (!info.headerMessageId && silentFolders.has(name)) return never()
    // Wie im echten Thunderbird: Die Frage nach Anhängen liest jede Mail ganz und dauert in
    // grossen Ordnern länger als jede Zeitgrenze
    if (info.attachment !== undefined) return never()
    const messages = info.headerMessageId
      ? list.filter((header) => header.headerMessageId === info.headerMessageId)
      : list
    return { id: null, messages }
  }

  const getFull = async (id: number): Promise<TbPart> => {
    state.fullCalls += 1
    const mail = headers.get(id)
    if (!mail) throw new Error('Mail unbekannt')
    read.push(mail.header.subject)
    if (silent.has(mail.header.subject)) return never()
    if (state.isDown) throw new Error('Server nicht erreichbar')
    await new Promise((resolve) => setTimeout(resolve, state.readMs))
    return {
      headers: { subject: [mail.header.subject] },
      parts: [{ contentType: 'text/plain', body: mail.body }],
    }
  }

  const tb = {
    accounts: { list: async () => tbAccounts },
    addressBooks: { list: async () => [] },
    contacts: { onCreated: event(), onUpdated: event(), onDeleted: event() },
    folders: {
      onCreated: event(),
      onRenamed: event(),
      onMoved: event(),
      onDeleted: event(),
      onFolderInfoChanged: {
        addListener: (listener: FolderChanged) => void folderListeners.push(listener),
      },
    },
    messages: {
      tags: { list: async () => [] },
      query,
      continueList: async (): Promise<TbList> => ({ id: null, messages: [] }),
      getFull,
      onNewMailReceived: event(),
      onUpdated: event(),
      onDeleted: event(),
      onMoved: event(),
      onCopied: event(),
    },
    searchTools: {
      listItems: async () => [],
      onCalendarChanged: event(),
      mailActivity: async () => ({ busy: [...state.busy], idleMs: state.idleMs }),
      localMessages: async (ids: number[]) =>
        ids.filter((id) => !remote.has(headers.get(id)?.header.subject ?? '')),
    },
  } as unknown as Tb

  return { tb, silent, silentFolders, remote, asked, read, state, changeFolder }
}

/** Ein Speicher, der nichts behält: Der Einleser beginnt leer */
export const fakeStore = (): Store =>
  ({
    eachDocs: async () => {},
    eachTexts: async () => {},
    write: async () => {},
    clear: async () => {},
  }) as unknown as Store
