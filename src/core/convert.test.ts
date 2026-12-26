import { describe, expect, it } from 'vitest'
import {
  type Firms,
  firmsOf,
  fullTitle,
  htmlToText,
  MAX_MAIL_TEXT,
  parseAddress,
  readParts,
  threadOf,
} from './convert'

describe('parseAddress', () => {
  it('trennt Name und Adresse; die Adresse wird klein', () => {
    expect(parseAddress('Anna Keller <Anna@Firma.ch>')).toEqual({
      name: 'Anna Keller',
      adr: 'anna@firma.ch',
    })
    expect(parseAddress('"Keller, Anna" <a@b.ch>').name).toBe('Keller, Anna')
  })

  it('nimmt eine blosse Adresse auch als Namen', () => {
    expect(parseAddress('info@laden.ch')).toEqual({ name: 'info@laden.ch', adr: 'info@laden.ch' })
    expect(parseAddress('Nur ein Name')).toEqual({ name: 'Nur ein Name', adr: '' })
  })
})

describe('firmsOf', () => {
  const firms: Firms = {
    byAddress: new Map([['mira@reisewerk.example', 'Reisewerk AG']]),
    own: new Set(['ich@eigen.example']),
  }

  it('nimmt die Firma aus dem Adressbuch, sonst die Domain', () => {
    expect(firmsOf(['mira@reisewerk.example', 'jonas@turnverein.example'], firms)).toEqual([
      'Reisewerk AG',
      'turnverein.example',
    ])
  })

  it('lässt eigene Adressen und Freemail-Anbieter weg: Sie sagen nichts über eine Firma', () => {
    expect(
      firmsOf(['ich@eigen.example', 'x@gmail.com', 'y@gmx.ch', 'z@bluewin.ch'], firms),
    ).toEqual([])
  })
})

describe('threadOf und fullTitle', () => {
  it('führt Frage und Antworten unter demselben Schlüssel', () => {
    expect(threadOf('Offerte Albanien-Reise')).toBe(threadOf('AW: Re: Offerte Albanien-Reise'))
    expect(threadOf('Re: WG: Offerte')).toBe(threadOf('offerte'))
    expect(threadOf('AW:')).toBeUndefined()
  })

  it('zeigt den Betreff mit «AW:», wenn die Mail ihn so trägt', () => {
    expect(fullTitle('Offerte', 'AW: Offerte')).toBe('AW: Offerte')
    expect(fullTitle('Offerte', 'Re: AW: Offerte')).toBe('Re: AW: Offerte')
    expect(fullTitle('Offerte', 'Re[2]: Offerte')).toBe('Re[2]: Offerte')
  })

  it('bleibt beim Betreff von Thunderbird, wenn davor etwas anderes steht', () => {
    expect(fullTitle('Offerte', 'Neue Offerte')).toBe('Offerte')
    expect(fullTitle('Offerte', undefined)).toBe('Offerte')
    expect(fullTitle('Offerte', 'Ganz anders')).toBe('Offerte')
  })
})

describe('htmlToText', () => {
  it('lässt Formatierung, Stil und Skripte weg und löst Zeichen auf', () => {
    const text = htmlToText(
      '<html><head><style>p{color:red}</style><script>alert(1)</script></head>' +
        '<body><p>Diese Woche: <b>Quittenmus</b> &amp; Eier f&uuml;r 5&nbsp;Franken</p><p>Gruss</p></body></html>',
    )
    expect(text).toContain('Diese Woche: Quittenmus & Eier für 5 Franken')
    expect(text).toContain('Gruss')
    expect(text).not.toMatch(/color|alert|<|>/)
  })
})

describe('readParts', () => {
  const attachment = (name: string, partName: string, extra: object = {}) => ({
    contentType: 'application/pdf',
    name,
    partName,
    size: 1200,
    headers: { 'content-disposition': [`attachment; filename="${name}"`] },
    ...extra,
  })

  it('zieht reinen Text dem HTML vor und führt die Anhänge', () => {
    const body = readParts({
      contentType: 'message/rfc822',
      headers: { subject: ['AW: Offerte'] },
      parts: [
        {
          contentType: 'multipart/mixed',
          parts: [
            {
              contentType: 'multipart/alternative',
              parts: [
                { contentType: 'text/plain', body: 'Hallo  Ben\r\nalles klar' },
                { contentType: 'text/html', body: '<p>Hallo <i>Ben</i></p>' },
              ],
            },
            attachment('Offerte.pdf', '1.2'),
          ],
        },
      ],
    })
    expect(body.text).toContain('Hallo Ben')
    expect(body.text).not.toContain('<i>')
    expect(body.files).toEqual([
      { n: 'Offerte.pdf', size: 1200, part: '1.2', type: 'application/pdf' },
    ])
    expect(body.subject).toBe('AW: Offerte')
    expect(body.isEncrypted).toBe(false)
  })

  it('nimmt den Text aus dem HTML, wenn es keinen reinen Text gibt', () => {
    const body = readParts({ contentType: 'text/html', body: '<p>Nur <b>HTML</b></p>' })
    expect(body.text).toBe('Nur HTML')
  })

  it('zählt Bilder im Text (Logo der Signatur) nicht als Anhang', () => {
    const body = readParts({
      contentType: 'multipart/related',
      parts: [
        { contentType: 'text/html', body: '<p>Text</p>' },
        {
          contentType: 'image/png',
          name: 'logo.png',
          partName: '1.2',
          size: 500,
          headers: {
            'content-id': ['<logo>'],
            'content-disposition': ['inline; filename="logo.png"'],
          },
        },
      ],
    })
    expect(body.files).toEqual([])
  })

  it('lässt verschlüsselte Mails zu: kein Text, keine Anhänge', () => {
    const body = readParts({
      contentType: 'multipart/encrypted',
      parts: [
        { contentType: 'application/octet-stream', body: 'geheim', name: 'x.asc', partName: '1.2' },
      ],
    })
    expect(body.isEncrypted).toBe(true)
    expect(body.text).toBe('')
    expect(body.files).toEqual([])
  })

  it('erkennt signierte Mails und liest ihren Text', () => {
    const body = readParts({
      contentType: 'multipart/signed',
      parts: [{ contentType: 'text/plain', body: 'Unterschrieben' }],
    })
    expect(body.isSigned).toBe(true)
    expect(body.text).toBe('Unterschrieben')
  })

  it('kürzt sehr lange Mails', () => {
    const body = readParts({ contentType: 'text/plain', body: 'wort '.repeat(40_000) })
    expect(body.text.length).toBeLessThanOrEqual(MAX_MAIL_TEXT)
  })
})
