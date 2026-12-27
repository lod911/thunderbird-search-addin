// Linus-Suche beschreibt ihre Einstellungen für das Einstellungs-Gespräch: dieselben Abschnitte
// und Zeilen wie im eigenen Dialog «Einstellungen», als Felder, die ein anderes Linus-Add-in
// zeichnen kann. Das Gegenstück prüft einen Wert, der von dort zurückkommt.
import { type AccountInfo, DEFAULT_SETTINGS, type Settings } from '../../shared/protocol'
import { DEFAULT_MARK, DEFAULT_NOT } from './colors'
import { HEX_COLOR, type SettingField, type SettingSection } from './conversation'

type Choice = 'folderFind' | 'indexFetching' | 'indexQuiet'

/** Was zur Wahl steht, die Vorgabe zuerst; `about` erklärt die Wahl im Tooltip */
const CHOICES: {
  [Key in Choice]: readonly { value: Settings[Key]; label: string; about: string }[]
} = {
  folderFind: [
    { value: 'replace', label: 'Ersetzen', about: 'Im Suchfeld steht danach nur noch der Ordner.' },
    {
      value: 'keep',
      label: 'Text behalten, Ordner tauschen',
      about: 'Deine Suchwörter bleiben stehen, nur Konto und Ordner wechseln.',
    },
    {
      value: 'none',
      label: 'Nichts verändern',
      about: 'Der Such-Tab kommt nach vorn, wie er ist.',
    },
  ],
  indexFetching: [
    { value: 'wait', label: 'Nur warten', about: 'Der Abgleich ruht, bis Thunderbird fertig ist.' },
    { value: 'throttle', label: 'Nur drosseln', about: 'Der Abgleich liest weiter, mit Pausen.' },
    {
      value: 'both',
      label: 'Warten und drosseln',
      about:
        'Konten, bei denen Thunderbird gerade abholt, warten; die anderen werden langsam gelesen.',
    },
  ],
  indexQuiet: [
    { value: 'throttle', label: 'Nur drosseln', about: 'Der Abgleich liest sofort, mit Pausen.' },
    {
      value: 'wait',
      label: 'Nur warten',
      about:
        'Der Abgleich wartet, bis du Maus und Tastatur kurz nicht benutzt, und liest dann mit vollem Tempo.',
    },
    {
      value: 'both',
      label: 'Warten und drosseln',
      about: 'Der Abgleich wartet ebenso und liest dann mit Pausen.',
    },
  ],
}

const isChoice = <Key extends Choice>(key: Key, value: unknown): value is Settings[Key] =>
  CHOICES[key].some((option) => option.value === value)

/**
 * Die Einstellungen, wie sie gespeichert sind. Was fehlt, bekommt die Vorgabe; eine Wahl, die es
 * nicht (mehr) gibt, ebenso.
 */
export function readSettings(stored: unknown): Settings {
  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    ...(typeof stored === 'object' && stored ? stored : {}),
  }
  const reset = <Key extends Choice>(key: Key) => {
    if (!isChoice(key, settings[key])) settings[key] = DEFAULT_SETTINGS[key]
  }
  reset('folderFind')
  reset('indexFetching')
  reset('indexQuiet')
  return settings
}

export interface DescribeContext {
  /** Je Konto gibt es einen Haken «einlesen» */
  accounts: readonly AccountInfo[]
}

type Flag = {
  [Key in keyof Settings]: Settings[Key] extends boolean ? Key : never
}[keyof Settings]
type Color = 'markColor' | 'offColor' | 'notColor'

interface Entry {
  field: SettingField
  /** Die Einstellungen mit diesem Wert; `null`: Der Wert passt nicht */
  apply(value: unknown): Settings | null
}

const ACCOUNT_PREFIX = 'account:'

function describe(settings: Settings, context: DescribeContext) {
  const check = (key: Flag, label: string, hint?: string): Entry => ({
    field: { key, label, kind: 'check', value: settings[key], ...(hint && { hint }) },
    apply: (value) => (typeof value === 'boolean' ? { ...settings, [key]: value } : null),
  })
  /** @param fallback Die Farbe, die ohne eigene Wahl gilt; das Farbfeld zeigt sie dann */
  const color = (key: Color, label: string, hint: string, fallback?: string): Entry => ({
    field: { key, label, hint, kind: 'color', value: settings[key], ...(fallback && { fallback }) },
    apply: (value) =>
      typeof value === 'string' && (value === '' || HEX_COLOR.test(value))
        ? { ...settings, [key]: value.toLowerCase() }
        : null,
  })
  /** @param lead Wann die Wahl gilt; danach erklärt der Tooltip jede Wahl */
  const choice = (key: Choice, label: string, lead: string): Entry => ({
    field: {
      key,
      label,
      kind: 'select',
      value: settings[key],
      options: CHOICES[key].map(({ value, label: text }) => ({ value, label: text })),
      tip: [lead, ...CHOICES[key].map((option) => `${option.label}: ${option.about}`)].join('\n'),
    },
    apply: (value) => (isChoice(key, value) ? { ...settings, [key]: value } : null),
  })
  const account = ({ id, name }: AccountInfo): Entry => ({
    field: {
      key: `${ACCOUNT_PREFIX}${id}`,
      label: `Konto einlesen: ${name}`,
      kind: 'check',
      value: !settings.excludedAccounts.includes(id),
    },
    apply: (value) => {
      if (typeof value !== 'boolean') return null
      const others = settings.excludedAccounts.filter((each) => each !== id)
      return { ...settings, excludedAccounts: value ? others : [...others, id] }
    },
  })
  return [
    {
      id: 'use',
      title: 'Bedienung',
      entries: [
        check(
          'takeCtrlF',
          'Strg+F öffnet Linus-Suche',
          'Über Ordnern, Kalender, Aufgaben und Adressbuch die Suche; in Linus-Kalender und Linus-Aufgaben «Direkt Suche» mit dem passenden Schalter. Beim Lesen einer Mail sucht Strg+F weiter in ihrem Text.',
        ),
        check(
          'forceQuickKey',
          'Strg+Umschalt+Leertaste öffnet immer «Direkt Suche»',
          'Auch wenn in der Nachrichtenliste eine Mail gewählt ist. Ohne Haken hebt Thunderbird dort mit dieser Taste die Auswahl auf.',
        ),
        check('hideSearchBar', 'Thunderbirds Suchfeld in der oberen Leiste ausblenden'),
        check(
          'hideQuickFilter',
          'Thunderbirds Schnellfilter über der Nachrichtenliste ausblenden',
          'Die Leiste mit «Ungelesen», «Gekennzeichnet» und dem Filterfeld, samt ihrem Knopf.',
        ),
        check(
          'hideSearchMenus',
          'Thunderbirds Menüeinträge «Nachrichten suchen …» und «Adressen suchen …» ausblenden',
        ),
        choice(
          'folderFind',
          'Strg+F bei offenem Such-Tab',
          'Was Strg+F über einem Ordner tut, wenn der Such-Tab schon offen ist.',
        ),
      ],
    },
    {
      id: 'look',
      title: 'Aussehen',
      entries: [
        color(
          'markColor',
          'Farbe der Fundstellen',
          'Hinterlegt gefundene Wörter in Liste und Vorschau.',
          DEFAULT_MARK,
        ),
        color(
          'offColor',
          'Farbe ausgeschalteter Kriterien',
          'Umschalt+Klick auf ein Kriterium unter dem Suchfeld schaltet es aus, ohne es zu löschen.',
        ),
        color(
          'notColor',
          'Farbe ausschliessender Kriterien',
          'Strg+Klick auf ein Kriterium unter dem Suchfeld kehrt es um: Treffer damit fallen weg.',
          DEFAULT_NOT,
        ),
      ],
    },
    {
      id: 'index',
      title: 'Verzeichnis',
      entries: [
        check(
          'readAttachments',
          'Inhalt von Anhängen einlesen',
          'PDF, Word, Excel, PowerPoint, OpenDocument und Textdateien.',
        ),
        choice(
          'indexFetching',
          'Während Thunderbird abholt',
          'Was der Abgleich des Verzeichnisses tut, solange Thunderbird Mails abholt.',
        ),
        choice(
          'indexQuiet',
          'Wenn Thunderbird ruhig ist',
          'Was der Abgleich des Verzeichnisses tut, wenn Thunderbird gerade nichts abholt.',
        ),
        ...context.accounts.map(account),
      ],
    },
  ]
}

export function describeSettings(settings: Settings, context: DescribeContext): SettingSection[] {
  return describe(settings, context).map(({ id, title, entries }) => ({
    id,
    title,
    fields: entries.map((entry) => entry.field),
  }))
}

/**
 * Die Einstellungen mit einem geänderten Feld. `null`: Das Feld gibt es nicht, oder der Wert ist
 * keiner, den es annimmt. Dann ändert sich nichts.
 */
export function withSetting(
  settings: Settings,
  context: DescribeContext,
  key: unknown,
  value: unknown,
): Settings | null {
  const entry = describe(settings, context)
    .flatMap(({ entries }) => entries)
    .find((candidate) => candidate.field.key === key)
  return entry ? entry.apply(value) : null
}
