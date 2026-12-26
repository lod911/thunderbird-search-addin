import { describe, expect, it, vi } from 'vitest'
import type { Doc } from '../core/types'
import { Actions } from './actions'
import type { Indexer } from './indexer'
import type { Tb } from './tb'

const CALENDAR = 'calendar-addin@lod911'
const VIEWER = 'mail-viewer-addin@lod911'

const base: Doc = {
  key: 'm:1',
  art: 'mail',
  titel: 'Offerte',
  wer: 'Mira',
  vonAdr: 'mira@reisewerk.example',
  an: [],
  datum: 0,
  tags: [],
  firma: [],
  anh: false,
  size: 0,
  ref: { folderId: 'a1://Projekte', headerMessageId: '1@test' },
}

const DOCS: Record<string, Doc> = {
  mail: base,
  file: {
    ...base,
    key: 'a:1|1.2',
    art: 'anhang',
    titel: 'Offerte.pdf',
    ref: { ...base.ref, part: '1.2' },
  },
  event: { ...base, key: 't:c1|e1', art: 'termin', ref: { calendarId: 'c1', itemId: 'e1' } },
  task: { ...base, key: 'g:c1|t1', art: 'aufgabe', ref: { calendarId: 'c1', itemId: 't1' } },
  contact: { ...base, key: 'k:1', art: 'kontakt', ref: { bookId: 'b1', contactId: 'k1' } },
}

/** Ein Geschwister-Add-in fehlt (die Frage scheitert) oder antwortet mit `answers[Kennung]` */
function setup(answers: Record<string, unknown> = {}) {
  const calls: string[] = []
  const log =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push(`${name} ${JSON.stringify(args)}`)
    }
  const tb = {
    mailTabs: {
      query: async () => [{ id: 7, windowId: 3 }],
      setSelectedMessages: log('setSelectedMessages'),
    },
    tabs: { update: log('tabs.update') },
    windows: { update: log('windows.update') },
    messageDisplay: { open: log('messageDisplay.open') },
    messages: { openAttachment: log('openAttachment') },
    searchTools: {
      showItem: log('showItem'),
      openItem: log('openItem'),
      openContact: log('openContact'),
    },
  } as unknown as Tb
  const indexer = {
    index: { get: (key: string) => ({ doc: Object.values(DOCS).find((doc) => doc.key === key) }) },
    messageId: async () => 42,
  } as unknown as Indexer
  const ask = vi.fn(async (addonId: string, _message: unknown) => {
    if (!(addonId in answers)) throw new Error('Could not establish connection')
    return answers[addonId]
  })
  return { actions: new Actions(tb, indexer, ask), calls, ask }
}

describe('«Am Ort zeigen»: wählt den Eintrag dort, wo er liegt, und öffnet ihn nicht', () => {
  it('eine Mail: wechselt in ihren Ordner und wählt sie', async () => {
    const { actions, calls } = setup()
    await actions.run('locate', DOCS.mail?.key ?? '', undefined)
    expect(calls).toEqual([
      'setSelectedMessages [7,[42]]',
      'tabs.update [7,{"active":true}]',
      'windows.update [3,{"focused":true}]',
    ])
  })

  it('ein Anhang: wählt die Mail, an der er hängt', async () => {
    const { actions, calls } = setup()
    await actions.run('locate', DOCS.file?.key ?? '', undefined)
    expect(calls[0]).toBe('setSelectedMessages [7,[42]]')
    expect(calls.some((call) => call.startsWith('openAttachment'))).toBe(false)
  })

  it('ein Termin: Linus-Kalender zeigt ihn, wenn er da ist', async () => {
    const { actions, calls, ask } = setup({ [CALENDAR]: { handled: true } })
    await actions.run('locate', DOCS.event?.key ?? '', undefined)
    expect(ask).toHaveBeenCalledWith(CALENDAR, {
      type: 'showItem',
      calendarId: 'c1',
      id: 'e1',
      target: 'calendar',
    })
    expect(calls).toEqual([])
  })

  it('ein Termin ohne Linus-Kalender: Thunderbirds Kalender zeigt den Tag', async () => {
    const { actions, calls } = setup()
    await actions.run('locate', DOCS.event?.key ?? '', undefined)
    expect(calls).toEqual(['showItem ["c1","e1"]'])
  })

  it('eine Aufgabe, die Linus-Kalender nicht zeigen kann: Thunderbird zeigt sie', async () => {
    const { actions, calls, ask } = setup({ [CALENDAR]: { handled: false } })
    await actions.run('locate', DOCS.task?.key ?? '', undefined)
    expect(ask).toHaveBeenCalledWith(CALENDAR, {
      type: 'showItem',
      calendarId: 'c1',
      id: 't1',
      target: 'tasks',
    })
    expect(calls).toEqual(['showItem ["c1","t1"]'])
  })

  it('ein Kontakt: das Adressbuch zeigt seine Karte', async () => {
    const { actions, calls } = setup()
    await actions.run('locate', DOCS.contact?.key ?? '', undefined)
    expect(calls).toEqual(['openContact ["k1"]'])
  })
})

describe('Öffnen: Linus-Add-ins zeigen, was ihnen gehört', () => {
  it('ein Anhang öffnet sich im Overlay von Linus-Mail-Viewer', async () => {
    const { actions, calls, ask } = setup({ [VIEWER]: { handled: true } })
    await actions.run('open', DOCS.file?.key ?? '', 5)
    expect(ask).toHaveBeenCalledWith(VIEWER, {
      type: 'showAttachment',
      folderId: 'a1://Projekte',
      headerMessageId: '1@test',
      partName: '1.2',
      // Am Namen erkennt der Viewer, ob er den Anhang zeigt
      name: 'Offerte.pdf',
    })
    expect(calls).toEqual([])
  })

  it('ohne Linus-Mail-Viewer öffnet Thunderbird den Anhang', async () => {
    const { actions, calls } = setup()
    await actions.run('open', DOCS.file?.key ?? '', 5)
    expect(calls).toEqual(['openAttachment [42,"1.2",5]'])
  })

  it('«Im Kalender zeigen» fragt zuerst Linus-Kalender', async () => {
    const { actions, calls } = setup({ [CALENDAR]: { handled: true } })
    await actions.run('show', DOCS.event?.key ?? '', undefined)
    expect(calls).toEqual([])
  })

  it('eine Mail öffnet sich wie bisher in einem Tab', async () => {
    const { actions, calls, ask } = setup({ [VIEWER]: { handled: true } })
    await actions.run('open', DOCS.mail?.key ?? '', 5)
    expect(calls).toEqual(['messageDisplay.open [{"messageId":42,"location":"tab","active":true}]'])
    expect(ask).not.toHaveBeenCalled()
  })
})
