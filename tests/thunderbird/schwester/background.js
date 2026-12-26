// Jeder Klick auf den Knopf schickt den nächsten Aufruf an Linus-Suche.
const CALLS = [
  { linusSuche: 'quick' },
  { linusSuche: 'search', query: 'tirana' },
  { linusSuche: 'new-tab' },
  { linusSuche: 'unbekannt' },
]
let next = 0

messenger.browserAction.onClicked.addListener(async () => {
  const call = CALLS[next % CALLS.length]
  next += 1
  const reply = await messenger.runtime.sendMessage('search-addin@lod911', call).catch(() => null)
  await messenger.browserAction.setTitle({
    title: `Antwort ${next}: ${JSON.stringify(reply ?? null)}`,
  })
})
