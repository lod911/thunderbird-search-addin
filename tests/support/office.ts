// Kleinste Word- und Excel-Dateien für die Prüfungen. Nur für Tests.
import { strToU8, zipSync } from 'fflate'

const escapeXml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const TYPES = '<?xml version="1.0" encoding="UTF-8"?><Types/>'

/** Word-Datei mit einem Absatz je Eintrag */
export function makeDocx(paragraphs: readonly string[]): Uint8Array {
  const body = paragraphs
    .map((text) => `<w:p><w:r><w:t>${escapeXml(text)}</w:t></w:r></w:p>`)
    .join('')
  return zipSync({
    '[Content_Types].xml': strToU8(TYPES),
    'word/document.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:document><w:body>${body}</w:body></w:document>`,
    ),
  })
}

/** Excel-Datei mit einem Blatt; Texte stehen wie bei Excel in der gemeinsamen Liste */
export function makeXlsx(rows: readonly (string | number)[][]): Uint8Array {
  const shared: string[] = []
  const sheet = rows
    .map((row) => {
      const cells = row.map((value) => {
        if (typeof value === 'number') return `<c><v>${value}</v></c>`
        shared.push(value)
        return `<c t="s"><v>${shared.length - 1}</v></c>`
      })
      return `<row>${cells.join('')}</row>`
    })
    .join('')
  return zipSync({
    '[Content_Types].xml': strToU8(TYPES),
    'xl/sharedStrings.xml': strToU8(
      `<sst>${shared.map((text) => `<si><t>${escapeXml(text)}</t></si>`).join('')}</sst>`,
    ),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${sheet}</sheetData></worksheet>`),
  })
}
