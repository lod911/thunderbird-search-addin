import { describe, expect, it } from 'vitest'
import { loadRecentCommands, rememberCommand } from './recent'

function fakeStore(start: Record<string, string> = {}) {
  const data = new Map(Object.entries(start))
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

describe('Zuletzt verwendete Befehle des Befehlsmenüs', () => {
  it('sind am Anfang leer', () => {
    expect(loadRecentCommands(fakeStore())).toEqual([])
  })

  it('führen den jüngsten zuerst und jeden nur einmal', () => {
    const store = fakeStore()
    rememberCommand(store, ':search')
    rememberCommand(store, 'calendar-addin@lod911:new-event')

    expect(rememberCommand(store, ':search')).toEqual([
      ':search',
      'calendar-addin@lod911:new-event',
    ])
    expect(loadRecentCommands(store)).toEqual([':search', 'calendar-addin@lod911:new-event'])
  })

  it('lesen nur, was eine Liste aus Kennungen ist', () => {
    expect(loadRecentCommands(fakeStore({ 'linus-suche-befehle': '[":search",7,null]' }))).toEqual([
      ':search',
    ])
    expect(loadRecentCommands(fakeStore({ 'linus-suche-befehle': '{kaputt' }))).toEqual([])
    expect(loadRecentCommands(fakeStore({ 'linus-suche-befehle': '"text"' }))).toEqual([])
  })

  it('gehen nicht verloren, wenn der Speicher nicht schreiben lässt', () => {
    const store = {
      getItem: () => null,
      setItem: () => {
        throw new Error('voll')
      },
    }

    expect(rememberCommand(store, ':search')).toEqual([':search'])
  })
})
