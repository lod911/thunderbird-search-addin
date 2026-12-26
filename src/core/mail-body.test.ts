import { describe, expect, it } from 'vitest'
import { pickBody } from './mail-body'

const html = { contentType: 'text/html; charset=utf-8', body: '<p>Hallo <b>Ben</b></p>' }
const plain = { contentType: 'text/plain', body: 'Hallo Ben' }

describe('pickBody: der Teil der Mail, der formatiert gezeigt wird', () => {
  it('nimmt den HTML-Teil, auch wenn daneben reiner Text steht', () => {
    const root = { parts: [{ contentType: 'multipart/alternative', parts: [plain, html] }] }
    expect(pickBody(root)).toEqual({ html: '<p>Hallo <b>Ben</b></p>', inline: [] })
  })

  it('findet ihn tief verschachtelt und nennt die Bilder, die im Text stehen', () => {
    const logo = {
      contentType: 'image/png',
      name: 'logo.png',
      partName: '1.2',
      headers: { 'content-id': ['<logo@firma>'] },
    }
    const root = {
      parts: [
        {
          contentType: 'multipart/mixed',
          parts: [
            {
              contentType: 'multipart/related',
              parts: [{ contentType: 'multipart/alternative', parts: [plain, html] }, logo],
            },
            { contentType: 'application/pdf', name: 'Offerte.pdf', partName: '2' },
          ],
        },
      ],
    }
    expect(pickBody(root)).toEqual({
      html: '<p>Hallo <b>Ben</b></p>',
      inline: [{ cid: 'logo@firma', partName: '1.2', type: 'image/png' }],
    })
  })

  it('hält eine angehängte HTML-Datei nicht für den Text der Mail', () => {
    const attached = { ...html, name: 'seite.html', partName: '2' }
    expect(
      pickBody({ parts: [{ contentType: 'multipart/mixed', parts: [plain, attached] }] }),
    ).toEqual({ html: null, inline: [] })
  })

  it('zeigt bei reinen Text-Mails kein HTML', () => {
    expect(pickBody({ parts: [plain] })).toEqual({ html: null, inline: [] })
  })

  it('öffnet verschlüsselte Mails nicht', () => {
    const root = { parts: [{ contentType: 'multipart/encrypted', parts: [html] }] }
    expect(pickBody(root)).toEqual({ html: null, inline: [] })
  })
})
