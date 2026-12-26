import { render } from 'preact'
import { tb } from '../background/tb'
import { Client } from '../ui/client'
import { App } from './App'

const params = new URLSearchParams(location.search)

// Als Tab geöffnet, stünde über der Suche eine Zeile mit der Adresse der Seite
void tb.searchTools.hideAddressBar().catch(() => false)

render(
  <App
    client={new Client()}
    initialQuery={params.get('q') ?? ''}
    withSettings={params.has('einstellungen')}
  />,
  document.body,
)
