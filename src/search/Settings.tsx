// Der Dialog «Einstellungen» ist der gemeinsame Baustein aller Linus-Add-ins
// (`src/linus-common`). Hier steht nur, was Linus-Suche dazugibt: ihre Einstellungen, wie
// `core/settings/describe.ts` sie beschreibt, der Abschnitt «Abgleich» und der Weg zu den
// anderen Add-ins über das Hintergrundskript. Was unter «Über» steht, trägt
// `background/about.ts` zusammen.
import { createContext } from 'preact'
import { useContext, useEffect, useMemo, useState } from 'preact/hooks'
import { LINUS_SEARCH_ID } from '../core/settings/conversation'
import {
  type ExtraSection,
  SettingsDialog as LinusSettings,
  type SiblingAccess,
} from '../linus-common/SettingsDialog'
import type { SiblingSettings } from '../linus-common/settings'
import type { SettingsGroup, Status } from '../shared/protocol'
import { type Client, openInBrowser } from '../ui/client'
import { formatCount, Icon } from '../ui/parts'
import '../linus-common/settings-dialog.css'

interface SettingsProps {
  client: Client
  status: Status | null
  /** Öffnet «Abgleich im Einzelnen» */
  onSync: () => void
  onClose: () => void
  /** Der Dialog ist der einzige Inhalt eines Tabs (`SettingsPage`) */
  asPage?: boolean
}

/** Was die eigenen Abschnitte ohne Felder brauchen */
const Services = createContext<Pick<SettingsProps, 'client' | 'status' | 'onSync'> | null>(null)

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

// Nur was Linus-Suche allein hat; «Über» steht in jedem Linus-Add-in am Ende der Gruppe
const EXTRAS: ExtraSection[] = [
  { id: 'index-tools', title: 'Abgleich', load: async () => ({ default: IndexSection }) },
]

const asSibling = (group: SettingsGroup | null | undefined): SiblingSettings | null =>
  group && group.addonId !== null ? { ...group, addonId: group.addonId } : null

export function SettingsDialog({ client, status, onSync, onClose, asPage = false }: SettingsProps) {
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
      about: (addonId) => client.call('about', { addonId }),
      quickActions: {
        load: () => client.call('quickActions', null),
        change: (change) => client.call('changeQuickActions', change),
      },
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
          about: async () => {
            const about = await client.call('about', { addonId: null })
            if (!about) throw new Error('Linus-Suche antwortet nicht')
            return about
          },
        }}
        siblings={siblings}
        openLink={openInBrowser}
        siblingHint={(_, name) =>
          `Diese Einstellungen gehören zum Add-in ${name} und gelten sofort.`
        }
        asPage={asPage}
        onClose={onClose}
      />
    </Services.Provider>
  )
}
