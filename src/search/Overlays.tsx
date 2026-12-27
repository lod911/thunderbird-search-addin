// Was über oder unter der Suche liegt: Rechtsklick-Menü, Statusleiste und Meldung.
import { useEffect, useRef, useState } from 'preact/hooks'
import { WAIT_TEXT } from '../core/pace'
import { exclude } from '../core/query'
import type { Doc } from '../core/types'
import type { Settings, Status } from '../shared/protocol'
import { formatCount, Icon } from '../ui/parts'
import { type Action, actionsFor } from './Preview'
import { hasCriterion, refinements } from './state'

interface MenuProps {
  doc: Doc
  x: number
  y: number
  query: string
  onRefine: (piece: string) => void
  onAct: (action: Action['name'], key: string) => void
  onClose: () => void
}

/** Rechtsklick auf einen Treffer: seine Angaben als Kriterien, dazu die Aktionen */
export function ContextMenu({ doc, x, y, query, onRefine, onAct, onClose }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState({ left: x, top: y })
  useEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    setAt({
      left: Math.max(4, Math.min(x, window.innerWidth - box.width - 4)),
      top: Math.max(4, Math.min(y, window.innerHeight - box.height - 4)),
    })
    ref.current?.querySelector('button')?.focus()
  }, [x, y])
  // Mit gedrückter Strg-Taste schliessen die Einträge aus, statt zu verfeinern
  const [isNot, setNot] = useState(false)
  useEffect(() => {
    const watch = (event: KeyboardEvent | MouseEvent) => setNot(event.ctrlKey || event.metaKey)
    window.addEventListener('keydown', watch, true)
    window.addEventListener('keyup', watch, true)
    window.addEventListener('mousemove', watch, true)
    return () => {
      window.removeEventListener('keydown', watch, true)
      window.removeEventListener('keyup', watch, true)
      window.removeEventListener('mousemove', watch, true)
    }
  }, [])
  const onKeyDown = (event: KeyboardEvent) => {
    const buttons = [...(ref.current?.querySelectorAll('button') ?? [])]
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Escape') onClose()
    else if (event.key === 'ArrowDown') buttons[(index + 1) % buttons.length]?.focus()
    else if (event.key === 'ArrowUp')
      buttons[(index - 1 + buttons.length) % buttons.length]?.focus()
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  const list = refinements(doc).filter((each) => !hasCriterion(query, each.key, each.value))
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Klick daneben schliesst das Menü */}
      <div
        class="veil clear"
        onMouseDown={onClose}
        onContextMenu={(event) => {
          event.preventDefault()
          onClose()
        }}
      />
      <div
        class={`menu${isNot ? ' not' : ''}`}
        role="menu"
        ref={ref}
        style={{ left: `${at.left}px`, top: `${at.top}px` }}
        onKeyDown={onKeyDown}
      >
        {actionsFor(doc).map((action) => (
          <button
            type="button"
            role="menuitem"
            class="flat"
            key={action.name}
            title={action.title}
            onClick={() => {
              onClose()
              onAct(action.name, doc.key)
            }}
          >
            <Icon name={action.icon} /> {action.label}
          </button>
        ))}
        {list.length ? (
          <div class="cap">
            {isNot ? 'Ausschliessen' : 'Verfeinern mit'}
            {isNot ? null : <span class="hint">Strg: ausschliessen</span>}
          </div>
        ) : null}
        {list.map((each) => (
          <button
            type="button"
            role="menuitem"
            class="flat"
            key={each.piece}
            title={`${isNot ? exclude(each.piece) : each.piece} zur Suche hinzufügen\nMit Strg: ausschliessen`}
            onClick={(event) => {
              onClose()
              onRefine(isNot || event.ctrlKey || event.metaKey ? exclude(each.piece) : each.piece)
            }}
          >
            {isNot ? <b class="nw">nicht </b> : null}
            <span class="dim">{each.group}:</span> <span class="cut">{each.value}</span>
          </button>
        ))}
      </div>
    </>
  )
}

/** In diesen Phasen liest ein Konto; den Fortschritt je Konto zeigt «Abgleich im Einzelnen» */
const READING = new Set(['liste', 'text', 'anhang'])

interface BarProps {
  status: Status | null
  settings: Settings | null
  toast: { message: string; onUndo?: () => void } | null
  onPause: (isPaused: boolean) => void
  /** Öffnet «Abgleich im Einzelnen» */
  onDetail: () => void
}

export function StatusBar({ status, settings, toast, onPause, onDetail }: BarProps) {
  const isReading = (status?.accounts ?? []).some((account) => READING.has(account.phase))
  const failed = (status?.accounts ?? []).filter((account) => account.phase === 'fehler')
  const counts = status?.counts
  const state = status?.state ?? 'laden'
  const waiting = status?.waitsFor ? WAIT_TEXT[status.waitsFor] : null
  return (
    <footer class="status">
      {toast ? (
        <div class="toast" role="status">
          {toast.message}
          {toast.onUndo ? (
            <button type="button" class="link" onClick={toast.onUndo}>
              Rückgängig
            </button>
          ) : null}
        </div>
      ) : null}
      <button
        type="button"
        class="state flat"
        title="Zeigt, wo der Abgleich steht: je Konto, woran es gerade liest, und das Protokoll"
        aria-haspopup="dialog"
        onClick={onDetail}
      >
        <Icon
          name={state === 'bereit' ? 'check' : state === 'pause' ? 'pause' : 'sync'}
          cls={(state === 'abgleich' && !waiting) || state === 'laden' ? 'spin' : ''}
        />
        {state === 'laden'
          ? 'Verzeichnis wird geladen …'
          : state === 'abgleich'
            ? (waiting ?? 'Abgleich läuft')
            : state === 'pause'
              ? 'Abgleich angehalten'
              : 'Verzeichnis aktuell'}
        <Icon name="right" cls="dim" />
      </button>
      <span class="progress cut">
        {failed.map((account) => (
          <span key={account.id} class="warn" title={account.note}>
            {account.name}: nicht erreichbar
          </span>
        ))}
        {!isReading && status && status.textMissing > 0 && state !== 'bereit' ? (
          <span class="dim">Text von {formatCount(status.textMissing)} Mails steht noch aus</span>
        ) : null}
        {status?.failed ? (
          <button
            type="button"
            class="link warn"
            title="Diese Mails und Anhänge liessen sich nicht lesen. Ein Klick zeigt, welche und warum."
            onClick={onDetail}
          >
            {formatCount(status.failed)} nicht lesbar
          </button>
        ) : null}
        {status?.failedFolders ? (
          <button
            type="button"
            class="link warn"
            title="Thunderbird lieferte die Liste dieser Ordner nicht. Ein Klick zeigt, welche."
            onClick={onDetail}
          >
            {formatCount(status.failedFolders)} Ordner nicht gelesen
          </button>
        ) : null}
      </span>
      <span class="dim counts" title="So viel steht im Suchverzeichnis">
        {counts
          ? `${formatCount(counts.mail)} Mails · ${formatCount(counts.anhang)} Anhänge · ${formatCount(counts.termin)} Termine · ${formatCount(counts.aufgabe)} Aufgaben · ${formatCount(counts.kontakt)} Kontakte`
          : ''}
      </span>
      {state === 'abgleich' || state === 'pause' ? (
        <button
          type="button"
          title={
            settings?.isPaused
              ? 'Das Einlesen fortsetzen'
              : 'Das Einlesen anhalten; gesucht wird weiter'
          }
          onClick={() => onPause(!settings?.isPaused)}
        >
          <Icon name={settings?.isPaused ? 'play' : 'pause'} />{' '}
          {settings?.isPaused ? 'Weiter' : 'Anhalten'}
        </button>
      ) : null}
    </footer>
  )
}
