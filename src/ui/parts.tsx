// Kleine Bausteine für Suchseite und Schnellfeld: Symbole, hervorgehobener Text, Datum, Grösse.
import type { ComponentChildren } from 'preact'
import { type Needle, type Piece, pieces } from '../core/fuzzy'
import type { Art, Doc } from '../core/types'

const PATHS = {
  mail: 'M3 5.500h14v9H3zM3 6l7 5 7-5',
  termin: 'M3.500 5h13v11.500h-13zM3.500 8.500h13M7 3v3M13 3v3',
  aufgabe: 'M4 4h12v12H4zM7 10l2.200 2.200L13.500 7.800',
  kontakt:
    'M10 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 16.500c.600-3 3-4.500 6-4.500s5.400 1.500 6 4.500',
  anhang:
    'M14.500 9.500l-4.700 4.700a2.500 2.500 0 0 1-3.500-3.500l5.400-5.400a1.700 1.700 0 0 1 2.400 2.400l-5.200 5.200a.800.800 0 0 1-1.200-1.200l4.500-4.500',
  search: 'M9 15A6 6 0 1 0 9 3a6 6 0 0 0 0 12zM13.500 13.500L17 17',
  close: 'M5 5l10 10M15 5L5 15',
  down: 'M5 8l5 5 5-5',
  right: 'M8 5l5 5-5 5',
  clock: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 6v4l2.500 2',
  gear: 'M10 12.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM10 2.500v2M10 15.500v2M2.500 10h2M15.500 10h2M4.700 4.700l1.400 1.400M13.900 13.900l1.400 1.400M4.700 15.300l1.400-1.400M13.900 6.100l1.400-1.400',
  sync: 'M4 10a6 6 0 0 1 10.500-4L16 7.500M16 4v3.500h-3.500M16 10a6 6 0 0 1-10.500 4L4 12.500M4 16v-3.500h3.500',
  star: 'M10 3l2.100 4.400 4.900.600-3.600 3.400.900 4.800L10 13.900l-4.300 2.300.900-4.800L3 8l4.900-.600z',
  lock: 'M6 9V7a4 4 0 0 1 8 0v2M5 9h10v7.500H5z',
  reply: 'M8 5L3.500 9.500 8 14M3.500 9.500H12a4.500 4.500 0 0 1 4.500 4.500v1',
  replyAll: 'M9 5L4.500 9.500 9 14M4.500 9.500H13a4 4 0 0 1 4 4v1.500M5 5L1.500 9.500 5 14',
  forward: 'M12 5l4.500 4.500L12 14M16.500 9.500H8A4.500 4.500 0 0 0 3.500 14v1',
  folder: 'M3 5.500h5l1.500 2H17v8.500H3z',
  open: 'M11 4h5v5M16 4l-7 7M14 11.500V16H4V6h4.500',
  trash: 'M4 6h12M8 6V4h4v2M6 6l.700 10h6.600L14 6',
  check: 'M4 10.500l4 4 8-9',
  plus: 'M10 4v12M4 10h12',
  save: 'M10 3v9M6.500 8.500L10 12l3.500-3.500M4 15.500h12',
  info: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 9v4.500M10 6.500v.100',
  filter: 'M3 5h14l-5.500 6.500V16l-3-1.500v-3z',
  pause: 'M7 5v10M13 5v10',
  eye: 'M2.5 10c1.8-3.3 4.300-5 7.500-5s5.700 1.700 7.500 5c-1.800 3.300-4.300 5-7.500 5s-5.700-1.700-7.500-5zM10 12.300a2.300 2.300 0 1 0 0-4.600 2.300 2.300 0 0 0 0 4.600z',
  eyeOff:
    'M2.5 10c1.8-3.3 4.300-5 7.500-5s5.700 1.700 7.500 5c-1.800 3.300-4.300 5-7.500 5s-5.700-1.700-7.500-5zM4 16L16 4',
  /** Schieberegler: dasselbe Zeichen für «Einstellungen» wie in Linus-Kalender und Linus-Mail */
  sliders:
    'M3.300 5.800h6.700M15.800 5.800h.900M3.300 14.200H5M10.800 14.200h5.900M12.900 3.700a2.100 2.100 0 1 0 0 4.200a2.100 2.100 0 1 0 0-4.200M7.900 12.100a2.100 2.100 0 1 0 0 4.200a2.100 2.100 0 1 0 0-4.200',
  cmd: 'M4.200 6.700l3.300 3.300-3.300 3.300M10 13.300h5.800',
  list: 'M7.500 5h9M7.500 10h9M7.500 15h9M3.500 5h.010M3.500 10h.010M3.500 15h.010',
  play: 'M6 4.500l9 5.500-9 5.500z',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, title, cls = '' }: { name: IconName; title?: string; cls?: string }) {
  if (!title) {
    return (
      <svg class={`i ${cls}`} viewBox="0 0 20 20" aria-hidden="true">
        <path d={PATHS[name]} />
      </svg>
    )
  }
  return (
    <svg class={`i ${cls}`} viewBox="0 0 20 20" role="img" aria-label={title}>
      <title>{title}</title>
      <path d={PATHS[name]} />
    </svg>
  )
}

const ART_TITLE: Record<Art, string> = {
  mail: 'Mail',
  termin: 'Termin',
  aufgabe: 'Aufgabe',
  kontakt: 'Kontakt',
  anhang: 'Anhang',
}

/** Das Symbol der Art, farbig; eine erledigte Aufgabe trägt den Haken, eine offene nicht */
export function ArtIcon({ doc }: { doc: Doc }) {
  if (doc.art === 'aufgabe') {
    const isDone = doc.status === 'erledigt'
    return (
      <svg class="i art art-aufgabe" viewBox="0 0 20 20" role="img">
        <title>{isDone ? 'Aufgabe, erledigt' : 'Aufgabe, offen'}</title>
        <path d={isDone ? PATHS.aufgabe : 'M4 4h12v12H4z'} />
      </svg>
    )
  }
  return <Icon name={doc.art} title={ART_TITLE[doc.art]} cls={`art art-${doc.art}`} />
}

export function Pieces({ parts }: { parts: readonly Piece[] }) {
  return (
    <>
      {parts.map((part, i) =>
        part.hit ? (
          <b class="h" key={i}>
            {part.text}
          </b>
        ) : (
          part.text
        ),
      )}
    </>
  )
}

/** Text mit hervorgehobenen Fundstellen */
export function Marked({ text, needles }: { text: string; needles: readonly Needle[] }) {
  return (
    <Pieces parts={needles.length ? pieces(text, needles as Needle[]) : [{ text, hit: false }]} />
  )
}

const two = (value: number): string => String(value).padStart(2, '0')

export const formatDate = (ms: number): string => {
  if (!ms) return ''
  const date = new Date(ms)
  return `${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()}`
}

export const formatTime = (ms: number): string => {
  const date = new Date(ms)
  return `${two(date.getHours())}:${two(date.getMinutes())}`
}

const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag']

/** «Samstag, 26.12.2026, 10:15» */
export const formatLong = (ms: number): string => {
  if (!ms) return 'ohne Datum'
  const date = new Date(ms)
  const time = date.getHours() || date.getMinutes() ? `, ${formatTime(ms)}` : ''
  return `${WEEKDAYS[date.getDay()]}, ${formatDate(ms)}${time}`
}

export const formatSize = (bytes: number): string => {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}

/** 1'234 */
export const formatCount = (count: number): string =>
  String(count).replace(/\B(?=(\d{3})+(?!\d))/g, '’')

export function Kbd({ children }: { children: ComponentChildren }) {
  return <kbd>{children}</kbd>
}
