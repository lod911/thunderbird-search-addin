import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { makeDocx, makeXlsx } from '../../../tests/support/office'
import { extractText, isReadable, MAX_FILE_BYTES } from './extract'
import { openZip } from './zip'

const noPdf = async () => ''
const xml = (text: string) => strToU8(`<?xml version="1.0" encoding="UTF-8"?>${text}`)

describe('isReadable', () => {
  it('kennt PDF, Office, OpenDocument und Textdateien', () => {
    for (const type of ['pdf', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'txt', 'csv', 'ics']) {
      expect(isReadable(type, 1000), type).toBe(true)
    }
  })

  it('lässt Bilder, alte Office-Formate und zu grosse Dateien ungelesen', () => {
    for (const type of ['png', 'jpg', 'doc', 'xls', 'zip', '']) {
      expect(isReadable(type, 1000), type).toBe(false)
    }
    expect(isReadable('pdf', MAX_FILE_BYTES + 1)).toBe(false)
  })
})

describe('extractText', () => {
  it('liest Word: Absätze werden Zeilen, Sonderzeichen aufgelöst', async () => {
    const text = await extractText(
      makeDocx(['Traktandum 1', 'Müller & Söhne <neu>']),
      'docx',
      noPdf,
    )
    expect(text).toBe('Traktandum 1\nMüller & Söhne <neu>')
  })

  it('liest Word komprimiert, wie Word selbst speichert, samt Kopf- und Fusszeile', async () => {
    const bytes = zipSync(
      {
        'word/document.xml': xml(
          '<w:document><w:body><w:p><w:r><w:t>Haupttext</w:t></w:r></w:p></w:body></w:document>',
        ),
        'word/header1.xml': xml('<w:hdr><w:p><w:r><w:t>Briefkopf</w:t></w:r></w:p></w:hdr>'),
        'word/footer1.xml': xml(
          '<w:ftr><w:p><w:r><w:t>Seite</w:t><w:tab/><w:t>1</w:t></w:r></w:p></w:ftr>',
        ),
      },
      { level: 9 },
    )
    const text = await extractText(bytes, 'docx', noPdf)
    expect(text).toContain('Haupttext')
    expect(text).toContain('Briefkopf')
    expect(text).toContain('Seite 1')
  })

  it('liest Excel: Texte aus der gemeinsamen Liste, Zahlen aus der Zelle', async () => {
    const text = await extractText(
      makeXlsx([
        ['Posten', 'Betrag'],
        ['Trikotsatz', 1850],
      ]),
      'xlsx',
      noPdf,
    )
    expect(text).toBe('Posten Betrag\nTrikotsatz 1850')
  })

  it('liest PowerPoint Folie um Folie in der richtigen Reihenfolge', async () => {
    const slide = (text: string) => xml(`<p:sld><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sld>`)
    const bytes = zipSync({
      'ppt/slides/slide10.xml': slide('Zehnte'),
      'ppt/slides/slide2.xml': slide('Zweite'),
      'ppt/slides/slide1.xml': slide('Erste'),
    })
    expect(await extractText(bytes, 'pptx', noPdf)).toBe('Erste\n\nZweite\n\nZehnte')
  })

  it('liest OpenDocument', async () => {
    const bytes = zipSync({
      'content.xml': xml(
        '<office:document-content><text:h>Titel</text:h><text:p>Erster<text:tab/>Absatz</text:p></office:document-content>',
      ),
    })
    expect(await extractText(bytes, 'odt', noPdf)).toBe('Titel\nErster Absatz')
  })

  it('liest Textdateien in UTF-8 und in Windows-Schreibweise', async () => {
    expect(await extractText(strToU8('Zählerstand 48213'), 'txt', noPdf)).toBe('Zählerstand 48213')
    const latin1 = Uint8Array.from('Grüsse aus Zürich', (char) => char.charCodeAt(0))
    expect(await extractText(latin1, 'txt', noPdf)).toBe('Grüsse aus Zürich')
  })

  it('reicht ein PDF an den Leser für PDF weiter', async () => {
    const text = await extractText(new Uint8Array([1, 2, 3]), 'pdf', async (bytes, max) => {
      expect(bytes.length).toBe(3)
      expect(max).toBeGreaterThan(1000)
      return 'Seite  eins\r\nSeite zwei'
    })
    expect(text).toBe('Seite eins\nSeite zwei')
  })

  it('gibt bei kaputten oder unbekannten Dateien nichts zurück, statt zu scheitern', async () => {
    expect(await extractText(strToU8('kein zip'), 'docx', noPdf)).toBe('')
    expect(await extractText(strToU8('irgendwas'), 'png', noPdf)).toBe('')
  })
})

describe('openZip', () => {
  it('listet die Dateien und liest gespeicherte wie komprimierte', async () => {
    const zip = openZip(
      zipSync({
        'a.txt': [strToU8('unkomprimiert'), { level: 0 }],
        'b/c.txt': strToU8('x'.repeat(500)),
      }),
    )
    expect(zip?.names.toSorted()).toEqual(['a.txt', 'b/c.txt'])
    expect(new TextDecoder().decode((await zip?.read('a.txt')) ?? new Uint8Array())).toBe(
      'unkomprimiert',
    )
    expect((await zip?.read('b/c.txt'))?.length).toBe(500)
    expect(await zip?.read('fehlt.txt')).toBeNull()
  })

  it('erkennt, was kein ZIP ist', () => {
    expect(openZip(strToU8('PK-aber-kein-zip'))).toBeNull()
  })
})
