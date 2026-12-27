import { describe, expect, it } from 'vitest'
import { nextQuery } from './find-again'

const SCOPE = 'konto:Firma ordner:Ablage '

describe('Strg+F und Strg+Umschalt+F bei offenem Such-Tab (R1, R2)', () => {
  it('Strg+Umschalt+F bringt keinen Suchraum mit und lässt die Eingabe in jeder Einstellung stehen', () => {
    for (const mode of ['replace', 'keep', 'none'] as const) {
      expect(nextQuery('von:mira offerte', '', mode)).toBe('von:mira offerte')
    }
  })

  it('«Ersetzen» beginnt eine neue Suche im Ordner', () => {
    expect(nextQuery('von:mira offerte', SCOPE, 'replace')).toBe(SCOPE)
  })

  it('«Text behalten» tauscht den Suchraum und lässt Wörter und andere Kriterien stehen', () => {
    expect(nextQuery('konto:Privat ordner:Posteingang von:mira offerte', SCOPE, 'keep')).toBe(
      'konto:Firma ordner:Ablage von:mira offerte',
    )
  })

  it('«Text behalten» löst auch «art:», wenn der neue Ort ein Ordner ist', () => {
    expect(nextQuery('art:termin offerte', SCOPE, 'keep')).toBe('konto:Firma ordner:Ablage offerte')
  })

  it('«Text behalten» lässt bei leerer Eingabe nur den Suchraum stehen', () => {
    expect(nextQuery('', SCOPE, 'keep')).toBe(SCOPE)
  })

  it('«Nichts verändern» lässt die Eingabe stehen', () => {
    expect(nextQuery('offerte', SCOPE, 'none')).toBe('offerte')
  })
})
