// Der Tab, den der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet: nur der Dialog
// «Einstellungen», ohne Such-Tab dahinter.
import { render } from 'preact'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type SettingsGroup, type Status } from '../shared/protocol'
import type { Client, Push } from '../ui/client'
import '../ui/base.css'
import './search.css'

// `ui/client.ts` greift beim Laden auf `messenger.runtime` zu
let SettingsPage: typeof import('./SettingsPage').SettingsPage

beforeAll(async () => {
  ;(globalThis as unknown as { messenger: unknown }).messenger = { runtime: {}, windows: {} }
  SettingsPage = (await import('./SettingsPage')).SettingsPage
})

const OWN: SettingsGroup = {
  addonId: null,
  name: 'Linus-Suche',
  sections: [
    {
      id: 'use',
      title: 'Bedienung',
      fields: [{ key: 'takeCtrlF', label: 'Strg+F übernehmen', kind: 'check', value: true }],
    },
  ],
}
const CALENDAR: SettingsGroup = {
  addonId: 'calendar-addin@lod911',
  name: 'Linus-Kalender',
  sections: [{ id: 'general', title: 'Allgemein', fields: [] }],
}

const status = {
  state: 'bereit',
  waitsFor: null,
  counts: { mail: 1200, anhang: 30, termin: 4, aufgabe: 5, kontakt: 60 },
  accounts: [],
  textMissing: 0,
  filesMissing: 0,
  failed: 0,
  failedFolders: 0,
  version: 1,
} as Status

let host: HTMLElement
const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
const settled = async () => {
  await frame()
  await frame()
  await frame()
}
const $ = <T extends HTMLElement>(selector: string) => host.querySelector<T>(selector)
const $$ = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)]
const button = (label: string) => {
  const found = $$('button').find((each) => each.textContent?.trim().startsWith(label))
  if (!found) throw new Error(`Knopf «${label}» fehlt`)
  return found
}

async function show() {
  const listeners = new Set<(push: Push) => void>()
  const call = vi.fn(async (name: string) => {
    if (name === 'allSettings') return [OWN, CALENDAR]
    if (name === 'settings') return DEFAULT_SETTINGS
    if (name === 'status') return status
    if (name === 'setSettings') return { ...DEFAULT_SETTINGS, isPaused: true }
    if (name === 'syncLog') return []
    return null
  })
  const client = {
    call,
    onPush: (listener: (push: Push) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  } as unknown as Client
  const onClose = vi.fn()
  render(<SettingsPage client={client} onClose={onClose} />, host)
  await settled()
  const push = async (message: Push) => {
    for (const listener of listeners) listener(message)
    await settled()
  }
  return { call, onClose, push }
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  render(null, host)
  host.remove()
})

describe('Tab «Einstellungen» (Schraubenschlüssel der Add-on-Verwaltung)', () => {
  it('zeigt nur den Dialog, ohne Suchfeld und Treffer dahinter', async () => {
    await show()
    expect($$('[role="dialog"]')).toHaveLength(1)
    expect($('.lsd')?.classList.contains('page')).toBe(true)
    expect($('.searchbar')).toBeNull()
    expect(host.children).toHaveLength(1)
  })

  it('stellt Linus-Suche zuoberst, darunter die anderen Add-ins', async () => {
    await show()
    expect($$('.setn .grp').map((each) => each.textContent)).toEqual([
      'Linus-Suche',
      'Linus-Kalender',
    ])
    expect($('.setn [role="tab"][aria-selected="true"]')?.textContent).toBe('Bedienung')
  })

  it('nennt unter «Abgleich» den Stand des Verzeichnisses und folgt ihm', async () => {
    const { call, push } = await show()
    expect(call).toHaveBeenCalledWith('status', null)
    $('#settings-tab-index-tools')?.click()
    await settled()
    expect($('[data-section="index-tools"]')?.textContent).toContain('30 Anhänge')
    await push({ push: 'status', status: { ...status, counts: { ...status.counts, anhang: 31 } } })
    expect($('[data-section="index-tools"]')?.textContent).toContain('31 Anhänge')
  })

  it('öffnet «Abgleich im Einzelnen» im selben Tab und kehrt danach zu den Einstellungen zurück', async () => {
    await show()
    $('#settings-tab-index-tools')?.click()
    await settled()
    button('Abgleich im Einzelnen').click()
    await settled()
    expect($('[role="dialog"] h2')?.textContent).toBe('Abgleich im Einzelnen')
    expect($('.setd')).toBeNull()
    $('[role="dialog"]')?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    await settled()
    expect($('.setd h2')?.textContent).toBe('Einstellungen')
  })

  it('schliesst den Tab mit «Schliessen», nicht mit einem Klick daneben', async () => {
    const { onClose } = await show()
    $('.lsd')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(onClose).not.toHaveBeenCalled()
    $<HTMLButtonElement>('.setd .shead .ib')?.click()
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
