// Der Dialog «Spalten»: Spalten der Trefferliste ein- und ausblenden und ihre Reihenfolge ändern,
// mit den Pfeilknöpfen oder durch Ziehen am Griff.
import { useEffect, useRef, useState } from 'preact/hooks'
import { type ColumnId, moveTo } from '../core/table'
import { Icon } from '../ui/parts'
import { columnInfo, type Prefs } from './state'

interface Props {
  prefs: Prefs
  onPrefs: (prefs: Prefs) => void
  onClose: () => void
}

export function ColumnsDialog({ prefs, onPrefs, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [dragged, setDragged] = useState<ColumnId | null>(null)
  useEffect(() => root.current?.querySelector<HTMLElement>('input:not(:disabled)')?.focus(), [])

  /** Die Zeile unter dem Zeiger: Dorthin rückt die gezogene Spalte */
  const indexAt = (y: number): number => {
    const lines = [...(list.current?.children ?? [])]
    const index = lines.findIndex((line) => y < line.getBoundingClientRect().bottom)
    return index < 0 ? lines.length - 1 : index
  }
  const move = (id: ColumnId, index: number) => {
    const order = moveTo(prefs.order, id, index)
    if (order !== prefs.order) onPrefs({ ...prefs, order })
  }

  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Klick daneben schliesst das Fenster */}
      <div class="veil" onMouseDown={onClose} />
      <div
        class="dialog tcols"
        role="dialog"
        aria-modal="true"
        aria-label="Spalten"
        ref={root}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          onClose()
        }}
      >
        <header>
          <h2>Spalten</h2>
          <button
            type="button"
            class="flat"
            title="Schliessen (Esc)"
            aria-label="Schliessen"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </header>
        <div class="content">
          <ul ref={list}>
            {prefs.order.map((id, index) => {
              const { label, title } = columnInfo(id)
              return (
                <li key={id} data-col={id} class={dragged === id ? 'drag' : ''}>
                  <span
                    class="grab"
                    title={`«${label}» an eine andere Stelle ziehen`}
                    aria-hidden="true"
                    onPointerDown={(event) => {
                      event.preventDefault()
                      try {
                        event.currentTarget.setPointerCapture(event.pointerId)
                      } catch {
                        // Ohne echten Zeiger gibt es nichts festzuhalten
                      }
                      setDragged(id)
                    }}
                    onPointerMove={(event) => {
                      if (dragged !== id) return
                      const to = indexAt(event.clientY)
                      if (to !== index) move(id, to)
                    }}
                    onPointerUp={() => setDragged(null)}
                    onPointerCancel={() => setDragged(null)}
                  >
                    ⠿
                  </span>
                  <label title={title}>
                    <input
                      type="checkbox"
                      checked={id === 'titel' || prefs.columns[id]}
                      disabled={id === 'titel'}
                      onChange={(event) => {
                        if (id === 'titel') return
                        onPrefs({
                          ...prefs,
                          columns: { ...prefs.columns, [id]: event.currentTarget.checked },
                        })
                      }}
                    />
                    {label}
                  </label>
                  <button
                    type="button"
                    class="flat"
                    data-move="up"
                    aria-label={`«${label}» nach links`}
                    title={`«${label}» nach links`}
                    disabled={index === 0}
                    onClick={() => move(id, index - 1)}
                  >
                    <span aria-hidden="true">▲</span>
                  </button>
                  <button
                    type="button"
                    class="flat"
                    data-move="down"
                    aria-label={`«${label}» nach rechts`}
                    title={`«${label}» nach rechts`}
                    disabled={index === prefs.order.length - 1}
                    onClick={() => move(id, index + 1)}
                  >
                    <span aria-hidden="true">▼</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
        <div class="buttons">
          <span class="grow" />
          <button type="button" class="main" data-act="close" onClick={onClose}>
            Schliessen
          </button>
        </div>
      </div>
    </>
  )
}
