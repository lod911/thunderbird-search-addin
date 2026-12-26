import { describe, expect, it } from 'vitest'
import changelog from '../changelog.json'
import { describeAbout, REPOSITORY } from './about'

describe('Was Linus-Suche unter «Über» von sich sagt', () => {
  it('nennt Namen, Version, Repository, Vermerk und Lizenz aus dem Paket', () => {
    const about = describeAbout('Linus-Suche', '0.2.0')
    expect(about.name).toBe('Linus-Suche')
    expect(about.version).toBe('0.2.0')
    expect(about.repository).toBe(REPOSITORY)
    expect(about.copyright).toBe('Copyright (C) 2026 Li.O.')
    expect(about.notice).toContain('Based on Linus-Suche')
    expect(about.notice).toContain('Based on Linus-Mail-Viewer')
    expect(about.license).toContain('GNU GENERAL PUBLIC LICENSE')
    expect(about.licenseNote).toContain('GNU General Public License')
  })

  it('zeigt den Change-Log bis zur installierten Version, neueste zuerst', () => {
    const about = describeAbout('Linus-Suche', '0.1.0')
    const versions = about.changelog.map((entry) => entry.version)
    expect(versions[0]).toBe('0.1.0')
    expect(versions).not.toContain('0.2.0')
    const all = describeAbout('Linus-Suche', '99.0.0')
    expect(all.changelog).toHaveLength(changelog.length)
  })

  it('listet die Pakete aus package.json', () => {
    const { bundled, tools } = describeAbout('Linus-Suche', '0.2.0').libraries
    expect(bundled.map((library) => library.name)).toEqual(
      expect.arrayContaining(['pdfjs-dist', 'preact']),
    )
    expect(tools.map((library) => library.name)).toContain('vitest')
  })

  it('sagt nichts zu neueren Versionen: Linus-Suche geht dafür nicht ins Netz', () => {
    expect('newer' in describeAbout('Linus-Suche', '0.2.0')).toBe(false)
  })
})
