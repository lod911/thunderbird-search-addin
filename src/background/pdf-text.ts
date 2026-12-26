// Text aus einem PDF, mit pdf.js. Dieses Stück wird erst geladen, wenn das erste PDF ansteht.
import { GlobalWorkerOptions, getDocument, VerbosityLevel } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

/** Zeichentabellen für asiatische Schriften (vite.config.ts legt sie ins Paket) */
const CMAPS = new URL('/pdfjs/cmaps/', location.href).href

/** Skripte im PDF werden nicht ausgeführt, und nichts wird aus dem Netz geholt. */
export async function pdfText(bytes: Uint8Array, maxChars: number): Promise<string> {
  const task = getDocument({
    data: bytes,
    cMapUrl: CMAPS,
    cMapPacked: true,
    useWasm: false,
    useSystemFonts: true,
    disableFontFace: true,
    stopAtErrors: false,
    verbosity: VerbosityLevel.ERRORS,
  })
  try {
    const pdf = await task.promise
    let text = ''
    for (let number = 1; number <= pdf.numPages && text.length < maxChars; number += 1) {
      const page = await pdf.getPage(number)
      const content = await page.getTextContent()
      for (const item of content.items) {
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : ' ')
      }
      text += '\n'
      page.cleanup()
    }
    return text
  } finally {
    await task.destroy()
  }
}
