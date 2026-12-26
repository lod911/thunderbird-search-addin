import { describe, expect, it } from 'vitest'
import { ALL_CLOSED, arrange, facets, reasons, SearchIndex, snippet, toggleGroup } from './engine'
import { fold, loose, pieces, RANK, rank } from './fuzzy'
import {
  append,
  criterionOf,
  dateTest,
  exclude,
  negate,
  parse,
  partsOf,
  switchOff,
  toggle,
  without,
  withoutKey,
} from './query'
import { applySuggestion, suggest } from './suggest'
import type { Doc } from './types'

const NOW = new Date(2026, 11, 26, 10, 0).getTime()
const on = (year: number, month: number, day: number) => new Date(year, month - 1, day, 9).getTime()

const doc = (partial: Partial<Doc> & Pick<Doc, 'key' | 'art' | 'titel'>): Doc => ({
  wer: '',
  vonAdr: '',
  an: [],
  datum: 0,
  tags: [],
  firma: [],
  anh: false,
  size: 0,
  ref: {},
  ...partial,
})

const mail = (key: string, titel: string, more: Partial<Doc> = {}): Doc =>
  doc({
    key,
    art: 'mail',
    titel,
    wer: 'Anna Keller',
    vonAdr: 'anna.keller@alpenblick.example',
    an: ['Ben Muster <ben.muster@example.com>'],
    datum: on(2025, 3, 14),
    konto: 'Büro',
    ordner: 'Posteingang',
    firma: ['alpenblick.example'],
    textDa: true,
    ...more,
  })

function sample(): SearchIndex {
  const index = new SearchIndex()
  index.put(
    mail('m1', 'Offerte Solaranlage'),
    'Anbei unsere Offerte. Der Preis gilt bis Ende März.',
  )
  index.put(
    mail('m2', 'Re: Reise Albanien', {
      wer: 'Jonas Wyss',
      vonAdr: 'jonas.wyss@reisewerk.example',
      firma: ['Reisewerk'],
      ordner: 'Reisen',
      datum: on(2026, 12, 20),
      faden: 'k1',
      anh: true,
      dateien: [
        { n: 'Reiseprogramm_Albanien.pdf', size: 20_000, part: '1.2', type: 'application/pdf' },
      ],
    }),
    'Der Flug nach Tirana ist gebucht.',
  )
  index.put(
    mail('m3', 'Reise Albanien', {
      wer: 'Ben Muster',
      vonAdr: 'ben.muster@example.com',
      an: ['Jonas Wyss <jonas.wyss@reisewerk.example>'],
      firma: ['Reisewerk'],
      ordner: 'Gesendet',
      datum: on(2026, 12, 19),
      faden: 'k1',
    }),
    'Wann fliegen wir?',
  )
  index.put(
    mail('m4', 'Gewinn!!!', { ordner: 'Spam', junk: true, datum: on(2026, 1, 2) }),
    'Offerte gratis',
  )
  index.put(
    mail('m5', 'Vertrag Küche', { textDa: false, konto: 'Altes Konto', datum: on(2024, 5, 1) }),
  )
  index.put(
    doc({
      key: 'a1',
      art: 'anhang',
      titel: 'Reiseprogramm_Albanien.pdf',
      wer: 'Jonas Wyss',
      vonAdr: 'jonas.wyss@reisewerk.example',
      datum: on(2026, 12, 20),
      konto: 'Büro',
      ordner: 'Reisen',
      firma: ['Reisewerk'],
      textDa: true,
      lesbar: true,
      mail: 'm2',
    }),
    'Ankunft in Tirana, zwei Nächte, danach Weiterfahrt nach Berat.',
  )
  index.put(
    doc({
      key: 't1',
      art: 'termin',
      titel: 'Abflug nach Tirana',
      wer: 'Ben Muster',
      vonAdr: 'ben.muster@example.com',
      an: ['Jonas Wyss <jonas.wyss@reisewerk.example>'],
      datum: on(2027, 3, 5),
      ende: on(2027, 3, 5) + 3_600_000,
      kalender: 'Privat',
      ort: 'Flughafen Zürich, Terminal 1',
      text: 'Reisepass mitnehmen',
    }),
  )
  index.put(
    doc({
      key: 'g1',
      art: 'aufgabe',
      titel: 'Reiseversicherung Albanien abschliessen',
      datum: on(2027, 2, 1),
      kalender: 'Privat',
      status: 'offen',
    }),
  )
  index.put(
    doc({
      key: 'c1',
      art: 'kontakt',
      titel: 'Stefan Müller',
      wer: 'Alpenblick AG',
      an: ['stefan.mueller@alpenblick.example'],
      ort: 'Bern',
      firma: ['Alpenblick AG'],
      ordner: 'Persönliches Adressbuch',
    }),
  )
  return index
}

const keys = (index: SearchIndex, query: string, fz = false) =>
  index
    .search(query, { fz, now: NOW })
    .hits.map((entry) => entry.doc.key)
    .sort()

describe('Falten und Rang', () => {
  it('faltet gleich lang, ohne Akzente und klein', () => {
    expect(fold('Übersicht Café')).toBe('ubersicht cafe')
    expect(fold('Straße İ').length).toBe('Straße İ'.length)
  })

  it('ordnet gleich, Anfang, Wortanfang, enthalten und der Reihe nach', () => {
    expect(rank('muller', 'muller')).toBe(RANK.equal)
    expect(rank('muller ag', 'mul')).toBe(RANK.startsWith)
    expect(rank('stefan muller', 'mul')).toBe(RANK.wordStartsWith)
    expect(rank('stefan muller', 'ull')).toBe(RANK.contains)
    expect(rank('stefan muller', 'mlr')).toBe(RANK.loose)
    expect(rank('stefan muller', 'xyz')).toBe(RANK.none)
  })

  it('findet lose Treffer nur eng beieinander und nie über ein Feld hinaus', () => {
    expect(loose('muller', 'mlr')).toEqual([0, 2, 5])
    expect(loose('m und sehr viel text dazwischen l r', 'mlr')).toBeNull()
    expect(loose('ml\nr', 'mlr')).toBeNull()
    expect(loose('ab', 'ab')).toBeNull()
  })

  it('markiert die Fundstellen im Original', () => {
    expect(pieces('Stefan Müller', [{ v: 'mull', genau: false }])).toEqual([
      { text: 'Stefan ', hit: false },
      { text: 'Müll', hit: true },
      { text: 'er', hit: false },
    ])
  })
})

describe('Eingabe zerlegen', () => {
  it('trennt freien Text und Kriterien, mit und ohne Leerzeichen nach dem Doppelpunkt', () => {
    expect(parse('offerte von:keller an: cy@com.com anhang: ja')).toMatchObject([
      { kind: 'wort', value: 'offerte' },
      { kind: 'krit', key: 'von', value: 'keller' },
      { kind: 'krit', key: 'an', value: 'cy@com.com' },
      { kind: 'krit', key: 'anhang', value: 'ja' },
    ])
  })

  it('versteht englische Namen und Anführungszeichen', () => {
    expect(criterionOf('FROM')).toBe('von')
    expect(parse('subject:"Reise Albanien" "genau so"')).toMatchObject([
      { kind: 'krit', key: 'betreff', value: 'Reise Albanien', genau: true },
      { kind: 'wort', value: 'genau so', genau: true },
    ])
  })

  it('lässt Uhrzeiten und unbekannte Wörter mit Doppelpunkt als Text stehen', () => {
    expect(parse('10:30 foo:bar')).toMatchObject([
      { kind: 'wort', value: '10:30' },
      { kind: 'wort', value: 'foo:bar' },
    ])
  })

  it('erkennt ein Kriterium ohne Wert als offen', () => {
    expect(parse('offerte von: ')).toMatchObject([{ kind: 'wort' }, { kind: 'offen', key: 'von' }])
    expect(parse('von: an:x')).toMatchObject([
      { kind: 'offen', key: 'von' },
      { kind: 'krit', key: 'an' },
    ])
  })

  it('setzt und löst Kriterien als Text', () => {
    const query = append('offerte', 'anhang:ja')
    expect(query).toBe('offerte anhang:ja ')
    expect(toggle(query, 'anhang', 'ja')).toBe('offerte ')
    expect(toggle('offerte', 'konto', 'Lokale Ordner')).toBe('offerte konto:"Lokale Ordner" ')
    expect(toggle('art:mails x', 'art', 'mail')).toBe('x')
    const [first] = parse('von:a x')
    expect(first && without('von:a x', first)).toBe('x')
    expect(withoutKey('ordner:a x ordner:b konto:c', 'ordner')).toBe('x konto:c')
  })
})

describe('Kriterien ausschalten, ohne sie zu löschen', () => {
  it('ein «#» vor dem Kriterium schaltet es aus; es bleibt in der Eingabe stehen', () => {
    expect(parse('#von:mira albanien')).toMatchObject([
      { kind: 'aus', key: 'von', value: 'mira', start: 0, end: 9 },
      { kind: 'wort', value: 'albanien' },
    ])
    expect(parse('#datum:letzte woche x')).toMatchObject([
      { kind: 'aus', key: 'datum', value: 'letzte woche' },
      { kind: 'wort', value: 'x' },
    ])
  })

  it('ein «#» vor etwas anderem bleibt Text', () => {
    expect(parse('#123 #foo:bar # von:a')).toMatchObject([
      { kind: 'wort', value: '#123' },
      { kind: 'wort', value: '#foo:bar' },
      { kind: 'wort', value: '#' },
      { kind: 'krit', key: 'von' },
    ])
  })

  it('switchOff schaltet aus und wieder ein', () => {
    const query = 'albanien von:mira anhang:ja'
    const token = parse(query)[1]
    const off = token ? switchOff(query, token) : ''
    expect(off).toBe('albanien #von:mira anhang:ja')
    const again = parse(off)[1]
    expect(again && switchOff(off, again)).toBe(query)
  })

  it('ein ausgeschaltetes Kriterium schränkt die Suche nicht ein', () => {
    const index = sample()
    const count = (query: string) => index.search(query, { fz: false, now: NOW }).hits.length
    expect(count('art:termin')).toBeLessThan(count(''))
    expect(count('#art:termin')).toBe(count(''))
    expect(count('#art:termin albanien')).toBe(count('albanien'))
  })

  it('der Schalter links schaltet ein ausgeschaltetes Kriterium wieder ein, statt es doppelt zu setzen', () => {
    expect(toggle('#art:mail x', 'art', 'mail')).toBe('art:mail x')
    expect(toggle('#art:mail x', 'art', 'termin')).toBe('#art:mail x art:termin ')
  })

  it('«Überall suchen» nimmt auch ausgeschaltete Kriterien des Suchraums weg', () => {
    expect(withoutKey('#ordner:a x ordner:b', 'ordner')).toBe('x ')
  })
})

describe('«nicht» und «not» schliessen aus', () => {
  it('das Wort vor einem Kriterium oder Suchwort kehrt es um', () => {
    expect(parse('nicht von:mira albanien')).toMatchObject([
      { kind: 'krit', key: 'von', value: 'mira', nicht: true, start: 0, end: 14 },
      { kind: 'wort', value: 'albanien', nicht: false },
    ])
    expect(parse('offerte NOT rechnung Nicht "foo bar"')).toMatchObject([
      { kind: 'wort', value: 'offerte', nicht: false },
      { kind: 'wort', value: 'rechnung', nicht: true, start: 8, end: 20 },
      { kind: 'wort', value: 'foo bar', genau: true, nicht: true },
    ])
    expect(parse('nicht datum:letzte woche x')).toMatchObject([
      { kind: 'krit', key: 'datum', value: 'letzte woche', nicht: true },
      { kind: 'wort', value: 'x' },
    ])
  })

  it('in Anführungszeichen ist «nicht» ein Suchwort; am Ende der Eingabe wartet es auf sein Stück', () => {
    expect(parse('"nicht" x')).toMatchObject([
      { kind: 'wort', value: 'nicht', genau: true, nicht: false },
      { kind: 'wort', value: 'x' },
    ])
    expect(parse('x nicht')).toMatchObject([{ kind: 'wort', value: 'x' }])
    expect(parse('x nicht')).toHaveLength(1)
    expect(parse('not ')).toEqual([])
    expect(parse('nichts notiz')).toMatchObject([{ value: 'nichts' }, { value: 'notiz' }])
  })

  it('negate kehrt ein Stück um und wieder zurück, auch ein ausgeschaltetes', () => {
    const query = 'albanien von:mira'
    const token = parse(query)[1]
    const not = token ? negate(query, token) : ''
    expect(not).toBe('albanien nicht von:mira')
    const again = parse(not)[1]
    expect(again && negate(not, again)).toBe(query)

    expect(parse('#nicht von:mira x')).toMatchObject([
      { kind: 'aus', key: 'von', value: 'mira', nicht: true, start: 0, end: 15 },
      { kind: 'wort', value: 'x' },
    ])
    const [off] = parse('#von:mira')
    expect(off && negate('#von:mira', off)).toBe('#nicht von:mira')
    const [notOff] = parse('#nicht von:mira')
    expect(notOff && negate('#nicht von:mira', notOff)).toBe('#von:mira')
    const [on] = parse('not von:mira')
    expect(on && switchOff('not von:mira', on)).toBe('#not von:mira')
  })

  it('exclude schreibt ein Kriterium als ausschliessend', () => {
    expect(exclude('von:mira')).toBe('nicht von:mira')
  })

  it('ein ausschliessendes Kriterium nimmt seine Treffer weg', () => {
    const index = sample()
    expect(keys(index, 'art:mail')).toContain('m2')
    expect(keys(index, 'art:mail nicht von:wyss')).not.toContain('m2')
    expect(keys(index, 'art:mail nicht von:wyss').length).toBe(keys(index, 'art:mail').length - 1)
    expect(keys(index, 'not art:mail,anhang')).toEqual(
      keys(index, '').filter((key) => !key.startsWith('m') && !key.startsWith('a')),
    )
  })

  it('wer das Feld nicht kennt, bleibt bei einem ausschliessenden Kriterium stehen', () => {
    const index = sample()
    const hits = index.search('nicht von:wyss', { fz: false, now: NOW })
    expect(hits.hits.map((entry) => entry.doc.key)).toContain('c1')
    expect(hits.hits.map((entry) => entry.doc.key)).toContain('g1')
    expect(hits.dropped.size).toBe(0)
  })

  it('ein ausschliessendes Suchwort nimmt weg, was es in Feldern oder Text enthält', () => {
    const index = sample()
    const all = keys(index, 'reise')
    const without = keys(index, 'reise nicht albanien')
    expect(all.length).toBeGreaterThan(without.length)
    expect(without.length).toBeGreaterThan(0)
    const hits = index.search('reise nicht albanien', { fz: false, now: NOW })
    for (const entry of hits.hits) expect(entry.fKurz).not.toContain('albanien')
    // Markiert wird nur, was gesucht ist
    expect(hits.words.map((word) => word.v)).toEqual(['reise'])
  })

  it('meldet auch bei einem ausschliessenden Kriterium, was nicht zu verstehen ist', () => {
    const index = sample()
    const hits = index.search('nicht art:quatsch', { fz: false, now: NOW })
    expect(hits.invalid).toEqual([{ key: 'art', roh: 'quatsch' }])
    expect(hits.hits.length).toBe(keys(index, '').length)
  })

  it('sucht nach dem Umkehren neu statt unter den alten Kandidaten', () => {
    const index = sample()
    const first = index.search('reise nicht albanien', { fz: false, now: NOW })
    const second = index.search('reise nicht alban', { fz: false, now: NOW }, first)
    expect(second.hits.map((entry) => entry.doc.key).sort()).toEqual(
      keys(index, 'reise nicht alban'),
    )
  })
})

describe('Alle Stücke der Eingabe gelten zusammen', () => {
  it('zwei Kriterien desselben Felds müssen beide zutreffen; Aufgezähltes in einem Stück gilt wahlweise', () => {
    const index = sample()
    expect(keys(index, 'art:mail ordner:reisen ordner:gesendet')).toEqual([])
    expect(keys(index, 'art:mail ordner:reisen,gesendet')).toEqual(['m2', 'm3'])
  })

  it('zählt in einer Aufzählung auch Werte mit Leerzeichen, in Anführungszeichen', () => {
    const [token] = parse('konto:"Lokale Ordner",Firma x')
    expect(token).toMatchObject({ kind: 'krit', key: 'konto', start: 0, end: 27 })
    expect(token && token.kind === 'krit' ? partsOf(token) : []).toEqual([
      { value: 'Lokale Ordner', genau: true },
      { value: 'Firma', genau: false },
    ])
    const [single] = parse('konto:"Lokale Ordner" x')
    expect(single).toMatchObject({ value: 'Lokale Ordner', genau: true, end: 21 })
  })

  it('der Schalter links nimmt einen weiteren Wert in dasselbe Stück auf', () => {
    expect(toggle('art:mail x', 'art', 'termin')).toBe('art:mail,termin x')
    expect(toggle('konto:Firma', 'konto', 'Lokale Ordner')).toBe('konto:Firma,"Lokale Ordner"')
    expect(toggle('konto:"Lokale Ordner" x', 'konto', 'Firma')).toBe(
      'konto:"Lokale Ordner",Firma x',
    )
    expect(toggle('konto:"Lokale Ordner",Firma x', 'konto', 'Lokale Ordner')).toBe('konto:Firma x')
    expect(toggle('konto:"Lokale Ordner",Firma x', 'konto', 'Firma')).toBe(
      'konto:"Lokale Ordner" x',
    )
    // Ein Datum lässt sich nicht aufzählen
    expect(toggle('datum:2025', 'datum', '2026')).toBe('datum:2025 datum:2026 ')
  })

  it('der Schalter links macht aus einem ausschliessenden Kriterium wieder ein gewöhnliches', () => {
    expect(toggle('nicht art:mail x', 'art', 'mail')).toBe('art:mail x')
    expect(toggle('nicht art:mail x', 'art', 'termin')).toBe('nicht art:mail x art:termin ')
  })
})

describe('Datum', () => {
  const hit = (value: string, ms: number) => dateTest(value, NOW)?.(ms, ms) ?? null

  it('versteht Tag, Monat, Jahr und Zeitraum', () => {
    expect(hit('31.12.2025', on(2025, 12, 31))).toBe(true)
    expect(hit('31.12.2025', on(2025, 12, 30))).toBe(false)
    expect(hit('12.2025', on(2025, 12, 3))).toBe(true)
    expect(hit('2025', on(2026, 1, 1))).toBe(false)
    expect(hit('2024..2025', on(2025, 6, 1))).toBe(true)
    expect(hit('2024..2025', on(2026, 6, 1))).toBe(false)
  })

  it('versteht den Tag in jedem Jahr und Monatsnamen', () => {
    expect(hit('31.12.', on(2021, 12, 31))).toBe(true)
    expect(hit('31.12', on(2021, 12, 30))).toBe(false)
    expect(hit('marz', on(2022, 3, 9))).toBe(true)
    expect(hit('march', on(2022, 4, 9))).toBe(false)
  })

  it('versteht heute, gestern und die Wochen', () => {
    expect(hit('heute', NOW)).toBe(true)
    expect(hit('gestern', NOW)).toBe(false)
    expect(hit('gestern', NOW - 86_400_000)).toBe(true)
    // Der 26.12.2026 ist ein Samstag
    expect(hit('diese-woche', on(2026, 12, 21))).toBe(true)
    expect(hit('letzte woche', on(2026, 12, 16))).toBe(true)
    expect(hit('letzte-woche', on(2026, 12, 21))).toBe(false)
    expect(hit('letzter-monat', on(2026, 11, 30))).toBe(true)
  })

  it('meldet Unverständliches', () => {
    expect(dateTest('irgendwann', NOW)).toBeNull()
    expect(dateTest('32.13.2025', NOW)).toBeNull()
  })

  it('versteht die Schreibweisen, wie man sie tippt', () => {
    expect(hit('1.3.25', on(2025, 3, 1))).toBe(true)
    expect(hit('2025-05-02', on(2025, 5, 2))).toBe(true)
    expect(hit('2025-05', on(2025, 5, 20))).toBe(true)
    expect(hit('marz 2025', on(2025, 3, 9))).toBe(true)
    expect(hit('marz 2025', on(2024, 3, 9))).toBe(false)
    expect(hit('3. marz 2025', on(2025, 3, 3))).toBe(true)
    expect(hit('letzte 7 tage', on(2026, 12, 20))).toBe(true)
    expect(hit('letzte 7 tage', on(2026, 12, 18))).toBe(false)
    expect(hit('letzten 2 monate', on(2026, 11, 1))).toBe(true)
    expect(hit('last week', on(2026, 12, 16))).toBe(true)
    expect(hit('nachste woche', on(2026, 12, 29))).toBe(true)
  })

  it('versteht Zeiträume mit «bis» und mit Strich', () => {
    expect(hit('1.3.2025 bis 5.3.2025', on(2025, 3, 5))).toBe(true)
    expect(hit('1.3.2025 bis 5.3.2025', on(2025, 3, 6))).toBe(false)
    expect(hit('1.3.2025-5.3.2025', on(2025, 3, 2))).toBe(true)
    expect(hit('2024-2025', on(2025, 6, 1))).toBe(true)
    expect(hit('januar 2025 bis marz 2025', on(2025, 2, 10))).toBe(true)
    expect(hit('5.3.2025 bis 1.3.2025', on(2025, 3, 2))).toBeNull()
  })

  it('liest ein Datum aus mehreren Wörtern als einen Wert', () => {
    const tokens = parse('datum:letzte woche meier vor: märz 2025 x')
    expect(tokens.map((token) => token.value)).toEqual(['letzte woche', 'meier', 'märz 2025', 'x'])
    expect(parse('datum:2025 meier').map((token) => token.value)).toEqual(['2025', 'meier'])
    expect(toggle('a', 'datum', 'letzte woche')).toBe('a datum:letzte woche ')
    expect(toggle('a datum:letzte woche b', 'datum', 'letzte woche')).toBe('a b')
  })
})

describe('Feinheiten der Kriterien', () => {
  it('zählt mit Komma Aufgezähltes wahlweise und löst einzelne Werte', () => {
    const index = sample()
    expect(keys(index, 'art:termin,aufgabe')).toEqual(['g1', 't1'])
    expect(toggle('art:termin,aufgabe x', 'art', 'termin')).toBe('art:aufgabe x')
    expect(toggle('art:termin x', 'art', 'termine')).toBe('x')
  })

  it('versteht «vor:», «nach:» und «seit:»', () => {
    const index = sample()
    expect(keys(index, 'art:mail vor:2026')).toEqual(['m1', 'm5'])
    expect(keys(index, 'art:mail nach:19.12.2026')).toEqual(['m2'])
    expect(keys(index, 'art:mail seit:19.12.2026')).toEqual(['m2', 'm3'])
  })

  it('findet Dateien nach Endung, auch über «hat:anhang» und «typ:»', () => {
    const index = sample()
    expect(keys(index, 'typ:pdf')).toEqual(['a1', 'm2'])
    expect(keys(index, 'hat:anhang art:mail')).toEqual(['m2'])
    expect(keys(index, 'typ:termin')).toEqual(['t1'])
  })

  it('meldet Werte, die nicht zu verstehen sind, und schränkt damit nicht ein', () => {
    const index = sample()
    const result = index.search('art:mail datum:xyz status:vielleicht', { fz: false, now: NOW })
    expect(result.invalid).toEqual([
      { key: 'datum', roh: 'xyz' },
      { key: 'status', roh: 'vielleicht' },
    ])
    expect(result.hits).toHaveLength(4)
  })

  it('trennt ungefähre Treffer mit einer Zeile ab', () => {
    const index = sample()
    const result = index.search('ofrte', { fz: false, now: NOW })
    const rows = arrange(result, index, null, '', new Set())
    expect(rows[0]).toEqual({ kind: 'divider', count: 1 })
    const exact = arrange(
      index.search('offerte', { fz: false, now: NOW }),
      index,
      null,
      '',
      new Set(),
    )
    expect(exact.some((row) => row.kind === 'divider')).toBe(false)
  })

  it('nennt in der Begründung, was im Feld steht', () => {
    const index = sample()
    const result = index.search('reisewerk', { fz: false, now: NOW })
    const entry = index.get('m3')
    const found = entry ? reasons(entry, result, false) : []
    expect(found.find((reason) => reason.name === 'An')?.value).toBe(
      'Jonas Wyss <jonas.wyss@reisewerk.example>',
    )
    expect(found.find((reason) => reason.name === 'Firma')?.value).toBe('Reisewerk')
  })

  it('sucht beim Weitertippen nur noch unter den Kandidaten und findet dasselbe', () => {
    const index = sample()
    const options = { fz: true, now: NOW }
    let previous = index.search('', options)
    for (const query of ['t', 'ti', 'tir', 'tira', 'tira art:mail', 'tiran art:mail']) {
      const narrowed = index.search(query, options, previous)
      const full = index.search(query, options)
      expect(narrowed.hits.map((entry) => entry.doc.key)).toEqual(
        full.hits.map((entry) => entry.doc.key),
      )
      expect([...narrowed.almost]).toEqual([...full.almost])
      previous = narrowed
    }
    expect(previous.pool.length).toBeLessThan(index.size)
  })
})

describe('Suchen', () => {
  it('zeigt ohne Eingabe alles ausser Spam und Papierkorb', () => {
    const index = sample()
    const result = index.search('', { fz: false, now: NOW })
    expect(result.hits).toHaveLength(8)
    expect(result.almost.get('spam')).toBe(1)
    expect(keys(index, 'spam:ja')).toContain('m4')
  })

  it('sucht freien Text in kurzen Feldern und im Fliesstext', () => {
    const index = sample()
    expect(keys(index, 'tirana')).toEqual(['a1', 'm2', 't1'])
    expect(keys(index, 'albanien tirana')).toEqual(['a1', 'm2'])
  })

  it('sucht in kurzen Feldern unscharf, im Fliesstext nur auf Wunsch', () => {
    const index = sample()
    expect(keys(index, 'mlr')).toEqual(['c1'])
    expect(keys(index, 'gbct')).toEqual([])
    expect(keys(index, 'gbct', true)).toEqual(['m2'])
    expect(keys(index, '"mlr"')).toEqual([])
  })

  it('durchsucht den Text einer Mail erst, wenn er im Verzeichnis steht', () => {
    const index = sample()
    expect(keys(index, 'kundigungsfrist')).toEqual([])
    index.setText('m5', 'Die Kündigungsfrist beträgt drei Monate.')
    expect(keys(index, 'kundigungsfrist')).toEqual(['m5'])
  })

  it('wendet Kriterien je Feld an, Aufgezähltes wahlweise', () => {
    const index = sample()
    expect(keys(index, 'von:wyss')).toEqual(['a1', 'm2'])
    expect(keys(index, 'an:wyss')).toEqual(['m3', 't1'])
    expect(keys(index, 'anhang:ja')).toEqual(['a1', 'm2'])
    expect(keys(index, 'art:mail ordner:reisen,gesendet')).toEqual(['m2', 'm3'])
    expect(keys(index, 'firma:reisewerk art:mail')).toEqual(['m2', 'm3'])
    expect(keys(index, 'status:offen')).toEqual(['g1'])
    expect(keys(index, 'datum:2027')).toEqual(['g1', 't1'])
    expect(keys(index, 'konversation:k1')).toEqual(['m2', 'm3'])
  })

  it('lässt Arten fallen, die ein Feld nicht kennen, und sagt welche', () => {
    const index = sample()
    const result = index.search('ort:zurich', { fz: false, now: NOW })
    expect(result.hits.map((entry) => entry.doc.key)).toEqual(['t1'])
    expect([...(result.dropped.get('ort') ?? [])]).toEqual([
      ['anhang', 1],
      ['aufgabe', 1],
    ])
  })

  it('findet «ort:» bei Mails über die Erwähnung im Text', () => {
    expect(keys(sample(), 'ort:tirana')).toEqual(['m2'])
  })

  it('nimmt in einer Konversation auch Mails ohne das Suchwort', () => {
    const index = sample()
    const result = index.search('tirana konversation:k1', { fz: false, now: NOW })
    expect(result.hits.map((entry) => entry.doc.key).sort()).toEqual(['m2', 'm3'])
    const without = result.hits.find((entry) => entry.doc.key === 'm3')
    expect(without && result.scores[without.i]).toBe(0)
  })

  it('ordnet mit Text nach Übereinstimmung, ohne Text nach Datum', () => {
    const index = sample()
    const byScore = arrange(
      index.search('reise', { fz: false, now: NOW }),
      index,
      null,
      '',
      new Set(),
    )
    // Gleich gut getroffen: Dann zählt die Nähe zu heute, nicht die ferne Zukunft
    expect(
      byScore.map((row) => (row.kind === 'entry' ? row.entry.doc.key : '')).slice(0, 3),
    ).toEqual(['a1', 'm3', 'g1'])
    const byDate = arrange(
      index.search('art:mail', { fz: false, now: NOW }),
      index,
      null,
      '',
      new Set(),
    )
    expect(byDate.map((row) => (row.kind === 'entry' ? row.entry.doc.key : ''))).toEqual([
      'm2',
      'm3',
      'm1',
      'm5',
    ])
  })

  it('sortiert nach mehreren Spalten der Reihe nach', () => {
    const index = sample()
    const keys = (sort: Parameters<typeof arrange>[2]) =>
      arrange(index.search('art:mail', { fz: false, now: NOW }), index, sort, '', new Set()).map(
        (row) => (row.kind === 'entry' ? row.entry.doc.key : ''),
      )
    expect(
      keys([
        { key: 'konto', dir: 1 },
        { key: 'datum', dir: 1 },
      ]),
    ).toEqual(['m5', 'm1', 'm3', 'm2'])
    expect(
      keys([
        { key: 'konto', dir: 1 },
        { key: 'datum', dir: -1 },
      ]),
    ).toEqual(['m5', 'm2', 'm3', 'm1'])
    // Eine leere Liste ist die eigene Reihenfolge
    expect(keys([])).toEqual(keys(null))
  })

  it('filtert die Treffer je Spalte', () => {
    const index = sample()
    const keys = (
      filter: Parameters<typeof arrange>[5],
      group: Parameters<typeof arrange>[3] = '',
    ) =>
      arrange(
        index.search('art:mail', { fz: false, now: NOW }),
        index,
        [{ key: 'datum', dir: 1 }],
        group,
        new Set(),
        filter,
      ).map((row) =>
        row.kind === 'entry' ? row.entry.doc.key : `${row.kind} ${'count' in row ? row.count : ''}`,
      )
    expect(keys({ ordner: 'reis' })).toEqual(['m2'])
    expect(keys({ wer: 'ben' })).toEqual(['m3'])
    expect(keys({ datum: '2026' })).toEqual(['m3', 'm2'])
    expect(keys({ datum: '14.03.' })).toEqual(['m1'])
    expect(keys({ konto: 'altes' })).toEqual(['m5'])
    // Gross und klein, mit und ohne Umlaut; mehrere Wörter müssen alle vorkommen
    expect(keys({ titel: 'KUCHE' })).toEqual(['m5'])
    expect(keys({ titel: 'albanien re:' })).toEqual(['m2'])
    // Mehrere Spalten gelten zusammen; ein leeres Feld filtert nicht
    expect(keys({ titel: 'reise', ordner: 'gesendet', wer: ' ' })).toEqual(['m3'])
    expect(keys({ ordner: 'gibtsnicht' })).toEqual([])
    // Auch die Gruppen zählen nur, was der Filter lässt
    expect(keys({ titel: 'reise' }, 'ordner')).toEqual(['group 1', 'm3', 'group 1', 'm2'])
  })

  it('zeigt bei null Treffern im Suchraum die Treffer von ausserhalb', () => {
    const index = sample()
    const result = index.search('ordner:posteingang tirana', { fz: false, now: NOW })
    expect(result.hits).toHaveLength(0)
    expect(result.fallback?.key).toBe('ordner')
    expect(result.fallback?.entries.map((entry) => entry.doc.key).sort()).toEqual(['a1', 'm2'])
  })

  it('zählt, was ohne ein Kriterium dazukäme', () => {
    const result = sample().search('offerte anhang:ja', { fz: false, now: NOW })
    expect(result.hits).toHaveLength(0)
    expect(result.almost.get('anhang')).toBe(1)
  })

  it('ersetzt einen Eintrag am selben Platz und entfernt ihn wieder', () => {
    const index = sample()
    index.put(mail('m1', 'Offerte Solaranlage', { tags: ['Wichtig'] }))
    expect(keys(index, 'kennzeichen:wichtig preis')).toEqual(['m1'])
    index.remove('m1')
    expect(keys(index, 'solaranlage')).toEqual([])
    expect(index.size).toBe(8)
  })
})

describe('Schalter, Gruppen, Begründung', () => {
  it('zählt die wählbaren Kriterien über die Treffer', () => {
    const index = sample()
    const groups = facets(index.search('albanien', { fz: false, now: NOW }), index)
    const art = groups.find((group) => group.key === 'art')
    expect(art?.values.map((value) => [value.v, value.n])).toEqual([
      ['mail', 2],
      ['anhang', 1],
      ['aufgabe', 1],
    ])
    const von = groups.find((group) => group.key === 'von')
    expect(von?.values[0]).toMatchObject({ v: 'jonas.wyss@reisewerk.example', label: 'Jonas Wyss' })
  })

  it('lässt die anderen Werte eines gesetzten Kriteriums wählbar', () => {
    const index = sample()
    const groups = facets(index.search('art:termin', { fz: false, now: NOW }), index)
    const art = groups.find((group) => group.key === 'art')
    expect(art?.values.find((value) => value.v === 'termin')?.on).toBe(true)
    expect(art?.values.find((value) => value.v === 'mail')?.n).toBe(4)
  })

  it('gruppiert nach Konversation, einzelne Mails bleiben einzeln', () => {
    const index = sample()
    const rows = arrange(
      index.search('art:mail', { fz: false, now: NOW }),
      index,
      null,
      'konversation',
      new Set(),
    )
    expect(rows.filter((row) => row.kind === 'group')).toEqual([
      { kind: 'group', name: 'Reise Albanien', count: 2, isOpen: true },
    ])
    expect(rows).toHaveLength(5)
  })

  it('«Alle zuklappen» schliesst jede Gruppe; eine einzelne lässt sich danach wieder öffnen', () => {
    const index = sample()
    const grouped = (closed: string[]) =>
      arrange(index.search('', { fz: false, now: NOW }), index, null, 'art', new Set(closed))
    const all = grouped([ALL_CLOSED])
    expect(all.every((row) => row.kind === 'group' && !row.isOpen)).toBe(true)
    expect(all.length).toBeGreaterThan(1)
    const one = grouped(toggleGroup([ALL_CLOSED], 'Mails'))
    expect(one.filter((row) => row.kind === 'group' && row.isOpen)).toEqual([
      { kind: 'group', name: 'Mails', count: 4, isOpen: true },
    ])
    expect(one.filter((row) => row.kind === 'entry')).toHaveLength(4)
    // Ohne «alle zu» heisst derselbe Klick: diese eine Gruppe schliessen, und wieder öffnen
    expect(toggleGroup([], 'Mails')).toEqual(['Mails'])
    expect(toggleGroup(['Mails'], 'Mails')).toEqual([])
  })

  it('nennt die Felder der Fundstelle', () => {
    const index = sample()
    const result = index.search('tirana', { fz: false, now: NOW })
    const fields = (key: string) => {
      const entry = index.get(key)
      return entry ? reasons(entry, result, false).map((reason) => reason.name) : []
    }
    expect(fields('m2')).toEqual(['Text'])
    expect(fields('t1')).toEqual(['Titel'])
    expect(fields('a1')).toEqual(['Inhalt'])
  })

  it('schneidet den Auszug um die Fundstelle', () => {
    const text = `${'Einleitung ohne Belang. '.repeat(6)}Der Flug nach Tirana ist gebucht. ${'Schluss. '.repeat(30)}`
    const parts = snippet(text, [{ v: 'tirana', genau: false }], false)
    expect(parts[0]?.text).toBe('… ')
    expect(parts.find((part) => part.hit)?.text).toBe('Tirana')
    expect(parts.at(-1)?.text).toBe(' …')
  })
})

describe('Vorschlagsmenü', () => {
  const vocab = sample().vocab()

  it('zeigt im leeren Feld die letzten Suchen und alle Kriterien', () => {
    const list = suggest('', 0, vocab, ['offerte anhang:ja'])
    expect(list[0]).toMatchObject({ group: 'Zuletzt gesucht', whole: 'offerte anhang:ja' })
    expect(list.some((each) => each.text === 'von:')).toBe(true)
  })

  it('schlägt Kriterien zum Anfang eines Wortes vor, auch englisch', () => {
    expect(suggest('vo', 2, vocab, []).map((each) => each.text)).toEqual(['von:', 'vor:'])
    expect(suggest('fro', 3, vocab, []).map((each) => each.text)).toEqual(['von:'])
  })

  it('schlägt die Werte eines Kriteriums vor und schweigt, wenn der Wert vollständig ist', () => {
    expect(suggest('konto:', 6, vocab, []).map((each) => each.text)).toEqual([
      'konto:"Altes Konto"',
      'konto:Büro',
    ])
    expect(suggest('an: wy', 6, vocab, [])[0]).toMatchObject({
      text: 'an:jonas.wyss@reisewerk.example',
      hint: 'Jonas Wyss · Reisewerk',
    })
    expect(suggest('anhang:ja', 9, vocab, [])).toEqual([])
  })

  describe('auf Verlangen (Strg+Leertaste)', () => {
    const all = (query: string, caret = query.length) => suggest(query, caret, vocab, [], true)
    const criteria = (list: ReturnType<typeof suggest>) =>
      list.filter((each) => each.group === 'Kriterien').map((each) => each.text)

    it('listet alle Kriterien, auch wenn schon etwas im Feld steht', () => {
      const typed = criteria(all('offerte '))
      expect(typed).toEqual(criteria(suggest('', 0, vocab, [])))
      expect(typed).toContain('von:')
      expect(typed).toContain('anhang:')
      expect(typed.length).toBeGreaterThan(15)
    })

    it('zeigt «Enger suchen» zu den Wörtern der Eingabe, ohne dass getippt wird', () => {
      const list = all('reisewerk offerte ')
      const narrow = list.filter((each) => each.group === 'Enger suchen')
      expect(narrow.map((each) => each.text)).toContain('firma:Reisewerk')
      // «Enger suchen» steht vor der langen Liste der Kriterien
      expect(list[0]?.group).toBe('Enger suchen')
      const firm = narrow.find((each) => each.text === 'firma:Reisewerk')
      expect(firm && applySuggestion('reisewerk offerte ', firm).query).toBe(
        'firma:Reisewerk offerte ',
      )
    })

    it('setzt ein Kriterium an der Stelle des Cursors ein, mit Abstand zum Wort davor', () => {
      const at = (query: string, caret: number) => {
        const von = all(query, caret).find((each) => each.text === 'von:')
        return von && applySuggestion(query, von)
      }
      expect(at('offerte', 7)).toEqual({ query: 'offerte von:', caret: 12 })
      expect(at('offerte ', 8)).toEqual({ query: 'offerte von:', caret: 12 })
      // Was dahinter steht, bleibt ein eigenes Stück
      expect(at('offerte anhang:ja', 8)).toEqual({ query: 'offerte von: anhang:ja', caret: 12 })
      expect(at('', 0)).toEqual({ query: 'von:', caret: 4 })
    })

    it('bietet in einem Kriterium weiterhin dessen Werte an', () => {
      expect(all('konto:').map((each) => each.text)).toEqual(['konto:"Altes Konto"', 'konto:Büro'])
    })
  })

  it('lässt «nicht» vor dem Stück stehen, wenn ein Vorschlag es ersetzt', () => {
    const [key] = suggest('nicht vo', 8, vocab, [])
    expect(key && applySuggestion('nicht vo', key).query).toBe('nicht von:')
    const [value] = suggest('x nicht konto:', 14, vocab, [])
    expect(value && applySuggestion('x nicht konto:', value).query).toBe(
      'x nicht konto:"Altes Konto" ',
    )
    const [off] = suggest('#nicht konto:bü', 15, vocab, [])
    expect(off && applySuggestion('#nicht konto:bü', off).query).toBe('#nicht konto:Büro ')
  })

  it('nennt auf Verlangen und beim Tippen auch «nicht»', () => {
    const all = suggest('offerte ', 8, vocab, [], true)
    const not = all.find((each) => each.text === 'nicht')
    expect(not).toMatchObject({ group: 'Verknüpfen', insert: 'nicht ' })
    expect(not && applySuggestion('offerte ', not).query).toBe('offerte nicht ')
    expect(suggest('', 0, vocab, []).some((each) => each.text === 'nicht')).toBe(true)
    expect(suggest('ni', 2, vocab, []).map((each) => each.text)).toContain('nicht')
    expect(suggest('no', 2, vocab, []).map((each) => each.text)).toContain('nicht')
  })

  it('setzt den Vorschlag an die Stelle des getippten Stücks', () => {
    const [first] = suggest('offerte vo', 10, vocab, [])
    expect(first && applySuggestion('offerte vo', first)).toEqual({
      query: 'offerte von:',
      caret: 12,
    })
  })
})
