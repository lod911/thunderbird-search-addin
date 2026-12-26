// Was Suchseite und Hintergrund einander sagen. Das Suchverzeichnis lebt im Hintergrund; die
// Seiten sind dünn und fragen über eine Leitung (`runtime.connect`).
import type { FacetGroup, GroupKey, Reason, Sort } from '../core/engine'
import type { Needle, Piece } from '../core/fuzzy'
import type { CriterionKey } from '../core/query'
import type { Suggestion } from '../core/suggest'
import type { Art, Doc } from '../core/types'

export const PORT_NAME = 'linus-suche'

export interface Settings {
  /** Strg+F über den Sammlungen öffnet Linus-Suche */
  takeCtrlF: boolean
  /** Thunderbirds Suchfeld in der oberen Leiste ausblenden */
  hideSearchBar: boolean
  /** Konten, die nicht eingelesen werden (Kennung des Kontos) */
  excludedAccounts: string[]
  /** Auch den Inhalt von Anhängen einlesen */
  readAttachments: boolean
  isPaused: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  takeCtrlF: true,
  hideSearchBar: false,
  excludedAccounts: [],
  readAttachments: true,
  isPaused: false,
}

export interface SearchParams {
  query: string
  /** Auch im Fliesstext unscharf suchen */
  fz: boolean
  sort: Sort | null
  group: GroupKey
  /** Zugeklappte Gruppen */
  closed: string[]
  /** So viele Zeilen gleich mitliefern */
  count: number
}

export type RowData =
  | { kind: 'group'; name: string; count: number; isOpen: boolean }
  | { kind: 'divider'; count: number }
  | {
      kind: 'entry'
      doc: Doc
      reasons: Reason[]
      /** Ausschnitt des Fliesstexts um die Fundstelle */
      snippet: Piece[]
      isApprox: boolean
      isInGroup: boolean
    }

export interface SearchResult {
  query: string
  /** Treffer; bei `fallback` die Treffer von ausserhalb des Suchraums */
  total: number
  counts: Partial<Record<Art, number>>
  rowCount: number
  rows: RowData[]
  facets: FacetGroup[]
  words: Needle[]
  criteria: [CriterionKey, Needle[]][]
  invalid: { key: CriterionKey; roh: string }[]
  /** Je Kriterium: Arten, die das Feld nicht kennen, mit der Zahl der sonst passenden Einträge */
  dropped: [CriterionKey, [Art, number][]][]
  /** Einträge, denen nur dieses eine fehlt: ein Kriterium, «text» oder «spam» */
  almost: [string, number][]
  /** Kein Treffer im Suchraum: Gezeigt sind die Treffer ohne dieses Kriterium */
  fallback: CriterionKey | null
  /** Passende Mails, deren Text noch nicht im Verzeichnis steht */
  withoutText: number
  ms: number
}

export interface Detail {
  doc: Doc
  /** Fliesstext im Original; leer, wenn es keinen gibt */
  text: string
  /** Der Text wird gerade geholt */
  isFetching: boolean
  /** Mails derselben Konversation */
  threadCount: number
}

export interface AccountStatus {
  id: string
  name: string
  /** liste: Kopfdaten · text: Fliesstext · anhang: Inhalt der Anhänge */
  phase: 'wartet' | 'liste' | 'text' | 'anhang' | 'fertig' | 'fehler'
  done: number
  total: number
  mails: number
  note: string
}

export interface Status {
  /** laden: von der Platte · abgleich: mit Thunderbird · bereit · pause */
  state: 'laden' | 'abgleich' | 'bereit' | 'pause'
  counts: Record<Art, number>
  accounts: AccountStatus[]
  /** Mails, deren Text noch fehlt */
  textMissing: number
  /** Anhänge, deren Inhalt noch nicht gelesen ist */
  filesMissing: number
  version: number
}

export type ActionName =
  | 'open'
  | 'reply'
  | 'replyAll'
  | 'forward'
  | 'reveal'
  | 'openMail'
  | 'show'
  | 'toggleDone'
  | 'delete'
  | 'write'

export interface ActionResult {
  /** Meldung für die Leiste unten */
  message: string
  /** Lässt sich mit diesem Zeichen rückgängig machen */
  undo?: string
}

export interface AccountInfo {
  id: string
  name: string
  type: string
}

/** Die Aufrufe der Seite an den Hintergrund, je mit Eingabe und Antwort */
export interface Calls {
  search: [SearchParams, SearchResult]
  rows: [{ from: number; count: number }, RowData[]]
  detail: [{ key: string }, Detail | null]
  suggest: [{ query: string; caret: number; recent: string[] }, Suggestion[]]
  /** Zahl der Treffer einer anderen Suche, ohne die gezeigte zu ersetzen */
  count: [{ query: string; fz: boolean }, number]
  act: [{ action: ActionName; key: string }, ActionResult]
  undo: [{ token: string }, ActionResult]
  messageId: [{ key: string }, number | null]
  status: [null, Status]
  settings: [null, Settings]
  setSettings: [Partial<Settings>, Settings]
  accounts: [null, AccountInfo[]]
  control: [{ what: 'rebuild' | 'sync' }, null]
  openTab: [{ query: string; isNew: boolean }, null]
}

export type CallName = keyof Calls

export interface Request<Name extends CallName = CallName> {
  id: number
  call: Name
  input: Calls[Name][0]
}

export type Reply =
  | { id: number; value: unknown }
  | { id: number; error: string }
  /** Ungefragt: neuer Stand, geändertes Verzeichnis oder eine Suche für diesen Tab */
  | { push: 'status'; status: Status }
  | { push: 'changed'; version: number }
  | { push: 'query'; query: string }
