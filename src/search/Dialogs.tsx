// Die Fenster über der Suche: der Abgleich im Einzelnen und das Befehlsmenü. Der Dialog
// «Einstellungen» steht in `Settings.tsx`.
import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import {
  type CommandHit,
  filterCommands,
  groupCommands,
  hitKey,
  LOCAL_COMMANDS,
} from '../core/commands/filter'
import { loadRecentCommands, rememberCommand } from '../core/commands/recent'
import { WAIT_TEXT } from '../core/pace'
import type { LogEntry } from '../core/sync-log'
import type { AccountStatus, CommandGroup, Settings, Status } from '../shared/protocol'
import type { Client } from '../ui/client'
import { formatCount, formatTime, Icon, Kbd } from '../ui/parts'

interface ShellProps {
  title: string
  cls?: string
  onClose: () => void
  children: ComponentChildren
}

function Shell({ title, cls = '', onClose, children }: ShellProps) {
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Klick daneben schliesst das Fenster */}
      <div class="veil" onMouseDown={onClose} />
      <div
        class={`dialog ${cls}`}
        role="dialog"
        aria-label={title}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          onClose()
        }}
      >
        <header>
          <h2>{title}</h2>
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
        {children}
      </div>
    </>
  )
}

// ---------- Abgleich im Einzelnen ----------

const PHASE_TEXT: Record<AccountStatus['phase'], string> = {
  wartet: 'wartet',
  liste: 'liest die Ordner',
  text: 'liest die Texte',
  anhang: 'liest die Anhänge',
  fertig: 'fertig',
  fehler: 'nicht erreichbar',
}

const STATE_TEXT: Record<Status['state'], string> = {
  laden: 'Das Verzeichnis wird von der Platte geladen.',
  abgleich: 'Der Abgleich läuft.',
  bereit: 'Das Verzeichnis ist aktuell.',
  pause: 'Der Abgleich ist angehalten.',
}

const stateText = ({ state, waitsFor }: Status): string =>
  state === 'abgleich' && waitsFor ? `${WAIT_TEXT[waitsFor]}.` : STATE_TEXT[state]

const seconds = (ms: number): string => {
  const total = Math.max(0, Math.round(ms / 1000))
  return total < 90 ? `${total} s` : `${Math.round(total / 60)} min`
}

const logLine = (entry: LogEntry): string =>
  `${new Date(entry.at).toISOString()}\t${entry.level}\t${entry.account}\t${entry.text}`

interface SyncProps {
  client: Client
  status: Status | null
  settings: Settings | null
  onPause: (isPaused: boolean) => void
  onClose: () => void
}

/** Wo der Abgleich steht: je Konto, woran es gerade liest, und was bisher geschah */
export function SyncDialog({ client, status, settings, onPause, onClose }: SyncProps) {
  const [log, setLog] = useState<LogEntry[]>([])
  const [now, setNow] = useState(Date.now())
  const [note, setNote] = useState('')
  const [onlyErrors, setOnlyErrors] = useState(false)

  useEffect(() => {
    const load = () => {
      setNow(Date.now())
      void client.call('syncLog', null).then(setLog)
    }
    load()
    const timer = setInterval(load, 1500)
    return () => clearInterval(timer)
  }, [client])

  const accounts = status?.accounts ?? []
  const shown = (onlyErrors ? log.filter((entry) => entry.level === 'fehler') : log)
    .slice()
    .reverse()
  const isPaused = settings?.isPaused ?? false
  const copy = () => {
    void navigator.clipboard.writeText(log.map(logLine).join('\n')).then(
      () => setNote(`${formatCount(log.length)} Zeilen kopiert.`),
      () => setNote('Das Kopieren ist nicht gelungen.'),
    )
  }

  return (
    <Shell title="Abgleich im Einzelnen" cls="sync" onClose={onClose}>
      <div class="content">
        <p class="lead">
          <b>{status ? stateText(status) : 'Stand wird geladen …'}</b>{' '}
          {status ? (
            <span class="dim">
              Text fehlt noch bei {formatCount(status.textMissing)} Mails · Inhalt fehlt bei{' '}
              {formatCount(status.filesMissing)} Anhängen
              {status.failed ? ` · nicht lesbar: ${formatCount(status.failed)}` : ''}
              {status.failedFolders
                ? ` · ${formatCount(status.failedFolders)} Ordner nicht gelesen`
                : ''}
            </span>
          ) : null}
        </p>
        <p class="buttons">
          <button
            type="button"
            title={
              isPaused ? 'Das Einlesen fortsetzen' : 'Das Einlesen anhalten; gesucht wird weiter'
            }
            onClick={() => onPause(!isPaused)}
          >
            <Icon name={isPaused ? 'play' : 'pause'} /> {isPaused ? 'Weiter' : 'Anhalten'}
          </button>
          <button
            type="button"
            title="Vergleicht das Verzeichnis jetzt mit Thunderbird und holt Fehlendes nach."
            onClick={() => void client.call('control', { what: 'sync' })}
          >
            <Icon name="sync" /> Jetzt abgleichen
          </button>
          <button
            type="button"
            title="Versucht noch einmal, was sich nicht lesen liess: Mails, Anhänge und ganze Ordner"
            disabled={!status?.failed && !status?.failedFolders}
            onClick={() => void client.call('control', { what: 'retry' })}
          >
            Nicht Lesbares erneut versuchen
          </button>
        </p>
        <h3>Konten</h3>
        {/* Feste Höhe: Wird «Gerade» mehrzeilig, bleibt das Protokoll darunter an seinem Platz */}
        <div class="accounts-box">
          <table class="accounts">
            <thead>
              <tr>
                <th>Konto</th>
                <th>Stand</th>
                <th class="num">Fortschritt</th>
                <th>Gerade</th>
                <th class="num" title="Mails, Anhänge und Ordner, die sich nicht lesen liessen">
                  Nicht lesbar
                </th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((account) => (
                <tr
                  key={account.id}
                  class={account.phase === 'fehler' || account.failedFolders.length ? 'warn' : ''}
                >
                  <td>{account.name}</td>
                  <td>
                    {PHASE_TEXT[account.phase]}
                    {account.phase === 'fertig' && account.failedFolders.length
                      ? ', mit Lücken'
                      : ''}
                  </td>
                  <td class="num">
                    {account.total
                      ? `${formatCount(account.done)} von ${formatCount(account.total)}`
                      : `${formatCount(account.mails)} Mails`}
                  </td>
                  <td class="now">
                    {account.current ? (
                      <>
                        {account.current}{' '}
                        <span class={now - account.since > 15_000 ? 'warn' : 'dim'}>
                          seit {seconds(now - account.since)}
                        </span>
                      </>
                    ) : null}
                    {account.note ? <div class="warn">{account.note}</div> : null}
                  </td>
                  <td
                    class="num"
                    title={
                      account.failedFolders.length
                        ? `Nicht gelesene Ordner: ${account.failedFolders.join(', ')}`
                        : undefined
                    }
                  >
                    {[
                      account.failed ? formatCount(account.failed) : '',
                      account.failedFolders.length
                        ? `${formatCount(account.failedFolders.length)} Ordner`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </td>
                </tr>
              ))}
              {accounts.length ? null : (
                <tr>
                  <td colSpan={5} class="dim">
                    Noch kein Konto eingelesen.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <h3>Protokoll</h3>
        <p class="buttons">
          <label>
            <input
              type="checkbox"
              checked={onlyErrors}
              onChange={(event) => setOnlyErrors(event.currentTarget.checked)}
            />
            nur Fehler
          </label>
          <span class="grow" />
          {note ? <span class="dim">{note}</span> : null}
          <button
            type="button"
            title="Kopiert das ganze Protokoll in die Zwischenablage"
            onClick={copy}
          >
            Protokoll kopieren
          </button>
        </p>
        <ol class="log" aria-label="Protokoll, das Neueste zuoberst">
          {shown.map((entry, i) => (
            <li key={`${entry.at}:${i}`} class={entry.level === 'fehler' ? 'warn' : ''}>
              <time>{`${formatTime(entry.at)}:${String(new Date(entry.at).getSeconds()).padStart(2, '0')}`}</time>
              <span class="who">{entry.account}</span>
              <span class="what">{entry.text}</span>
            </li>
          ))}
          {shown.length ? null : <li class="dim">Noch nichts geschehen.</li>}
        </ol>
      </div>
    </Shell>
  )
}

// ---------- Befehlsmenü ----------

export interface LocalCommand {
  title: string
  hint?: string
  keys?: string
  keywords: string[]
  run: () => void
}

interface CommandsProps {
  client: Client
  /** Befehle, die nur in diesem Tab gelten */
  local: readonly LocalCommand[]
  onClose: () => void
}

/** Strg+Umschalt+P: die Befehle dieses Tabs und aller Linus-Add-ins, mit Tippen zu finden */
export function CommandMenu({ client, local, onClose }: CommandsProps) {
  const [groups, setGroups] = useState<CommandGroup[]>([])
  const [typed, setTyped] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    input.current?.focus()
    void client.call('allCommands', null).then(setGroups)
  }, [client])

  const [recent] = useState(() => loadRecentCommands(localStorage))
  const [own, ...others] = groups
  const sources = [
    ...(own ? [own] : []),
    {
      addonId: LOCAL_COMMANDS,
      name: own?.name ?? 'Linus-Suche',
      commands: local.map((each, i) => ({ ...each, id: String(i) })),
    },
    ...others,
  ]
  // Ohne Eingabe in Gruppen, mit Eingabe der beste Treffer zuerst
  const shown = typed.trim() ? null : groupCommands(sources, recent)
  const hits = shown ? shown.flatMap((group) => group.hits) : filterCommands(sources, typed)
  const places = new Map(hits.map((hit, i) => [hit, i]))
  const at = Math.min(active, hits.length - 1)

  useEffect(() => {
    list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
  }, [at])

  const run = (hit: CommandHit | undefined) => {
    if (!hit) return
    onClose()
    rememberCommand(localStorage, hitKey(hit))
    if (hit.addonId === LOCAL_COMMANDS) local[Number(hit.command.id)]?.run()
    else void client.call('runCommand', { addonId: hit.addonId, id: hit.command.id })
  }
  const line = (hit: CommandHit) => {
    const i = places.get(hit) ?? 0
    return (
      <div
        class={`it${i === at ? ' on' : ''}`}
        key={`${hit.addonId}:${hit.command.id}`}
        role="option"
        tabIndex={-1}
        aria-selected={i === at}
        onMouseMove={() => setActive(i)}
        onClick={() => run(hit)}
        onKeyDown={() => {}}
      >
        <span class="t">{hit.command.title}</span>
        {hit.command.hint ? <span class="dim cut">{hit.command.hint}</span> : null}
        <span class="grow" />
        {hit.command.keys ? <Kbd>{hit.command.keys}</Kbd> : null}
        <span class="from dim">{hit.addon}</span>
      </div>
    )
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') setActive(Math.min(hits.length - 1, at + 1))
    else if (event.key === 'ArrowUp') setActive(Math.max(0, at - 1))
    else if (event.key === 'Enter') run(hits[at])
    else return
    event.preventDefault()
  }

  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Klick daneben schliesst das Menü */}
      <div class="veil" onMouseDown={onClose} />
      <div
        class="dialog commands"
        role="dialog"
        aria-label="Befehle"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onClose()
          } else onKeyDown(event)
        }}
      >
        <div class="cmdfield">
          <Icon name="cmd" />
          <input
            ref={input}
            type="text"
            value={typed}
            placeholder="Befehl suchen …"
            spellcheck={false}
            autocomplete="off"
            aria-label="Befehl suchen"
            onInput={(event) => {
              setTyped(event.currentTarget.value)
              setActive(0)
            }}
          />
        </div>
        <div class="cmdlist" role="listbox" aria-label="Befehle" ref={list}>
          {shown
            ? shown.flatMap((group) => [
                <div class="grp" role="presentation" key={`grp ${group.kind} ${group.title}`}>
                  {group.title}
                </div>,
                ...group.hits.map(line),
              ])
            : hits.map(line)}
          {hits.length ? null : <p class="dim">Kein Befehl passt.</p>}
        </div>
        <div class="keys">
          <span>
            <Kbd>↓</Kbd> <Kbd>↑</Kbd> wählen
          </span>
          <span>
            <Kbd>↵</Kbd> ausführen
          </span>
          <span>
            <Kbd>Esc</Kbd> schliessen
          </span>
          <span class="grow" />
          <span>Befehle aller installierten Linus-Add-ins</span>
        </div>
      </div>
    </>
  )
}
