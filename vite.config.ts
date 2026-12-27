import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import preact from '@preact/preset-vite'
import { playwright } from '@vitest/browser-playwright'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { readLibraries } from './scripts/libraries.ts'

const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url))

// Dateien, die Thunderbird direkt liest und die kein Skript importiert
const STATIC_ADDON_FILES = ['manifest.json', '_locales', 'assets', 'experiment']
// Liegen an der Wurzel des Repositories; die Lizenz verlangt sie in jeder Kopie, also auch im .xpi
const LEGAL_FILES = ['LICENSE', 'NOTICE']

function copyStaticAddonFiles(): Plugin {
  const srcRoot = src('')
  const collect = (path: string): string[] =>
    readdirSync(path, { withFileTypes: true, recursive: true })
      // Tests liegen neben dem Code, gehören aber nicht ins Add-in
      .filter(
        (entry) => entry.isFile() && !entry.name.startsWith('.') && !entry.name.includes('.test.'),
      )
      .map((entry) => join(entry.parentPath, entry.name))

  return {
    name: 'copy-static-addon-files',
    generateBundle() {
      for (const fileName of LEGAL_FILES) {
        const path = fileURLToPath(new URL(`./${fileName}`, import.meta.url))
        this.emitFile({ type: 'asset', fileName, source: readFileSync(path) })
      }
      for (const name of STATIC_ADDON_FILES) {
        const path = src(name)
        if (!existsSync(path)) continue
        for (const file of name.includes('.') ? [path] : collect(path)) {
          this.emitFile({
            type: 'asset',
            fileName: relative(srcRoot, file).replaceAll('\\', '/'),
            source: readFileSync(file),
          })
        }
      }
    },
  }
}

/** `import … from 'virtual:libraries'`: die verwendeten Pakete, immer passend zum Build */
function libraryList(): Plugin {
  const id = 'virtual:libraries'
  return {
    name: 'library-list',
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load(resolved) {
      if (resolved !== `\0${id}`) return null
      return `export default ${JSON.stringify(readLibraries(fileURLToPath(new URL('.', import.meta.url))))}`
    },
  }
}

const PDFJS = fileURLToPath(new URL('./node_modules/pdfjs-dist/', import.meta.url))
/**
 * Was pdf.js bei Bedarf nachlädt: die Zeichentabellen für asiatische Schriften. Schriften und
 * Bild-Entpacker braucht es nicht, weil Linus-Suche nur den Text liest und nichts zeichnet.
 */
const PDFJS_FILES = /^(LICENSE|cmaps\/.*)$/

function pdfjsFiles(): Plugin {
  return {
    name: 'pdfjs-files',
    generateBundle() {
      for (const entry of readdirSync(PDFJS, { withFileTypes: true, recursive: true })) {
        const path = join(entry.parentPath, entry.name)
        const name = relative(PDFJS, path).replaceAll('\\', '/')
        if (!entry.isFile() || !PDFJS_FILES.test(name)) continue
        this.emitFile({ type: 'asset', fileName: `pdfjs/${name}`, source: readFileSync(path) })
      }
    },
    // In den Browser-Tests dieselben Adressen wie im Add-in
    configureServer({ middlewares }) {
      // Unverändert wie im Paket: Vite bräuchte darin seinen Client, den es im Worker nicht gibt
      middlewares.use((request, response, next) => {
        if (request.url !== '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs') return next()
        response.setHeader('Content-Type', 'text/javascript')
        response.end(readFileSync(join(PDFJS, 'build/pdf.worker.min.mjs')))
      })
      middlewares.use('/pdfjs', (request, response, next) => {
        const name = (request.url ?? '').slice(1).replace(/\?.*$/, '')
        if (!PDFJS_FILES.test(name) || name.includes('..')) return next()
        if (name.endsWith('.js')) response.setHeader('Content-Type', 'text/javascript')
        response.end(readFileSync(join(PDFJS, name)))
      })
    },
  }
}

export default defineConfig({
  root: 'src',
  plugins: [preact(), copyStaticAddonFiles(), pdfjsFiles(), libraryList()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // Sourcemaps: Fehler in der Thunderbird-Fehlerkonsole zeigen auf den TypeScript-Quelltext
    sourcemap: true,
    rolldownOptions: {
      input: {
        background: src('background/background.html'),
        search: src('search/search.html'),
        // Der Tab, den der Schraubenschlüssel der Add-on-Verwaltung öffnet: nur die Einstellungen
        settings: src('search/settings.html'),
        quick: src('quick/quick.html'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        // Der Worker von pdf.js heisst .mjs; nur .js gilt überall sicher als JavaScript
        assetFileNames: ({ names }) =>
          names.some((name) => name.endsWith('.mjs'))
            ? 'assets/[name]-[hash].js'
            : 'assets/[name]-[hash][extname]',
      },
    },
  },
  test: {
    root: '.',
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['{src,tests,scripts}/**/*.test.{ts,tsx}'],
          exclude: ['**/*.browser.test.{ts,tsx}', 'tests/thunderbird/**', 'node_modules/**'],
        },
      },
      {
        // Lokale Prüfungen im installierten Thunderbird (npm run test:tb), nicht in der CI.
        extends: true,
        test: {
          name: 'thunderbird',
          environment: 'node',
          include: ['tests/thunderbird/**/*.tb.test.ts'],
          testTimeout: 60_000,
          hookTimeout: 120_000,
          // Jede Datei startet ein eigenes Thunderbird mit eigenem Profil
          maxWorkers: 4,
        },
      },
      {
        extends: true,
        // Sonst entdeckt Vite pdf.js erst mitten im Lauf und lädt die Testseite neu
        optimizeDeps: { include: ['pdfjs-dist'] },
        test: {
          name: 'browser',
          include: ['{src,tests}/**/*.browser.test.{ts,tsx}'],
          // Alle Dateien teilen sich die echte Zwischenablage; gleichzeitig stören sie sich
          fileParallelism: false,
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            viewport: { width: 1200, height: 800 },
            instances: [{ browser: 'firefox' }],
          },
        },
      },
    ],
  },
})
