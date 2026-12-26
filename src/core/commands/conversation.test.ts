import { describe, expect, it, vi } from 'vitest'
import { createCommandsBridge, OWN_COMMANDS, parseSiblingCommands } from './conversation'

const CALENDAR = 'calendar-addin@lod911'

describe('Befehls-Gespräch: was ein anderes Linus-Add-in anbietet', () => {
  it('liest Name und Befehle', () => {
    const answer = {
      name: 'Linus-Kalender',
      commands: [
        { id: 'new-event', title: 'Neuer Termin …', hint: 'Im Kalender', keys: 'Strg+N' },
        { id: 'today', title: 'Heute', keywords: ['today', 'jetzt'] },
      ],
    }
    expect(parseSiblingCommands(CALENDAR, answer)).toEqual({
      addonId: CALENDAR,
      name: 'Linus-Kalender',
      commands: [
        {
          id: 'new-event',
          title: 'Neuer Termin …',
          hint: 'Im Kalender',
          keys: 'Strg+N',
        },
        { id: 'today', title: 'Heute', keywords: ['today', 'jetzt'] },
      ],
    })
  })

  it('nimmt ohne Namen den bekannten Namen zur Kennung', () => {
    const answer = { commands: [{ id: 'a', title: 'A' }] }
    expect(parseSiblingCommands(CALENDAR, answer)?.name).toBe('Linus-Kalender')
  })

  it('lässt einzeln weg, was nicht passt, und jede Kennung gilt nur einmal', () => {
    const answer = {
      name: 'Linus-Kalender',
      commands: [
        { id: 'ok', title: 'Bleibt', keywords: ['x'] },
        { id: 'hint', title: 'Hinweis ist kein Text', hint: 7 },
        { id: 'words', title: 'Suchwort ist kein Text', keywords: ['x', 3] },
        { id: '', title: 'Ohne Kennung' },
        { id: 'leer', title: '' },
        { id: 'ok', title: 'Doppelt' },
        'kein Befehl',
        null,
      ],
    }
    expect(parseSiblingCommands(CALENDAR, answer)?.commands).toEqual([
      { id: 'ok', title: 'Bleibt', keywords: ['x'] },
    ])
  })

  it('gilt als «hat keine Befehle», wenn nichts Gültiges dabei ist', () => {
    expect(parseSiblingCommands(CALENDAR, { name: 'X', commands: [] })).toBeNull()
    expect(parseSiblingCommands(CALENDAR, { name: 'X', commands: [{ id: 1 }] })).toBeNull()
    expect(parseSiblingCommands(CALENDAR, { name: 'X' })).toBeNull()
    expect(parseSiblingCommands(CALENDAR, undefined)).toBeNull()
  })

  it('liest von einer fremden Kennung und von sich selbst nichts', () => {
    const answer = { name: 'Fremd', commands: [{ id: 'a', title: 'A' }] }
    expect(parseSiblingCommands('fremd@example.com', answer)).toBeNull()
    expect(parseSiblingCommands('search-addin@lod911', answer)).toBeNull()
  })
})

describe('Befehls-Gespräch: Linus-Suche antwortet', () => {
  const bridge = (run = vi.fn(async () => {})) => ({
    run,
    answer: createCommandsBridge({ name: () => 'Linus-Suche', run }),
  })

  it('nennt ihre vier Befehle mit Suchwörtern', async () => {
    const { answer } = bridge()
    const reply = await answer({ type: 'commands' }, CALENDAR)
    expect(reply).toEqual({ name: 'Linus-Suche', commands: OWN_COMMANDS })
    expect(OWN_COMMANDS.map((command) => command.id)).toEqual([
      'search',
      'quick',
      'new-tab',
      'settings',
    ])
    expect(OWN_COMMANDS.every((command) => (command.keywords ?? []).length > 0)).toBe(true)
  })

  it('was sie nennt, versteht die lesende Seite eines Geschwisters unverändert', async () => {
    // Die Antwort der Suche, gelesen wie die eines anderen Add-ins
    const reply = await bridge().answer({ type: 'commands' }, CALENDAR)
    const read = parseSiblingCommands(CALENDAR, reply)
    expect(read?.commands).toEqual(OWN_COMMANDS)
  })

  it('führt einen eigenen Befehl aus und meldet ok', async () => {
    const { answer, run } = bridge()
    await expect(answer({ type: 'runCommand', id: 'quick' }, CALENDAR)).resolves.toEqual({
      ok: true,
    })
    expect(run).toHaveBeenCalledWith('quick')
  })

  it('meldet ok: false bei unbekanntem Befehl und wenn das Ausführen scheitert', async () => {
    const { answer, run } = bridge()
    await expect(answer({ type: 'runCommand', id: 'gibt-es-nicht' }, CALENDAR)).resolves.toEqual({
      ok: false,
    })
    expect(run).not.toHaveBeenCalled()
    const failing = bridge(vi.fn(async () => Promise.reject(new Error('kaputt'))))
    await expect(failing.answer({ type: 'runCommand', id: 'search' }, CALENDAR)).resolves.toEqual({
      ok: false,
    })
  })

  it('antwortet nur Linus-Add-ins und nur auf ihre zwei Fragen', () => {
    const { answer, run } = bridge()
    expect(answer({ type: 'commands' }, 'fremd@example.com')).toBeUndefined()
    expect(answer({ type: 'runCommand', id: 'quick' }, undefined)).toBeUndefined()
    expect(answer({ type: 'settings' }, CALENDAR)).toBeUndefined()
    expect(answer('commands', CALENDAR)).toBeUndefined()
    expect(run).not.toHaveBeenCalled()
  })
})
