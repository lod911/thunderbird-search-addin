import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let outDir: string

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), 'search-addin-build-'))
  await build({ logLevel: 'silent', build: { outDir } })
}, 60_000)

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true })
})

const builtFile = (path: string) => join(outDir, path)
const read = (path: string) => readFileSync(builtFile(path), 'utf8')

interface Manifest {
  icons: Record<string, string>
  background: { page: string }
  browser_action: { default_icon: string }
  options_ui: { page: string }
  experiment_apis: Record<string, { schema: string; parent: { script: string } }>
}

describe('Build-Ergebnis', () => {
  it('enthält manifest.json und die deutschen UI-Texte', () => {
    expect(existsSync(builtFile('manifest.json'))).toBe(true)
    expect(existsSync(builtFile('_locales/de/messages.json'))).toBe(true)
  })

  it('enthält jede Datei, auf die das Manifest verweist', () => {
    const manifest = JSON.parse(read('manifest.json')) as Manifest
    const referenced = [
      ...Object.values(manifest.icons),
      manifest.background.page,
      manifest.browser_action.default_icon,
      manifest.options_ui.page.replace(/\?.*$/, ''),
    ]
    for (const path of referenced) {
      expect(existsSync(builtFile(path)), path).toBe(true)
    }
  })

  it('enthält Schema und Skript des Experiments', () => {
    const { experiment_apis } = JSON.parse(read('manifest.json')) as Manifest
    for (const { schema, parent } of Object.values(experiment_apis)) {
      expect(existsSync(builtFile(schema)), schema).toBe(true)
      expect(existsSync(builtFile(parent.script)), parent.script).toBe(true)
    }
  })

  it('enthält Hintergrundseite, Such-Tab und Schnellfeld samt ihren Skripten', () => {
    for (const page of ['background/background.html', 'search/search.html', 'quick/quick.html']) {
      const html = read(page)
      const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((found) => found[1])
      expect(scripts.length, page).toBeGreaterThan(0)
      for (const src of scripts) {
        expect(existsSync(builtFile((src ?? '').replace(/^\//, ''))), `${page}: ${src}`).toBe(true)
      }
    }
  })

  it('bringt pdf.js mit, samt Zeichentabellen, und lädt nichts aus dem Netz nach', () => {
    const chunks = readdirSync(builtFile('chunks'))
    expect(chunks.some((name) => name.startsWith('pdf-text'))).toBe(true)
    expect(readdirSync(builtFile('pdfjs/cmaps')).length).toBeGreaterThan(100)
    expect(existsSync(builtFile('pdfjs/LICENSE'))).toBe(true)
  })

  it('enthält Lizenz und Urhebervermerk', () => {
    expect(read('LICENSE')).toContain('GNU GENERAL PUBLIC LICENSE')
    expect(read('NOTICE')).toContain('Copyright (C) 2026 Li.O.')
    expect(read('NOTICE')).toContain('Linus-Suche')
  })

  it('übernimmt keine Platzhalter- oder Testdateien', () => {
    expect(existsSync(builtFile('assets/.gitkeep'))).toBe(false)
    expect(existsSync(builtFile('manifest.test.ts'))).toBe(false)
    expect(existsSync(builtFile('core/core.test.ts'))).toBe(false)
  })
})
