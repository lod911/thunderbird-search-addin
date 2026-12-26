// Linus-Suche beschreibt ihre Einstellungen für das Einstellungs-Gespräch: dieselben Abschnitte
// und Zeilen wie im eigenen Dialog «Einstellungen», als Felder, die ein anderes Linus-Add-in
// zeichnen kann. Das Gegenstück prüft einen Wert, der von dort zurückkommt.
import type { AccountInfo, Settings } from '../../shared/protocol'
import { DEFAULT_MARK } from './colors'
import { HEX_COLOR, type SettingField, type SettingSection } from './conversation'

export interface DescribeContext {
  /** Je Konto gibt es einen Haken «einlesen» */
  accounts: readonly AccountInfo[]
}

type Flag = {
  [Key in keyof Settings]: Settings[Key] extends boolean ? Key : never
}[keyof Settings]
type Color = 'markColor' | 'offColor'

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
          'Über Ordnern, Kalender, Aufgaben und Adressbuch. Beim Lesen einer Mail sucht Strg+F weiter in ihrem Text.',
        ),
        check(
          'forceQuickKey',
          'Strg+Umschalt+Leertaste öffnet immer «Direkt suchen»',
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
      ],
    },
    {
      id: 'bar',
      title: 'Obere Leiste',
      entries: [
        check(
          'showQuickField',
          'Suchfeld «Direkt suchen» zeigen',
          'Ein Klick ins Feld öffnet «Direkt suchen» an dieser Stelle.',
        ),
        check('showQuickButton', 'Knopf «Direkt suchen» zeigen'),
        check('showSearchButton', 'Knopf «Suche» zeigen', 'Öffnet die grosse Suche als Tab.'),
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
