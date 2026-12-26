// Die Fenster über der Suche: Einstellungen aller Linus-Add-ins, der Abgleich im Einzelnen und
// das Befehlsmenü.
import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import changelog from '../changelog.json'
import { type CommandHit, filterCommands } from '../core/commands/filter'
import { DEFAULT_MARK } from '../core/settings/colors'
import type { SettingField } from '../core/settings/conversation'
import type { LogEntry } from '../core/sync-log'
import type {
  AccountStatus,
  CommandGroup,
  Settings,
  SettingsGroup,
  Status,
} from '../shared/protocol'
import { type Client, runtime } from '../ui/client'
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

// ---------- Einstellungen ----------

const THIRD_PARTY = [
  ['pdf.js', 'Apache-2.0', 'liest den Text aus PDF-Anhängen'],
  ['Preact', 'MIT', 'zeichnet die Oberfläche'],
]

/** Was das Farbfeld zeigt, solange keine eigene Farbe gewählt ist */
const COLOR_PREVIEW: Record<string, string> = { markColor: DEFAULT_MARK, offColor: '#5a616c' }

function Field({
  field,
  onChange,
}: {
  field: SettingField
  onChange: (value: string | boolean) => void
}) {
  const hint = field.hint ? <span class="hint dim">{field.hint}</span> : null
  if (field.kind === 'check') {
    return (
      <div class="field">
        <label>
          <input
            type="checkbox"
            checked={field.value}
            disabled={field.disabled}
            onChange={(event) => onChange(event.currentTarget.checked)}
          />
          {field.label}
        </label>
        {hint}
      </div>
    )
  }
  if (field.kind === 'select') {
    return (
      <div class="field">
        <label>
          <span class="grow">{field.label}</span>
          <select
            value={field.value}
            disabled={field.disabled}
            onChange={(event) => onChange(event.currentTarget.value)}
          >
            {field.options.map((option) => (
              <option value={option.value} key={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {hint}
      </div>
    )
  }
  return (
    <div class="field">
      <label>
        <span class="grow">{field.label}</span>
        <input
          type="color"
          value={field.value || COLOR_PREVIEW[field.key] || '#888888'}
          disabled={field.disabled}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
        <button
          type="button"
          title="Die vorgegebene Farbe wiederherstellen"
          disabled={!field.value || field.disabled}
          onClick={() => onChange('')}
        >
          Vorgabe
        </button>
      </label>
      {hint}
    </div>
  )
}

interface SettingsProps {
  client: Client
  status: Status | null
  onSync: () => void
  onClose: () => void
}

export function SettingsDialog({ client, status, onSync, onClose }: SettingsProps) {
  const [groups, setGroups] = useState<SettingsGroup[] | null>(null)
  const [tab, setTab] = useState(0)
  const [isSure, setSure] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // Auch wenn ein anderes Linus-Add-in die eigenen Einstellungen ändert, stimmt der Dialog
  useEffect(() => {
    const load = () => void client.call('allSettings', null).then(setGroups)
    load()
    return client.onPush((push) => {
      if (push.push === 'settings') load()
    })
  }, [client])

  const group = groups?.[Math.min(tab, groups.length - 1)]
  const change = (key: string, value: string | boolean) => {
    if (!group) return
    void client.call('changeSetting', { addonId: group.addonId, key, value }).then((next) => {
      if (!next) return
      setGroups((old) => old?.map((each) => (each.addonId === next.addonId ? next : each)) ?? null)
    })
  }

  return (
    <Shell title="Einstellungen" cls="settings" onClose={onClose}>
      <div class="tabs" role="tablist" aria-label="Add-in">
        {(groups ?? []).map((each, i) => (
          <button
            type="button"
            role="tab"
            class="flat"
            key={each.addonId ?? 'eigen'}
            aria-selected={each === group}
            onClick={() => setTab(i)}
          >
            {each.name}
          </button>
        ))}
      </div>
      <div class="content" ref={ref} role="tabpanel">
        {groups === null ? <p class="dim">Einstellungen werden geladen …</p> : null}
        {(group?.sections ?? []).map((section) => (
          <section key={section.id} data-section={section.id}>
            <h3>{section.title}</h3>
            {section.fields.map((field) => (
              <Field field={field} key={field.key} onChange={(value) => change(field.key, value)} />
            ))}
          </section>
        ))}
        {group && group.addonId !== null ? (
          <p class="dim small">
            Diese Einstellungen gehören zu {group.name} und werden dort gespeichert.
          </p>
        ) : null}
        {groups && groups.length === 1 ? (
          <p class="dim small">
            Sind Linus-Mail, Linus-Kalender oder Linus-Mail-Viewer installiert, stehen ihre
            Einstellungen hier als weitere Laschen.
          </p>
        ) : null}
        {group?.addonId === null ? (
          <>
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
              <button
                type="button"
                title="Zeigt je Konto, woran der Abgleich gerade liest, und das Protokoll"
                onClick={onSync}
              >
                <Icon name="list" /> Abgleich im Einzelnen …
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
              https://github.com/lod911/thunderbird-search-addin. Enthält Teile aus
              Linus-Mail-Viewer: Based on Linus-Mail-Viewer, Copyright (C) 2026 Li.O.,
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
                    {entry.changes.map((item) => (
                      <li key={item}>{item}</li>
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
          </>
        ) : null}
      </div>
    </Shell>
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
          <b>{status ? STATE_TEXT[status.state] : 'Stand wird geladen …'}</b>{' '}
          {status ? (
            <span class="dim">
              Text fehlt noch bei {formatCount(status.textMissing)} Mails · Inhalt fehlt bei{' '}
              {formatCount(status.filesMissing)} Anhängen
              {status.failed ? ` · nicht lesbar: ${formatCount(status.failed)}` : ''}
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
            title="Versucht noch einmal, was sich nicht lesen liess"
            disabled={!status?.failed}
            onClick={() => void client.call('control', { what: 'retry' })}
          >
            Nicht Lesbares erneut versuchen
          </button>
        </p>
        <h3>Konten</h3>
        <table class="accounts">
          <thead>
            <tr>
              <th>Konto</th>
              <th>Stand</th>
              <th class="num">Fortschritt</th>
              <th>Gerade</th>
              <th class="num" title="Mails und Anhänge, die sich nicht lesen liessen">
                Nicht lesbar
              </th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.id} class={account.phase === 'fehler' ? 'warn' : ''}>
                <td>{account.name}</td>
                <td>{PHASE_TEXT[account.phase]}</td>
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
                <td class="num">{account.failed ? formatCount(account.failed) : ''}</td>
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

const LOCAL = 'hier'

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

  const [own, ...others] = groups
  const hits = filterCommands(
    [
      ...(own ? [own] : []),
      {
        addonId: LOCAL,
        name: 'Linus-Suche',
        commands: local.map((each, i) => ({ ...each, id: String(i) })),
      },
      ...others,
    ],
    typed,
  )
  const at = Math.min(active, hits.length - 1)

  useEffect(() => {
    list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
  }, [at])

  const run = (hit: CommandHit | undefined) => {
    if (!hit) return
    onClose()
    if (hit.addonId === LOCAL) local[Number(hit.command.id)]?.run()
    else void client.call('runCommand', { addonId: hit.addonId, id: hit.command.id })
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
          {hits.map((hit, i) => (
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
          ))}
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
