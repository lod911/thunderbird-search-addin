import { render } from 'preact'
import { tb } from '../background/tb'
import { Client, closeOwnTab } from '../ui/client'
import { SettingsPage } from './SettingsPage'

// Als Tab geöffnet, stünde über dem Dialog eine Zeile mit der Adresse der Seite
void tb.searchTools.hideAddressBar().catch(() => false)

render(
  <SettingsPage
    client={new Client()}
    onClose={() =>
      // Mehr als den Dialog zeigt der Tab nicht
      void closeOwnTab().catch((error: unknown) => console.error('[Linus-Suche] Tab', error))
    }
  />,
  document.body,
)
