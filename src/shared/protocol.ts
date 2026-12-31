// Was Suchseite und Hintergrund einander sagen. Das Suchverzeichnis lebt im Hintergrund; die
// Seiten sind dünn und fragen über eine Leitung (`runtime.connect`).
import type { LinusCommand } from '../core/commands/conversation'
import type { ColumnFilter, FacetGroup, GroupKey, Reason, Sort } from '../core/engine'
import type { Needle, Piece } from '../core/fuzzy'
import type { CriterionKey } from '../core/query'
import type { SiblingSettings } from '../core/settings/conversation'
import type { Suggestion } from '../core/suggest'
import type { LogEntry } from '../core/sync-log'
import type { Art, Doc } from '../core/types'
import type { LinusAbout } from '../linus-common/about'
import type {
  QuickActionMenu,
  QuickActionRun,
  QuickActionRunAnswer,
} from '../linus-common/quick-action-commands'
import type {
  QuickActionChange,
  QuickActionsAnswer,
  QuickActionsState,
} from '../linus-common/quick-actions'

export const PORT_NAME = 'linus-suche'

/** Strg+F über einem Ordner bei offenem Such-Tab: Suche ersetzen, nur den Ordner tauschen, nichts verändern */
export type FolderFind = 'replace' | 'keep' | 'none'
/** Tempo des Abgleichs: warten, mit Pausen lesen (drosseln), oder beides */
export type IndexPace = 'wait' | 'throttle' | 'both'

export interface Settings {
  /** Strg+F über den Sammlungen öffnet Linus-Suche */
  takeCtrlF: boolean
  /** Strg+Umschalt+Leertaste öffnet «Direkt Suche» auch, wenn Thunderbird die Taste selbst nutzt */
  forceQuickKey: boolean
  /** Was Strg+F über einem Ordner tut, wenn der Such-Tab schon offen ist */
  folderFind: FolderFind
  /** Thunderbirds Suchfeld in der oberen Leiste ausblenden */
  hideSearchBar: boolean
  /** Thunderbirds Schnellfilter über der Nachrichtenliste ausblenden */
  hideQuickFilter: boolean
  /** Thunderbirds Menüeinträge «Nachrichten suchen …» und «Adressen suchen …» ausblenden */
  hideSearchMenus: boolean
  /** Farbe der Fundstellen, `#rrggbb`; leer: Vorgabe */
  markColor: string
  /** Farbe ausgeschalteter Kriterien, `#rrggbb`; leer: Vorgabe */
  offColor: string
  /** Farbe ausschliessender Kriterien, `#rrggbb`; leer: Vorgabe */
  notColor: string
  /** Konten, die nicht eingelesen werden (Kennung des Kontos) */
  excludedAccounts: string[]
  /** Auch den Inhalt von Anhängen einlesen */
  readAttachments: boolean
  /**
   * Der Abgleich, solange Thunderbird Mails abholt. `wait`: pausieren; `throttle`: mit Pausen
   * weiterlesen; `both`: Konten, bei denen Thunderbird gerade abholt, warten, die anderen werden
   * langsam gelesen
   */
  indexFetching: IndexPace
  /**
   * Der Abgleich, wenn Thunderbird nichts abholt. `throttle`: sofort, mit Pausen; `wait`: erst
   * wenn Maus und Tastatur kurz ruhen, dann mit vollem Tempo; `both`: ebenso warten, dann mit Pausen
   */
  indexQuiet: IndexPace
  isPaused: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  takeCtrlF: true,
  forceQuickKey: true,
  folderFind: 'replace',
  hideSearchBar: false,
  hideQuickFilter: false,
  hideSearchMenus: false,
  markColor: '',
  offColor: '',
  notColor: '',
  excludedAccounts: [],
  readAttachments: true,
  indexFetching: 'wait',
  indexQuiet: 'throttle',
  isPaused: false,
}

export interface SearchParams {
  query: string
  /** Auch im Fliesstext unscharf suchen */
  fz: boolean
  /** Spalten, nach denen der Reihe nach sortiert wird; leer: die eigene Reihenfolge */
  sort: Sort[]
  /** Die Filterzeile der Tabelle: je Spalte ein Text */
  filter?: ColumnFilter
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
  /** So viele davon lässt die Filterzeile der Tabelle; fehlt, wenn sie leer ist */
  filtered?: number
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
  /** Woran das Konto gerade liest («Ordner › Betreff»); leer: an nichts */
  current: string
  /** Seit wann es daran liest (ms) */
  since: number
  /** Einträge, die sich nicht lesen liessen */
  failed: number
  /** Namen der Ordner, deren Liste Thunderbird nicht lieferte */
  failedFolders: string[]
}

export interface Status {
  /** laden: von der Platte · abgleich: mit Thunderbird · bereit · pause */
  state: 'laden' | 'abgleich' | 'bereit' | 'pause'
  /** Worauf der Abgleich wartet: Thunderbird holt Mails ab, oder der User ist an der Arbeit */
  waitsFor: 'fetching' | 'user' | null
  counts: Record<Art, number>
  accounts: AccountStatus[]
  /** Mails, deren Text noch fehlt */
  textMissing: number
  /** Anhänge, deren Inhalt noch nicht gelesen ist */
  filesMissing: number
  /** Mails und Anhänge, die sich nicht lesen liessen */
  failed: number
  /** Ordner, deren Liste Thunderbird nicht lieferte */
  failedFolders: number
  version: number
}

export type ActionName =
  | 'open'
  | 'reply'
  | 'replyAll'
  | 'forward'
  | 'reveal'
  /** Am Ort zeigen: dort wählen, wo der Eintrag liegt, ohne ihn zu öffnen */
  | 'locate'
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

/** Die Einstellungen eines Add-ins, wie der Dialog sie zeichnet; `addonId` null: Linus-Suche */
export interface SettingsGroup extends Omit<SiblingSettings, 'addonId'> {
  addonId: string | null
}

/** Die Befehle eines Add-ins für das Befehlsmenü; `addonId` null: Linus-Suche */
export interface CommandGroup {
  addonId: string | null
  name: string
  commands: LinusCommand[]
}

/** Eine Mail zum formatierten Zeigen: ihr HTML und ihre Bilder je `cid`, als eingebettete Daten */
export interface MailView {
  html: string
  images: Record<string, string>
}

/** Die Aufrufe der Seite an den Hintergrund, je mit Eingabe und Antwort */
export interface Calls {
  /** Einstellungen aller Linus-Add-ins, Linus-Suche zuerst */
  allSettings: [null, SettingsGroup[]]
  /** Ändert ein Feld beim Add-in, dem es gehört; Antwort: dessen Stand danach */
  changeSetting: [
    { addonId: string | null; key: string; value: string | boolean },
    SettingsGroup | null,
  ]
  /** Was ein Linus-Add-in unter «Über» von sich sagt; `addonId: null`: Linus-Suche selbst */
  about: [{ addonId: string | null }, LinusAbout | null]
  /** Konten, Ordner und Quick Actions von Linus-Mail; `null`: Es antwortet nicht */
  quickActions: [null, QuickActionsState | null]
  changeQuickActions: [QuickActionChange, QuickActionsAnswer | null]
  allCommands: [null, CommandGroup[]]
  runCommand: [{ addonId: string | null; id: string }, boolean]
  /** Quick Actions von Linus-Mail für die Mails, die im Fenster dieses Tabs markiert sind */
  quickActionCommands: [null, QuickActionMenu | null]
  runQuickAction: [QuickActionRun, QuickActionRunAnswer]
  syncLog: [null, LogEntry[]]
  mailView: [{ key: string }, MailView | null]
  search: [SearchParams, SearchResult]
  rows: [{ from: number; count: number }, RowData[]]
  detail: [{ key: string }, Detail | null]
  /** `all`: auf Verlangen (Strg+Leertaste) alle Kriterien und «Enger suchen» */
  suggest: [{ query: string; caret: number; recent: string[]; all?: boolean }, Suggestion[]]
  /** Zahl der Treffer einer anderen Suche, ohne die gezeigte zu ersetzen */
  count: [{ query: string; fz: boolean }, number]
  act: [{ action: ActionName; key: string }, ActionResult]
  undo: [{ token: string }, ActionResult]
  messageId: [{ key: string }, number | null]
  status: [null, Status]
  settings: [null, Settings]
  setSettings: [Partial<Settings>, Settings]
  accounts: [null, AccountInfo[]]
  control: [{ what: 'rebuild' | 'sync' | 'retry' }, null]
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
  /** Strg+F: Der Such-Tab ist schon offen; `scope` sind die Kriterien zum Ort des Users */
  | { push: 'find'; scope: string; mode: FolderFind }
  | { push: 'settings'; settings: Settings }
  /** Der Dialog «Einstellungen» soll sich in diesem Tab öffnen */
  | { push: 'open-settings' }
