import { render } from 'preact'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinusAbout } from '../linus-common/about'
import type { QuickActionsState } from '../linus-common/quick-actions'
import type { SettingsGroup, Status } from '../shared/protocol'
import type { Client } from '../ui/client'
import '../ui/base.css'
import './search.css'

// `ui/client.ts` greift beim Laden auf `messenger.runtime` zu
let Settings: typeof import('./Settings')

beforeAll(async () => {
  ;(globalThis as unknown as { messenger: unknown }).messenger = {
    runtime: {
      connect: () => ({
        postMessage: () => {},
        onMessage: { addListener: () => {} },
        onDisconnect: { addListener: () => {} },
      }),
      getManifest: () => ({ version: '9.8.7' }),
      getURL: (path: string) => path,
    },
    windows: { openDefaultBrowser },
  }
  Settings = await import('./Settings')
})

const CALENDAR = 'calendar-addin@lod911'
const openDefaultBrowser = vi.fn(async (_url: string) => {})

const aboutOf = (name: string, version: string): LinusAbout => ({
  name,
  version,
  copyright: 'Copyright (C) 2026 Li.O.',
  repository: 'https://github.com/lod911/beispiel',
  licenseNote: 'Freie Software.',
  notice: `Based on ${name}`,
  license: 'GNU GENERAL PUBLIC LICENSE',
  changelog: [{ version, date: '2026-12-26', changes: [`Neu in ${name}`] }],
  libraries: {
    bundled: [
      {
        name: 'preact',
        version: '11.3.0',
        license: 'MIT',
        npmUrl: 'https://www.npmjs.com/package/preact',
        sourceUrl: null,
      },
    ],
    tools: [],
  },
})

const own = (isOn = true): SettingsGroup => ({
  addonId: null,
  name: 'Linus-Suche',
  sections: [
    {
      id: 'use',
      title: 'Bedienung',
      fields: [{ key: 'ctrlF', kind: 'check', label: 'Strg+F öffnet Linus-Suche', value: isOn }],
    },
    {
      id: 'look',
      title: 'Aussehen',
      fields: [
        {
          key: 'markColor',
          kind: 'color',
          label: 'Farbe der Fundstellen',
          value: '',
          fallback: '#ffe066',
        },
      ],
    },
  ],
})

const calendar = (view = 'week'): SettingsGroup => ({
  addonId: CALENDAR,
  name: 'Linus-Kalender',
  sections: [
    {
      id: 'general',
      title: 'Allgemein',
      fields: [
        {
          key: 'startView',
          kind: 'select',
          label: 'Startansicht',
          value: view,
          options: [
            { value: 'week', label: 'Woche' },
            { value: 'month', label: 'Monat' },
          ],
        },
      ],
    },
  ],
})

const QUICK_ACTIONS: QuickActionsState = {
  accounts: [{ id: 'office', name: 'Büro', folders: [{ path: '/Archiv', name: 'Archiv' }] }],
  actions: [
    {
      id: 'a',
      name: 'Ablegen',
      color: '#1f6feb',
      accountId: 'office',
      folderPath: '/Archiv',
      folderName: 'Archiv',
    },
  ],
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
const tab = (label: string) => {
  const found = $$('[role="tab"]').find((each) => each.textContent === label)
  if (!found) throw new Error(`Abschnitt «${label}» fehlt`)
  return found
}

async function show(groups: SettingsGroup[] = [own(), calendar()]) {
  const call = vi.fn(async (name: string, input: unknown) => {
    if (name === 'allSettings') return groups
    if (name === 'changeSetting') {
      const { addonId } = input as { addonId: string | null }
      return addonId === null ? own(false) : calendar('month')
    }
    if (name === 'about') {
      const { addonId } = input as { addonId: string | null }
      if (addonId === null) return aboutOf('Linus-Suche', '9.8.7')
      return addonId === CALENDAR ? aboutOf('Linus-Kalender', '1.7.0') : null
    }
    if (name === 'quickActions') return QUICK_ACTIONS
    if (name === 'changeQuickActions') return { state: { ...QUICK_ACTIONS, actions: [] } }
    return null
  })
  const onSync = vi.fn()
  const onClose = vi.fn()
  const client = { call, onPush: () => () => {} } as unknown as Client
  render(
    <Settings.SettingsDialog client={client} status={status} onSync={onSync} onClose={onClose} />,
    host,
  )
  await settled()
  return { call, onSync, onClose }
}

beforeEach(() => {
  localStorage.clear()
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  render(null, host)
  host.remove()
})

describe('Einstellungen im Such-Tab: der gemeinsame Dialog', () => {
  it('zeigt links zuerst Linus-Suche mit ihren Abschnitten, dann die anderen Add-ins', async () => {
    await show()
    expect($$('.setn .grp').map((each) => each.textContent)).toEqual([
      'Linus-Suche',
      'Linus-Kalender',
    ])
    expect($$('[role="tab"]').map((each) => each.textContent)).toEqual([
      'Bedienung',
      'Aussehen',
      'Abgleich',
      'Über',
      'Allgemein',
      'Über',
    ])
    expect($('[role="tab"][aria-selected="true"]')?.textContent).toBe('Bedienung')
    const side = $('.setn')?.getBoundingClientRect()
    const panel = $('.tabp')?.getBoundingClientRect()
    expect(side && panel && side.right <= panel.left).toBe(true)
  })

  it('nimmt die Farben des Such-Tabs', async () => {
    await show()
    const dialog = $('[role="dialog"]') as HTMLElement
    const pane = getComputedStyle(document.documentElement).getPropertyValue('--pane').trim()
    const probe = document.createElement('i')
    probe.style.color = pane
    document.body.append(probe)
    expect(getComputedStyle(dialog).backgroundColor).toBe(getComputedStyle(probe).color)
    probe.remove()
  })

  it('speichert eine eigene Einstellung über das Hintergrundskript und zeigt den Stand danach', async () => {
    const { call } = await show()
    $<HTMLInputElement>('input[data-k="ctrlF"]')?.click()
    await settled()
    expect(call).toHaveBeenCalledWith('changeSetting', {
      addonId: null,
      key: 'ctrlF',
      value: false,
    })
    expect($<HTMLInputElement>('input[data-k="ctrlF"]')?.checked).toBe(false)
  })

  it('schickt die Änderung an einer Einstellung von Linus-Kalender dorthin', async () => {
    const { call } = await show()
    tab('Allgemein').click()
    await settled()
    const field = $<HTMLSelectElement>('select[data-mk="startView"]')
    if (!field) throw new Error('Feld fehlt')
    field.value = 'month'
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await settled()
    expect(call).toHaveBeenCalledWith('changeSetting', {
      addonId: CALENDAR,
      key: 'startView',
      value: 'month',
    })
    expect($<HTMLSelectElement>('select[data-mk="startView"]')?.value).toBe('month')
  })

  it('zeigt ohne eigene Farbe das vorgegebene Gelb der Fundstellen', async () => {
    await show()
    tab('Aussehen').click()
    await settled()
    expect($<HTMLInputElement>('input[data-k="markColor"]')?.value).toBe('#ffe066')
  })

  it('führt aus «Abgleich» zum Abgleich im Einzelnen', async () => {
    const { call, onSync } = await show()
    tab('Abgleich').click()
    await settled()
    expect($('.tabp')?.textContent).toContain('1’200 Mails')
    const buttons = $$('.tabp button')
    buttons.find((each) => each.textContent?.includes('Jetzt abgleichen'))?.click()
    expect(call).toHaveBeenCalledWith('control', { what: 'sync' })
    buttons.find((each) => each.textContent?.includes('Abgleich im Einzelnen'))?.click()
    expect(onSync).toHaveBeenCalledTimes(1)
  })

  it('hat am Ende der eigenen Gruppe einen einzigen Eintrag «Über»', async () => {
    await show()
    const ownTabs = $$('.setn [role="tab"]')
      .filter((each) => !each.id.includes('-calendar-'))
      .map((each) => each.textContent)
    expect(ownTabs).toEqual(['Bedienung', 'Aussehen', 'Abgleich', 'Über'])
  })

  it('zeigt unter «Über» die Laschen Über, Change-Log und 3rd-Party Libraries, «Über» zuerst', async () => {
    const { call } = await show()
    $('#settings-tab-about')?.click()
    await settled()
    expect(call).toHaveBeenCalledWith('about', { addonId: null })
    expect($$('.abt [role="tab"]').map((each) => each.textContent)).toEqual([
      'Über',
      'Change-Log',
      '3rd-Party Libraries',
    ])
    expect($('.abt .ver')?.textContent).toBe('Version 9.8.7')
    expect($('.abt .apan')?.textContent).toContain('Based on Linus-Suche')
    $('#about-tab-changelog')?.click()
    await settled()
    expect($('.abt .apan')?.textContent).toContain('Neu in Linus-Suche')
    $('#about-tab-libraries')?.click()
    await settled()
    expect($('.abt .libs')?.textContent).toContain('preact')
  })

  it('öffnet Links aus «Über» im Browser des Systems', async () => {
    await show()
    $('#settings-tab-about')?.click()
    await settled()
    $('#about-tab-libraries')?.click()
    await settled()
    $<HTMLAnchorElement>('.abt .libs a')?.click()
    expect(openDefaultBrowser).toHaveBeenCalledWith('https://www.npmjs.com/package/preact')
  })

  it('zeigt «Über» eines anderen Add-ins aus dessen Antwort', async () => {
    const { call } = await show()
    $('#settings-tab-calendar-about')?.click()
    await settled()
    expect(call).toHaveBeenCalledWith('about', { addonId: CALENDAR })
    $('#about-tab-changelog')?.click()
    await settled()
    expect($('.abt .apan')?.textContent).toContain('Neu in Linus-Kalender')
  })

  it('zeigt und ändert die Quick Actions in der Gruppe von Linus-Mail', async () => {
    const mail: SettingsGroup = {
      addonId: 'mail-addin@lod911',
      name: 'Linus-Mail',
      subgroup: 'Linus-Editor',
      quickActions: true,
      sections: calendar().sections,
    }
    const { call } = await show([own(), mail])
    expect($$('.setn .tabs > button').map((each) => each.textContent)).toEqual([
      'Linus-Suche',
      'Bedienung',
      'Aussehen',
      'Abgleich',
      'Über',
      'Linus-Mail',
      'Linus-Editor',
      'Allgemein',
      'Quick Actions',
      'Über',
    ])
    tab('Quick Actions').click()
    await settled()
    expect($('[data-action="a"] .t')?.textContent).toBe('AblegenArchiv')
    $('[data-remove="a"]')?.click()
    await settled()
    expect(call).toHaveBeenCalledWith('changeQuickActions', { kind: 'remove', id: 'a' })
    expect($('[data-action="a"]')).toBeNull()
    expect($('[data-act="undo"]')).not.toBeNull()
  })

  it('zeigt ohne andere Add-ins nur die eigene Gruppe', async () => {
    await show([own()])
    expect($$('.setn .grp').map((each) => each.textContent)).toEqual(['Linus-Suche'])
  })
})
