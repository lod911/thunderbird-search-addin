// Die Schalter: oben die gesetzten Kriterien, links die wählbaren mit Zählern. Beide sind nur
// eine andere Ansicht der Eingabe im Suchfeld.
import { useState } from 'preact/hooks'
import type { FacetGroup } from '../core/engine'
import {
  CRITERIA,
  type CriterionKey,
  parse,
  SCOPE_KEYS,
  switchOff,
  toggle,
  valuesOf,
  without,
} from '../core/query'
import { ART_NAME, type Art } from '../core/types'
import type { SearchResult } from '../shared/protocol'
import { formatCount, Icon } from '../ui/parts'

interface ChipsProps {
  query: string
  result: SearchResult | null
  onQuery: (query: string) => void
}

const EXAMPLES: Partial<Record<CriterionKey, string>> = {
  datum:
    'So geht es: 31.12.2025 · März 2025 · 2025 · letzte Woche · letzte 7 Tage · 1.3.25 bis 5.3.25',
  vor: 'So geht es: 31.12.2025 · März 2025 · 2025 · letzte Woche',
  nach: 'So geht es: 31.12.2025 · März 2025 · 2025 · letzte Woche',
  seit: 'So geht es: 31.12.2025 · März 2025 · 2025 · letzte Woche',
  art: 'Möglich sind: Mail, Termin, Aufgabe, Kontakt, Anhang',
  status: 'Möglich sind: offen, erledigt',
  verschlüsselt: 'Möglich sind: ja, nein',
  signiert: 'Möglich sind: ja, nein',
  spam: 'Möglich ist: ja',
}

export function Chips({ query, result, onQuery }: ChipsProps) {
  const tokens = parse(query).filter((token) => token.kind === 'krit' || token.kind === 'aus')
  if (!tokens.length) return null
  const dropped = new Map(result?.dropped ?? [])
  const invalid = result?.query === query ? result.invalid : []
  return (
    <div class="chips">
      {tokens.map((token) => {
        if (token.kind !== 'krit' && token.kind !== 'aus') return null
        const isOff = token.kind === 'aus'
        const bad = isOff
          ? []
          : valuesOf(token).filter((value) =>
              invalid.some((each) => each.key === token.key && each.roh === value),
            )
        const gone = isOff ? [] : (dropped.get(token.key) ?? [])
        const goneCount = gone.reduce((sum, [, count]) => sum + count, 0)
        const isScope = SCOPE_KEYS.includes(token.key)
        const flip = () => onQuery(switchOff(query, token))
        return (
          // biome-ignore lint/a11y/useKeyWithClickEvents: Der Knopf im Schalter tut dasselbe mit der Tastatur
          // biome-ignore lint/a11y/noStaticElementInteractions: siehe oben
          <span
            key={`${token.start}`}
            class={`chip${bad.length ? ' bad' : ''}${isScope ? ' scope' : ''}${isOff ? ' off' : ''}`}
            title={`${
              isOff
                ? 'Ausgeschaltet: Dieses Kriterium schränkt gerade nicht ein.'
                : bad.length
                  ? `«${bad.join(', ')}» verstehe ich nicht; es schränkt nicht ein. ${EXAMPLES[token.key] ?? ''}`
                  : isScope
                    ? 'Hier wird gesucht. Entfernen oder Strg+F weitet die Suche aus.'
                    : CRITERIA[token.key].hint
            }\nUmschalt+Klick schaltet es ${isOff ? 'wieder ein' : 'aus, ohne es zu löschen'}.`}
            onClick={(event) => {
              if (!event.shiftKey) return
              event.preventDefault()
              flip()
            }}
          >
            <button
              type="button"
              class="sw flat"
              aria-pressed={!isOff}
              title={isOff ? 'Wieder einschalten' : 'Ausschalten, ohne zu löschen (Umschalt+Klick)'}
              aria-label={`${CRITERIA[token.key].label} ${token.value} ${isOff ? 'einschalten' : 'ausschalten'}`}
              onClick={(event) => {
                event.stopPropagation()
                flip()
              }}
            >
              <Icon name={isOff ? 'eyeOff' : 'eye'} />
            </button>
            <span class="what">
              <span class="dim">{CRITERIA[token.key].label}:</span> {token.value}
            </span>
            {bad.length ? <Icon name="info" /> : null}
            {goneCount && !bad.length ? (
              <span
                class="gone"
                title={`${CRITERIA[token.key].label} gibt es nicht bei: ${gone
                  .map(([art, count]) => `${ART_NAME[art as Art]} (${formatCount(count)})`)
                  .join(', ')}. Sie fallen weg.`}
              >
                ohne {gone.map(([art]) => ART_NAME[art as Art]).join(', ')}
              </span>
            ) : null}
            <button
              type="button"
              class="x flat"
              title="Dieses Kriterium entfernen"
              aria-label={`${CRITERIA[token.key].label} ${token.value} entfernen`}
              onClick={(event) => {
                event.stopPropagation()
                onQuery(without(query, token))
              }}
            >
              <Icon name="close" />
            </button>
          </span>
        )
      })}
    </div>
  )
}

interface FacetsProps {
  query: string
  groups: readonly FacetGroup[]
  closed: readonly string[]
  onClosed: (closed: string[]) => void
  onQuery: (query: string) => void
}

const SHORT = 6

export function Facets({ query, groups, closed, onClosed, onQuery }: FacetsProps) {
  const [wide, setWide] = useState<readonly string[]>([])
  return (
    <div class="facets">
      {groups.map((group) => {
        const isClosed = closed.includes(group.key)
        const isWide = wide.includes(group.key)
        const values = isWide ? group.values : group.values.slice(0, SHORT)
        const rest = group.values.length - values.length
        return (
          <section key={group.key}>
            <button
              type="button"
              class="head flat"
              aria-expanded={!isClosed}
              title={CRITERIA[group.key].hint}
              onClick={() =>
                onClosed(
                  isClosed ? closed.filter((each) => each !== group.key) : [...closed, group.key],
                )
              }
            >
              <Icon name={isClosed ? 'right' : 'down'} />
              {group.label}
            </button>
            {isClosed
              ? null
              : values.map((value) => (
                  <label
                    key={value.v}
                    class={value.on ? 'on' : ''}
                    title={`${group.key}:${value.v}`}
                  >
                    <input
                      type="checkbox"
                      checked={value.on}
                      onChange={() => onQuery(toggle(query, group.key, value.v))}
                    />
                    <span class="cut">{value.label}</span>
                    <span class="n">{formatCount(value.n)}</span>
                  </label>
                ))}
            {!isClosed && (rest > 0 || isWide) && group.values.length > SHORT ? (
              <button
                type="button"
                class="link more"
                onClick={() =>
                  setWide(isWide ? wide.filter((each) => each !== group.key) : [...wide, group.key])
                }
              >
                {isWide ? 'weniger zeigen' : `+ ${rest + group.more} weitere`}
              </button>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}
