import { describe, expect, it, vi } from 'vitest'
import changelog from '../changelog.json'
import { describeAbout, REPOSITORY } from './about'

/** Veröffentlicht ist nichts */
const none = async () => []

describe('Was Linus-Suche unter «Über» von sich sagt', () => {
  it('nennt Namen, Version, Repository, Vermerk und Lizenz aus dem Paket', async () => {
    const about = await describeAbout('Linus-Suche', '0.2.0', none)
    expect(about.name).toBe('Linus-Suche')
    expect(about.version).toBe('0.2.0')
    expect(about.repository).toBe(REPOSITORY)
    expect(about.copyright).toBe('Copyright (C) 2026 Li.O.')
    expect(about.notice).toContain('Based on Linus-Suche')
    expect(about.notice).toContain('Based on Linus-Mail-Viewer')
    expect(about.license).toContain('GNU GENERAL PUBLIC LICENSE')
    expect(about.licenseNote).toContain('GNU General Public License')
  })

  it('zeigt den Change-Log bis zur installierten Version, neueste zuerst', async () => {
    const about = await describeAbout('Linus-Suche', '0.1.0', none)
    const versions = about.changelog.map((entry) => entry.version)
    expect(versions[0]).toBe('0.1.0')
    expect(versions).not.toContain('0.2.0')
    const all = await describeAbout('Linus-Suche', '99.0.0', none)
    expect(all.changelog).toHaveLength(changelog.length)
  })

  it('listet die Pakete aus package.json', async () => {
    const { bundled, tools } = (await describeAbout('Linus-Suche', '0.2.0', none)).libraries
    expect(bundled.map((library) => library.name)).toEqual(
      expect.arrayContaining(['pdfjs-dist', 'preact']),
    )
    expect(tools.map((library) => library.name)).toContain('vitest')
  })

  it('nennt, was neuer veröffentlicht ist, und kommt auch ohne Netz zurecht', async () => {
    const newer = { version: '99.0.0', date: '2027-01-10', changes: ['Etwas Neues'] }
    expect((await describeAbout('Linus-Suche', '0.3.0', none)).newer).toEqual([])
    expect((await describeAbout('Linus-Suche', '0.3.0', async () => [newer])).newer).toEqual([
      newer,
    ])
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const offline = await describeAbout('Linus-Suche', '0.3.0', () =>
      Promise.reject(new Error('kein Netz')),
    )
    quiet.mockRestore()
    expect(offline.newer).toBeNull()
    expect(offline.changelog.length).toBeGreaterThan(0)
  })
})
