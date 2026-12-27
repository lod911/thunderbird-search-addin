// Attrappe eines Schwester-Add-ins (sie trägt die Kennung von Linus-Kalender).
//
// Fragende Seite: Jeder Klick auf den Knopf schickt den nächsten Aufruf an Linus-Suche; die
// Antwort steht danach im Titel des Knopfs.
// Antwortende Seite: Sie beantwortet das Einstellungs- und das Befehls-Gespräch und «Eintrag
// zeigen», wie Linus-Kalender es tut; was bei ihr ausgelöst wurde, steht im Titel des Knopfs.
const SEARCH = 'search-addin@lod911'

const CALLS = [
  { linusSuche: 'quick' },
  { linusSuche: 'search', query: 'tirana' },
  { linusSuche: 'new-tab' },
  { linusSuche: 'unbekannt' },
  { type: 'commands' },
  { type: 'runCommand', id: 'new-tab' },
  { type: 'runCommand', id: 'gibt-es-nicht' },
  { type: 'settings' },
  { type: 'setSetting', key: 'hideSearchBar', value: true },
  { type: 'setSetting', key: 'hideSearchBar', value: 'ja' },
  { type: 'setSetting', key: 'hideSearchBar', value: false },
  { type: 'runCommand', id: 'settings' },
]
let next = 0

messenger.browserAction.onClicked.addListener(async () => {
  const call = CALLS[next % CALLS.length]
  next += 1
  const reply = await messenger.runtime.sendMessage(SEARCH, call).catch(() => null)
  await messenger.browserAction.setTitle({
    title: `Antwort ${next}: ${JSON.stringify(reply ?? null)}`,
  })
})

const settings = { weekNumbers: false, firstDay: '1' }

const describe = () => ({
  name: 'Linus-Kalender',
  sections: [
    {
      id: 'view',
      title: 'Ansicht',
      fields: [
        {
          key: 'weekNumbers',
          label: 'Wochennummern zeigen',
          kind: 'check',
          value: settings.weekNumbers,
        },
        {
          key: 'firstDay',
          label: 'Woche beginnt am',
          kind: 'select',
          value: settings.firstDay,
          options: [
            { value: '1', label: 'Montag' },
            { value: '0', label: 'Sonntag' },
          ],
        },
      ],
    },
  ],
})

messenger.runtime.onMessageExternal.addListener((message, sender) => {
  if (sender.id !== SEARCH || typeof message !== 'object' || message === null) return undefined
  // Was ausgelöst wurde, steht danach im Titel des Knopfs; blosses Nachfragen nicht
  if (!['settings', 'commands'].includes(message.type)) {
    void messenger.browserAction.setTitle({ title: `Empfangen: ${JSON.stringify(message)}` })
  }
  switch (message.type) {
    case 'settings':
      return Promise.resolve(describe())
    case 'setSetting': {
      const isKnown =
        message.key in settings && typeof message.value === typeof settings[message.key]
      if (isKnown) settings[message.key] = message.value
      return Promise.resolve({ ...describe(), changed: isKnown })
    }
    case 'commands':
      return Promise.resolve({
        name: 'Linus-Kalender',
        commands: [
          { id: 'new-event', title: 'Neuer Termin', keys: 'Strg+N', keywords: ['anlegen'] },
          { id: 'open-tasks', title: 'Linus-Aufgaben öffnen', keywords: ['todo'] },
        ],
      })
    case 'runCommand':
      return Promise.resolve({ ok: message.id === 'new-event' || message.id === 'open-tasks' })
    case 'showItem':
      return Promise.resolve({ handled: true })
    default:
      return undefined
  }
})
