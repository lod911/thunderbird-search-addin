// Die Fenster über der Suche: der Abgleich im Einzelnen und das Befehlsmenü. Der Dialog
// «Einstellungen» steht in `Settings.tsx`.
import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { OWN_COMMANDS } from '../core/commands/conversation'
import {
  type CommandHit,
  filterCommands,
  groupCommands,
  hitKey,
  isBlocked,
  LOCAL_COMMANDS,
  quickActionSource,
} from '../core/commands/filter'
import { loadRecentCommands, rememberCommand } from '../core/commands/recent'
import { WAIT_TEXT } from '../core/pace'
import type { LogEntry } from '../core/sync-log'
import { FolderIcon } from '../linus-common/FolderIcon'
import { isKeyForText, useMenuChoice } from '../linus-common/menu-choice'
import type { QuickActionMenu } from '../linus-common/quick-action-commands'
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
  /** Warum eine Quick Action nichts getan hat */
  onMessage: (text: string) => void
  onClose: () => void
}

const keyOf = (hit: CommandHit): string => `${hit.addonId}:${hit.command.id}`
const OWN_GROUPS: CommandGroup[] = [{ addonId: null, name: 'Linus-Suche', commands: OWN_COMMANDS }]

/** Strg+Umschalt+P: die Befehle dieses Tabs und aller Linus-Add-ins, mit Tippen zu finden */
export function CommandMenu({ client, local, onMessage, onClose }: CommandsProps) {
  // Die eigenen stehen sofort da; nach kommen nur die der anderen Add-ins
  const [groups, setGroups] = useState<CommandGroup[]>(OWN_GROUPS)
  const [quickActions, setQuickActions] = useState<QuickActionMenu | null>(null)
  const [typed, setTyped] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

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
    quickActionSource(quickActions?.actions ?? []),
  ]
  // Ohne Eingabe in Gruppen, mit Eingabe der beste Treffer zuerst
  const shown = typed.trim() ? null : groupCommands(sources, recent)
  const hits = shown ? shown.flatMap((group) => group.hits) : filterCommands(sources, typed)
  const places = new Map(hits.map((hit, i) => [hit, i]))
  // `at` ist -1, solange keine Zeile gewählt ist
  const choice = useMenuChoice(hits, { keyOf, isBlocked, query: typed })
  const { index: at, step, reset, hold, rowEvents } = choice

  useEffect(() => {
    input.current?.focus()
    // Je für sich: Das Menü wartet nicht auf das langsamere
    void client.call('allCommands', null).then((next) => {
      hold()
      setGroups(next)
    })
    void client.call('quickActionCommands', null).then((next) => {
      hold()
      setQuickActions(next)
    })
  }, [client])

  // Nach dem Tippen steht die Liste wieder am Anfang, beim besten Treffer
  useEffect(() => list.current?.scrollTo({ top: 0 }), [typed])
  useEffect(() => {
    list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
  }, [at, typed])

  const runQuickAction = async (id: string) => {
    if (!quickActions || quickActions.windowId === null) return
    const { windowId, selection } = quickActions
    const answer = await client.call('runQuickAction', { id, windowId, selection })
    if (!answer.ok) onMessage(answer.message)
  }
  const run = (hit: CommandHit | undefined) => {
    if (!hit || isBlocked(hit)) return
    onClose()
    rememberCommand(localStorage, hitKey(hit))
    if (hit.command.quickAction) void runQuickAction(hit.command.quickAction.id)
    else if (hit.addonId === LOCAL_COMMANDS) local[Number(hit.command.id)]?.run()
    else void client.call('runCommand', { addonId: hit.addonId, id: hit.command.id })
  }
  const line = (hit: CommandHit) => {
    const i = places.get(hit) ?? 0
    const { quickAction } = hit.command
    return (
      <div
        class={`it${quickAction ? ' qa' : ''}${i === at ? ' on' : ''}`}
        key={keyOf(hit)}
        role="option"
        tabIndex={-1}
        aria-selected={i === at}
        aria-disabled={quickAction?.blocked}
        title={quickAction?.hint}
        {...rowEvents(() => run(hit))}
      >
        {quickAction ? <FolderIcon color={quickAction.color} /> : null}
        <span class="t">{hit.command.title}</span>
        {hit.command.hint ? <span class="dim cut">{hit.command.hint}</span> : null}
        <span class="grow" />
        {hit.command.keys ? <Kbd>{hit.command.keys}</Kbd> : null}
        <span class="from dim">{quickAction?.detail ?? hit.addon}</span>
      </div>
    )
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (isKeyForText(event)) return
    if (event.key === 'ArrowDown') step(1)
    else if (event.key === 'ArrowUp') step(-1)
    // Ohne gewählte Zeile tut Enter nichts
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
              reset()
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
