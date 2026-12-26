// Was sich mit einem Treffer tun lässt: öffnen, antworten, im Ordner zeigen, abhaken, löschen.
// Änderungen geschehen ohne Rückfrage und lassen sich rückgängig machen.
import { LINUS_CALENDAR_ID, LINUS_VIEWER_ID } from '../core/settings/conversation'
import type { Doc } from '../core/types'
import type { ActionName, ActionResult } from '../shared/protocol'
import type { Indexer } from './indexer'
import type { Tb } from './tb'

const GONE = 'Der Eintrag ist in Thunderbird nicht mehr da.'

/** Fragt ein anderes Linus-Add-in; scheitert, wenn es fehlt oder abgeschaltet ist */
export type AskAddon = (addonId: string, message: unknown) => Promise<unknown>

export class Actions {
  private readonly undos = new Map<string, () => Promise<string>>()
  private counter = 0

  constructor(
    private readonly tb: Tb,
    private readonly indexer: Indexer,
    private readonly ask: AskAddon,
  ) {}

  /**
   * Lässt ein anderes Linus-Add-in zeigen, was ihm gehört. `false`: Es fehlt, kennt die Frage
   * nicht oder kann den Eintrag nicht zeigen; dann zeigt ihn Thunderbird.
   */
  private async handledBy(addonId: string, message: unknown): Promise<boolean> {
    try {
      const answer = (await this.ask(addonId, message)) as { handled?: unknown } | undefined
      return answer?.handled === true
    } catch {
      return false
    }
  }

  private remember(undo: () => Promise<string>): string {
    this.counter += 1
    const token = String(this.counter)
    this.undos.set(token, undo)
    return token
  }

  async undo(token: string): Promise<ActionResult> {
    const undo = this.undos.get(token)
    if (!undo) return { message: 'Das lässt sich nicht mehr rückgängig machen.' }
    this.undos.delete(token)
    const message = await undo()
    await this.indexer.syncCalendar()
    return { message }
  }

  async run(action: ActionName, key: string, tabId: number | undefined): Promise<ActionResult> {
    const doc = this.indexer.index.get(key)?.doc
    if (!doc) return { message: GONE }
    switch (doc.art) {
      case 'mail':
      case 'anhang':
        return this.onMail(action, doc, tabId)
      case 'termin':
      case 'aufgabe':
        return this.onItem(action, doc)
      case 'kontakt':
        return this.onContact(action, doc)
    }
  }

  private async onMail(
    action: ActionName,
    doc: Doc,
    tabId: number | undefined,
  ): Promise<ActionResult> {
    const { tb } = this
    const id = await this.indexer.messageId(doc.key)
    if (id === null) return { message: GONE }
    switch (action) {
      case 'open':
        if (doc.art === 'anhang' && doc.ref.part) {
          // Anhänge zeigt Linus-Mail-Viewer in seinem Overlay, wenn er installiert ist
          const isShown = await this.handledBy(LINUS_VIEWER_ID, {
            type: 'showAttachment',
            folderId: doc.ref.folderId,
            headerMessageId: doc.ref.headerMessageId,
            partName: doc.ref.part,
            name: doc.titel,
          })
          if (isShown) return { message: '' }
          if (tabId !== undefined) {
            await tb.messages.openAttachment(id, doc.ref.part, tabId)
            return { message: '' }
          }
        }
        await tb.messageDisplay.open({ messageId: id, location: 'tab', active: true })
        return { message: '' }
      case 'openMail':
        await tb.messageDisplay.open({ messageId: id, location: 'tab', active: true })
        return { message: '' }
      case 'reply':
        await tb.compose.beginReply(id, 'replyToSender')
        return { message: '' }
      case 'replyAll':
        await tb.compose.beginReply(id, 'replyToAll')
        return { message: '' }
      case 'forward':
        await tb.compose.beginForward(id, null, await this.senderFor(doc))
        return { message: '' }
      case 'locate':
      case 'reveal': {
        const [tab] = await tb.mailTabs.query({})
        if (tab?.id === undefined) return { message: 'Kein Fenster mit Ordnern offen.' }
        await tb.mailTabs.setSelectedMessages(tab.id, [id])
        await tb.tabs.update(tab.id, { active: true })
        if (tab.windowId !== undefined) await tb.windows.update(tab.windowId, { focused: true })
        return { message: '' }
      }
      case 'write':
        if (doc.vonAdr) await tb.compose.beginNew({ to: [doc.vonAdr] })
        return { message: '' }
      default:
        return { message: '' }
    }
  }

  /**
   * Der Absender zum Weiterleiten: der des Kontos der Mail, sonst der des Standardkontos.
   * Ohne Absender öffnet Thunderbird bei Mails aus «Lokale Ordner» gar kein Fenster.
   */
  private async senderFor(doc: Doc): Promise<{ identityId?: string }> {
    const accounts = await this.tb.accounts.list(false)
    const own = accounts.find((account) => account.name === doc.konto)?.identities[0]?.id
    if (own) return { identityId: own }
    const usual = (await this.tb.accounts.getDefault(false).catch(() => null))?.identities[0]?.id
    const any = usual ?? accounts.find((account) => account.identities[0]?.id)?.identities[0]?.id
    return any ? { identityId: any } : {}
  }

  private async onItem(action: ActionName, doc: Doc): Promise<ActionResult> {
    const { searchTools } = this.tb
    const { calendarId, itemId } = doc.ref
    if (!calendarId || !itemId) return { message: GONE }
    const isTask = doc.art === 'aufgabe'
    switch (action) {
      case 'open':
        await searchTools.openItem(calendarId, itemId)
        return { message: '' }
      case 'locate':
      case 'show': {
        // Termine und Aufgaben zeigt Linus-Kalender, wenn er installiert ist
        const isShown = await this.handledBy(LINUS_CALENDAR_ID, {
          type: 'showItem',
          calendarId,
          id: itemId,
          target: isTask ? 'tasks' : 'calendar',
        })
        if (!isShown) await searchTools.showItem(calendarId, itemId)
        return { message: '' }
      }
      case 'toggleDone': {
        if (!isTask) return { message: '' }
        const toDone = doc.status !== 'erledigt'
        await searchTools.setTaskCompleted(calendarId, itemId, toDone)
        await this.indexer.syncCalendar()
        const undo = this.remember(async () => {
          await searchTools.setTaskCompleted(calendarId, itemId, !toDone)
          return toDone ? 'Aufgabe ist wieder offen.' : 'Aufgabe ist wieder erledigt.'
        })
        return {
          message: toDone ? `«${doc.titel}» abgehakt.` : `«${doc.titel}» ist wieder offen.`,
          undo,
        }
      }
      case 'delete': {
        const ics = await searchTools.deleteItem(calendarId, itemId)
        await this.indexer.syncCalendar()
        const undo = this.remember(async () => {
          await searchTools.restoreItem(calendarId, ics, isTask)
          return `«${doc.titel}» ist wieder da.`
        })
        return { message: `«${doc.titel}» gelöscht.`, undo }
      }
      default:
        return { message: '' }
    }
  }

  private async onContact(action: ActionName, doc: Doc): Promise<ActionResult> {
    switch (action) {
      case 'locate':
      case 'open':
        if (doc.ref.contactId) await this.tb.searchTools.openContact(doc.ref.contactId)
        return { message: '' }
      case 'write':
        if (!doc.vonAdr) return { message: 'Dieser Kontakt hat keine Mail-Adresse.' }
        await this.tb.compose.beginNew({ to: [`${doc.titel} <${doc.vonAdr}>`] })
        return { message: '' }
      default:
        return { message: '' }
    }
  }
}
