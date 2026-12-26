// Der Dialog «Einstellungen» ist der gemeinsame Baustein aller Linus-Add-ins
// (`src/linus-common`). Hier steht nur, was Linus-Suche dazugibt: ihre Einstellungen, wie
// `core/settings/describe.ts` sie beschreibt, die Abschnitte «Abgleich» und «Über» und der
// Weg zu den anderen Add-ins über das Hintergrundskript.
import { createContext } from 'preact'
import { useContext, useEffect, useMemo, useState } from 'preact/hooks'
import changelog from '../changelog.json'
import { LINUS_SEARCH_ID } from '../core/settings/conversation'
import {
  type ExtraSection,
  SettingsDialog as LinusSettings,
  type SiblingAccess,
} from '../linus-common/SettingsDialog'
import type { SiblingSettings } from '../linus-common/settings'
import type { SettingsGroup, Status } from '../shared/protocol'
import { type Client, runtime } from '../ui/client'
import { formatCount, Icon } from '../ui/parts'
import '../linus-common/settings-dialog.css'

interface SettingsProps {
  client: Client
  status: Status | null
  /** Öffnet «Abgleich im Einzelnen» */
  onSync: () => void
  onClose: () => void
}

/** Was die eigenen Abschnitte ohne Felder brauchen */
const Services = createContext<Pick<SettingsProps, 'client' | 'status' | 'onSync'> | null>(null)

const THIRD_PARTY = [
  ['pdf.js', 'Apache-2.0', 'liest den Text aus PDF-Anhängen'],
  ['Preact', 'MIT', 'zeichnet die Oberfläche'],
]

function IndexSection() {
  const services = useContext(Services)
  const [isSure, setSure] = useState(false)
  if (!services) return null
  const { client, status, onSync } = services
  return (
    <div data-section="index-tools">
      <p class="hint">
        {status
          ? `${formatCount(status.counts.mail)} Mails, ${formatCount(status.counts.anhang)} Anhänge, ${formatCount(status.counts.termin)} Termine, ${formatCount(status.counts.aufgabe)} Aufgaben, ${formatCount(status.counts.kontakt)} Kontakte. Alles bleibt auf diesem Gerät.`
          : ''}
      </p>
      <p class="acts">
        <button
          type="button"
          class="btn"
          title="Vergleicht das Verzeichnis jetzt mit Thunderbird und holt Fehlendes nach."
          onClick={() => void client.call('control', { what: 'sync' })}
        >
          <Icon name="sync" /> Jetzt abgleichen
        </button>
        <button
          type="button"
          class="btn"
          title="Zeigt je Konto, woran der Abgleich gerade liest, und das Protokoll"
          onClick={onSync}
        >
          <Icon name="list" /> Abgleich im Einzelnen …
        </button>
        {isSure ? (
          <button
            type="button"
            class="btn"
            onClick={() => {
              setSure(false)
              void client.call('control', { what: 'rebuild' })
            }}
          >
            Wirklich neu aufbauen
          </button>
        ) : (
          <button
            type="button"
            class="btn"
            title="Verwirft das Verzeichnis und liest alles neu ein. Das dauert je nach Menge der Mails."
            onClick={() => setSure(true)}
          >
            Neu aufbauen …
          </button>
        )}
      </p>
    </div>
  )
}

function ChangelogSection() {
  return (
    <div data-section="changelog">
      {changelog.map((entry) => (
        <div key={entry.version}>
          <h4>
            {entry.version} <time>{entry.date}</time>
          </h4>
          <ul>
            {entry.changes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

function LibrariesSection() {
  return (
    <ul data-section="libraries">
      {THIRD_PARTY.map(([name, license, use]) => (
        <li key={name}>
          {name} ({license}): {use}
        </li>
      ))}
    </ul>
  )
}

function AboutSection() {
  return (
    <div data-section="about">
      <p>
        Linus-Suche, Version {runtime.getManifest().version} · Copyright (C) 2026 Li.O. ·
        GPL-3.0-or-later
      </p>
      <p class="hint">
        Based on Linus-Suche, Copyright (C) 2026 Li.O.,
        https://github.com/lod911/thunderbird-search-addin. Enthält Teile aus Linus-Mail-Viewer:
        Based on Linus-Mail-Viewer, Copyright (C) 2026 Li.O.,
        https://github.com/lod911/thunderbird-mail-viewer-addin.
      </p>
    </div>
  )
}

// Wie in Linus-Kalender und Linus-Mail: dieselben drei Abschnitte am Ende, davor das Eigene
const EXTRAS: ExtraSection[] = [
  { id: 'index-tools', title: 'Abgleich', load: async () => ({ default: IndexSection }) },
  { id: 'changelog', title: 'Change-Log', load: async () => ({ default: ChangelogSection }) },
  {
    id: 'libraries',
    title: '3rd-Party Libraries',
    load: async () => ({ default: LibrariesSection }),
  },
  { id: 'about', title: 'Über', load: async () => ({ default: AboutSection }) },
]

const asSibling = (group: SettingsGroup | null | undefined): SiblingSettings | null =>
  group && group.addonId !== null
    ? { addonId: group.addonId, name: group.name, sections: group.sections }
    : null

export function SettingsDialog({ client, status, onSync, onClose }: SettingsProps) {
  const [own, setOwn] = useState<SettingsGroup | null>(null)
  // Eine Frage ans Hintergrundskript für alle: Es fragt die anderen Add-ins
  const all = useMemo(() => client.call('allSettings', null), [client])

  // Auch wenn ein anderes Linus-Add-in die eigenen Einstellungen ändert, stimmt der Dialog
  useEffect(() => {
    const keep = (groups: SettingsGroup[]) =>
      setOwn(groups.find((group) => group.addonId === null) ?? null)
    void all.then(keep)
    return client.onPush((push) => {
      if (push.push === 'settings') void client.call('allSettings', null).then(keep)
    })
  }, [client, all])

  const siblings = useMemo(
    (): SiblingAccess => ({
      settings: async (addonId) =>
        asSibling((await all).find((group) => group.addonId === addonId)),
      setSetting: async (addonId, key, value) =>
        asSibling(await client.call('changeSetting', { addonId, key, value })),
    }),
    [client, all],
  )

  return (
    <Services.Provider value={{ client, status, onSync }}>
      <LinusSettings
        own={{
          id: LINUS_SEARCH_ID,
          name: own?.name ?? 'Linus-Suche',
          sections: own?.sections ?? [],
          change: (key, value) =>
            void client
              .call('changeSetting', { addonId: null, key, value })
              .then((next) => next && setOwn(next)),
          extras: EXTRAS,
        }}
        siblings={siblings}
        siblingHint={(_, name) =>
          `Diese Einstellungen gehören zum Add-in ${name} und gelten sofort.`
        }
        onClose={onClose}
      />
    </Services.Provider>
  )
}
