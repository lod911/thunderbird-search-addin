// Was über oder unter der Suche liegt: Rechtsklick-Menü, Statusleiste, Meldung und Einstellungen.
import { useEffect, useRef, useState } from 'preact/hooks'
import changelog from '../changelog.json'
import type { Doc } from '../core/types'
import type { AccountInfo, Settings, Status } from '../shared/protocol'
import { type Client, runtime } from '../ui/client'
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
        class="menu"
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
        {list.length ? <div class="cap">Verfeinern mit</div> : null}
        {list.map((each) => (
          <button
            type="button"
            role="menuitem"
            class="flat"
            key={each.piece}
            title={`${each.piece} zur Suche hinzufügen`}
            onClick={() => {
              onClose()
              onRefine(each.piece)
            }}
          >
            <span class="dim">{each.group}:</span> <span class="cut">{each.value}</span>
          </button>
        ))}
      </div>
    </>
  )
}

const PHASE: Record<string, string> = {
  liste: 'Ordner',
  text: 'Texte',
  anhang: 'Anhänge',
}

interface BarProps {
  status: Status | null
  settings: Settings | null
  toast: { message: string; onUndo?: () => void } | null
  onPause: (isPaused: boolean) => void
  onSettings: () => void
}

export function StatusBar({ status, settings, toast, onPause, onSettings }: BarProps) {
  const busy = (status?.accounts ?? []).filter((account) => PHASE[account.phase])
  const failed = (status?.accounts ?? []).filter((account) => account.phase === 'fehler')
  const counts = status?.counts
  const state = status?.state ?? 'laden'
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
      <span class="state">
        <Icon
          name={state === 'bereit' ? 'check' : state === 'pause' ? 'pause' : 'sync'}
          cls={state === 'abgleich' || state === 'laden' ? 'spin' : ''}
        />
        {state === 'laden'
          ? 'Verzeichnis wird geladen …'
          : state === 'abgleich'
            ? 'Abgleich läuft'
            : state === 'pause'
              ? 'Abgleich angehalten'
              : 'Verzeichnis aktuell'}
      </span>
      <span class="progress cut">
        {busy.map((account) => (
          <span
            key={account.id}
            title={`${account.name}: ${PHASE[account.phase]} werden eingelesen`}
          >
            {account.name} <progress value={account.done} max={Math.max(1, account.total)} />{' '}
            <span class="dim">
              {formatCount(account.done)} von {formatCount(account.total)} {PHASE[account.phase]}
            </span>
          </span>
        ))}
        {failed.map((account) => (
          <span key={account.id} class="warn" title={account.note}>
            {account.name}: nicht erreichbar
          </span>
        ))}
        {!busy.length && status && status.textMissing > 0 && state !== 'bereit' ? (
          <span class="dim">Text von {formatCount(status.textMissing)} Mails steht noch aus</span>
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
      <button
        type="button"
        class="flat"
        title="Einstellungen"
        aria-label="Einstellungen"
        onClick={onSettings}
      >
        <Icon name="gear" />
      </button>
    </footer>
  )
}

interface SettingsProps {
  client: Client
  settings: Settings
  status: Status | null
  onSettings: (change: Partial<Settings>) => void
  onClose: () => void
}

const THIRD_PARTY = [
  ['pdf.js', 'Apache-2.0', 'liest den Text aus PDF-Anhängen'],
  ['Preact', 'MIT', 'zeichnet die Oberfläche'],
]

export function SettingsDialog({ client, settings, status, onSettings, onClose }: SettingsProps) {
  const [accounts, setAccounts] = useState<AccountInfo[]>([])
  const [isSure, setSure] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void client.call('accounts', null).then(setAccounts)
    ref.current?.querySelector('input')?.focus()
  }, [client])
  const check = (
    key: 'takeCtrlF' | 'hideSearchBar' | 'readAttachments',
    label: string,
    title: string,
  ) => (
    <label title={title}>
      <input
        type="checkbox"
        checked={settings[key]}
        onChange={(event) => onSettings({ [key]: event.currentTarget.checked })}
      />
      {label}
    </label>
  )
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Klick daneben schliesst den Dialog */}
      <div class="veil" onMouseDown={onClose} />
      <div
        class="dialog"
        role="dialog"
        aria-label="Einstellungen"
        ref={ref}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          onClose()
        }}
      >
        <header>
          <h2>Einstellungen</h2>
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
          <h3>Bedienung</h3>
          {check(
            'takeCtrlF',
            'Strg+F öffnet Linus-Suche',
            'Über Ordnern, Kalender, Aufgaben und Adressbuch. Beim Lesen einer Mail sucht Strg+F weiter im Text der Mail. Strg+Umschalt+F sucht von überall aus in allem.',
          )}
          {check(
            'hideSearchBar',
            'Thunderbirds Suchfeld in der oberen Leiste ausblenden',
            'Blendet nur das Feld aus. Thunderbirds Suche selbst bleibt unberührt.',
          )}
          <h3>Was eingelesen wird</h3>
          {check(
            'readAttachments',
            'Inhalt von Anhängen (PDF, Word, Excel, Text)',
            'Ohne Haken sind Anhänge nur über ihren Namen zu finden.',
          )}
          {accounts.map((account) => {
            const isOff = settings.excludedAccounts.includes(account.id)
            return (
              <label key={account.id} title="Ohne Haken wird dieses Konto nicht durchsucht.">
                <input
                  type="checkbox"
                  checked={!isOff}
                  onChange={() =>
                    onSettings({
                      excludedAccounts: isOff
                        ? settings.excludedAccounts.filter((id) => id !== account.id)
                        : [...settings.excludedAccounts, account.id],
                    })
                  }
                />
                Konto «{account.name}»
              </label>
            )
          })}
          <h3>Suchverzeichnis</h3>
          <p class="dim">
            {status
              ? `${formatCount(status.counts.mail)} Mails, ${formatCount(status.counts.anhang)} Anhänge, ${formatCount(status.counts.termin)} Termine, ${formatCount(status.counts.aufgabe)} Aufgaben, ${formatCount(status.counts.kontakt)} Kontakte. Alles bleibt auf diesem Gerät.`
              : ''}
          </p>
          <p class="buttons">
            <button
              type="button"
              title="Vergleicht das Verzeichnis jetzt mit Thunderbird und holt Fehlendes nach."
              onClick={() => void client.call('control', { what: 'sync' })}
            >
              <Icon name="sync" /> Jetzt abgleichen
            </button>
            {isSure ? (
              <button
                type="button"
                class="main"
                onClick={() => {
                  setSure(false)
                  void client.call('control', { what: 'rebuild' })
                }}
              >
                Wirklich neu aufbauen
              </button>
            ) : (
              <button
                type="button"
                title="Verwirft das Verzeichnis und liest alles neu ein. Das dauert je nach Menge der Mails."
                onClick={() => setSure(true)}
              >
                Neu aufbauen …
              </button>
            )}
          </p>
          <h3>Über Linus-Suche</h3>
          <p>
            Version {runtime.getManifest().version} · Copyright (C) 2026 Li.O. · GPL-3.0-or-later
          </p>
          <p class="dim">
            Based on Linus-Suche, Copyright (C) 2026 Li.O.,
            https://github.com/lod911/thunderbird-search-addin. Enthält Teile aus Linus-Mail-Viewer:
            Based on Linus-Mail-Viewer, Copyright (C) 2026 Li.O.,
            https://github.com/lod911/thunderbird-mail-viewer-addin.
          </p>
          <details>
            <summary>Was ist neu</summary>
            {changelog.map((entry) => (
              <div key={entry.version}>
                <b>
                  {entry.version} · {entry.date}
                </b>
                <ul>
                  {entry.changes.map((change) => (
                    <li key={change}>{change}</li>
                  ))}
                </ul>
              </div>
            ))}
          </details>
          <details>
            <summary>Fremde Bausteine</summary>
            <ul>
              {THIRD_PARTY.map(([name, license, use]) => (
                <li key={name}>
                  {name} ({license}): {use}
                </li>
              ))}
            </ul>
          </details>
        </div>
      </div>
    </>
  )
}
