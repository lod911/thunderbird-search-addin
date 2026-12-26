// Das Suchfeld mit dem Vorschlagsmenü: Kriterien, ihre möglichen Werte und die letzten Suchen.
import type { RefObject } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { applySuggestion, type Suggestion } from '../core/suggest'
import type { Client } from '../ui/client'
import { Icon, Kbd } from '../ui/parts'

interface Props {
  client: Client
  query: string
  recent: readonly string[]
  inputRef: RefObject<HTMLInputElement | null>
  placeholder: string
  onQuery: (query: string) => void
  /** Pfeiltasten, wenn kein Menü offen ist: durch die Treffer gehen */
  onArrow: (step: 1 | -1) => void
  onEnter: (withCtrl: boolean) => void
  onEscape: () => void
}

export function SearchBox(props: Props) {
  const { client, query, recent, inputRef, onQuery } = props
  const [items, setItems] = useState<Suggestion[]>([])
  const [isOpen, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const caret = useRef<number | null>(null)
  const asked = useRef(0)

  /** @param all Auf Verlangen (Strg+Leertaste): alle Kriterien und «Enger suchen» */
  const ask = (text: string, at: number, all = false) => {
    asked.current += 1
    const mine = asked.current
    void client
      .call('suggest', { query: text, caret: at, recent: [...recent], all })
      .then((found) => {
        if (mine !== asked.current) return
        setItems(found)
        setActive(-1)
        setOpen(found.length > 0)
      })
  }

  // Nach dem Einsetzen eines Vorschlags steht der Cursor hinter dem Eingesetzten
  useEffect(() => {
    if (caret.current === null) return
    inputRef.current?.setSelectionRange(caret.current, caret.current)
    caret.current = null
  }, [query])

  const close = () => {
    asked.current += 1
    setOpen(false)
  }

  const take = (item: Suggestion) => {
    const next = applySuggestion(query, item)
    caret.current = next.caret
    onQuery(next.query)
    inputRef.current?.focus()
    // Nach «von:» folgen gleich die möglichen Werte
    if (item.whole === undefined && item.insert.endsWith(':')) ask(next.query, next.caret)
    else close()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const isMenu = isOpen && items.length > 0
    if (event.key === ' ' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      const input = event.currentTarget as HTMLInputElement
      ask(input.value, input.selectionStart ?? input.value.length, true)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      if (isMenu) setActive((old) => Math.max(-1, Math.min(items.length - 1, old + step)))
      else props.onArrow(step)
    } else if (event.key === 'Tab' && isMenu && !event.shiftKey) {
      const item = items[Math.max(0, active)]
      if (!item) return
      event.preventDefault()
      take(item)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const item = isMenu ? items[active] : undefined
      if (item) take(item)
      else {
        close()
        props.onEnter(event.ctrlKey || event.metaKey)
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (isMenu) close()
      else props.onEscape()
    }
  }

  let lastGroup = ''
  return (
    <div class="qwrap">
      <Icon name="search" cls="lupe" />
      <input
        ref={inputRef}
        class="q"
        type="text"
        value={query}
        placeholder={props.placeholder}
        spellcheck={false}
        autocomplete="off"
        aria-label="Suchen"
        onInput={(event) => {
          const input = event.currentTarget
          onQuery(input.value)
          ask(input.value, input.selectionStart ?? input.value.length)
        }}
        onFocus={(event) => {
          if (!event.currentTarget.value) ask('', 0)
        }}
        onClick={(event) => {
          const input = event.currentTarget
          if (!isOpen) ask(input.value, input.selectionStart ?? input.value.length)
        }}
        onBlur={() => setTimeout(() => document.activeElement !== inputRef.current && close(), 120)}
        onKeyDown={onKeyDown}
      />
      {query ? (
        <button
          type="button"
          class="clear flat"
          title="Suche leeren und von vorn beginnen (Esc)"
          onClick={props.onEscape}
        >
          Alles neu <Kbd>Esc</Kbd>
        </button>
      ) : null}
      {isOpen && items.length > 0 ? (
        <div class="sug" role="listbox">
          <div class="lst">
            {items.map((item, i) => {
              const head = item.group !== lastGroup ? <div class="cap">{item.group}</div> : null
              lastGroup = item.group
              return (
                <div key={`${item.group}${item.text}`}>
                  {head}
                  <div
                    class={`it${i === active ? ' on' : ''}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={i === active}
                    onMouseDown={(event) => {
                      event.preventDefault()
                      take(item)
                    }}
                  >
                    <span class="k">{item.text}</span>
                    <span class="d">{item.hint}</span>
                  </div>
                </div>
              )
            })}
          </div>
          <div class="keys">
            <span>
              <Kbd>↓</Kbd> <Kbd>↑</Kbd> wählen
            </span>
            <span>
              <Kbd>Tab</Kbd> übernehmen
            </span>
            <span>
              <Kbd>Esc</Kbd> schliessen
            </span>
            <span>
              <Kbd>Strg</Kbd>+<Kbd>Leertaste</Kbd> alle Kriterien
            </span>
          </div>
        </div>
      ) : null}
    </div>
  )
}
