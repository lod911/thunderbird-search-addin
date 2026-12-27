// Der Tab, den der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet: nur der Dialog
// «Einstellungen», derselbe wie im Such-Tab, mit Linus-Suche zuoberst. «Abgleich im Einzelnen»
// geht im selben Tab auf.
import { useEffect, useState } from 'preact/hooks'
import type { Settings, Status } from '../shared/protocol'
import type { Client } from '../ui/client'
import { SyncDialog } from './Dialogs'
import { SettingsDialog } from './Settings'

interface SettingsPageProps {
  client: Client
  /** Schliesst den Tab */
  onClose: () => void
}

export function SettingsPage({ client, onClose }: SettingsPageProps) {
  const [status, setStatus] = useState<Status | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [isSync, setIsSync] = useState(false)

  useEffect(() => {
    void client.call('status', null).then(setStatus)
    void client.call('settings', null).then(setSettings)
    return client.onPush((push) => {
      if (push.push === 'status') setStatus(push.status)
      else if (push.push === 'settings') setSettings(push.settings)
    })
  }, [client])

  return isSync ? (
    <SyncDialog
      client={client}
      status={status}
      settings={settings}
      onPause={(isPaused) => void client.call('setSettings', { isPaused }).then(setSettings)}
      onClose={() => setIsSync(false)}
    />
  ) : (
    <SettingsDialog
      asPage
      client={client}
      status={status}
      onSync={() => setIsSync(true)}
      onClose={onClose}
    />
  )
}
