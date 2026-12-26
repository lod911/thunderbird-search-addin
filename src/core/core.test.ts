import { describe, expect, it } from 'vitest'
import { arrange, facets, reasons, SearchIndex, snippet } from './engine'
import { fold, loose, pieces, RANK, rank } from './fuzzy'
import { append, criterionOf, dateTest, parse, toggle, without, withoutKey } from './query'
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

  it('wendet Kriterien je Feld an, mehrere Werte wahlweise', () => {
    const index = sample()
    expect(keys(index, 'von:wyss')).toEqual(['a1', 'm2'])
    expect(keys(index, 'an:wyss')).toEqual(['m3', 't1'])
    expect(keys(index, 'anhang:ja')).toEqual(['a1', 'm2'])
    expect(keys(index, 'art:mail ordner:reisen ordner:gesendet')).toEqual(['m2', 'm3'])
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

  it('setzt den Vorschlag an die Stelle des getippten Stücks', () => {
    const [first] = suggest('offerte vo', 10, vocab, [])
    expect(first && applySuggestion('offerte vo', first)).toEqual({
      query: 'offerte von:',
      caret: 12,
    })
  })
})
