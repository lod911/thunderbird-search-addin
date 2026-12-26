// Die Vorschau rechts: Kopf, Aktionen und der Text mit den Fundstellen. Jeder Wert im Kopf
// ist ein Knopf, der die Suche damit eingrenzt.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { attachmentKey } from '../core/convert'
import type { Needle } from '../core/fuzzy'
import { quote } from '../core/query'
import type { Doc } from '../core/types'
import type { ActionName, Detail, MailView, SearchResult } from '../shared/protocol'
import type { Client } from '../ui/client'
import { markRanges, safeMailDocument } from '../ui/mail-frame'
import {
  ArtIcon,
  formatCount,
  formatLong,
  formatSize,
  Icon,
  type IconName,
  Marked,
} from '../ui/parts'
import { type Refinement, refinements } from './state'

export interface Action {
  name: ActionName | 'save'
  label: string
  icon: IconName
  title: string
}

/** Was sich mit einem Treffer tun lässt, das Wichtigste zuerst */
export function actionsFor(doc: Doc): Action[] {
  switch (doc.art) {
    case 'mail':
      return [
        {
          name: 'open',
          label: 'Öffnen',
          icon: 'open',
          title: 'Mail in einem Tab öffnen (Enter oder Doppelklick)',
        },
        { name: 'reply', label: 'Antworten', icon: 'reply', title: 'Dem Absender antworten' },
        { name: 'replyAll', label: 'Allen', icon: 'replyAll', title: 'Allen antworten' },
        { name: 'forward', label: 'Weiterleiten', icon: 'forward', title: 'Mail weiterleiten' },
        {
          name: 'reveal',
          label: 'Im Ordner',
          icon: 'folder',
          title: 'Die Mail in ihrem Ordner zeigen',
        },
      ]
    case 'anhang':
      return [
        {
          name: 'open',
          label: 'Öffnen',
          icon: 'open',
          title: 'Anhang öffnen (Enter oder Doppelklick)',
        },
        { name: 'save', label: 'Speichern', icon: 'save', title: 'Anhang speichern' },
        {
          name: 'openMail',
          label: 'Zur Mail',
          icon: 'mail',
          title: 'Die Mail öffnen, an der dieser Anhang hängt',
        },
        {
          name: 'reveal',
          label: 'Im Ordner',
          icon: 'folder',
          title: 'Die Mail in ihrem Ordner zeigen',
        },
      ]
    case 'termin':
      return [
        {
          name: 'open',
          label: 'Öffnen',
          icon: 'open',
          title: 'Termin öffnen und bearbeiten (Enter oder Doppelklick)',
        },
        {
          name: 'show',
          label: 'Im Kalender',
          icon: 'termin',
          title: 'Im Kalender zum Tag dieses Termins springen',
        },
        {
          name: 'delete',
          label: 'Löschen',
          icon: 'trash',
          title: 'Termin löschen; lässt sich gleich rückgängig machen',
        },
      ]
    case 'aufgabe':
      return [
        doc.status === 'erledigt'
          ? {
              name: 'toggleDone',
              label: 'Wieder offen',
              icon: 'aufgabe',
              title: 'Aufgabe wieder auf offen setzen',
            }
          : {
              name: 'toggleDone',
              label: 'Abhaken',
              icon: 'check',
              title: 'Aufgabe als erledigt abhaken',
            },
        {
          name: 'open',
          label: 'Öffnen',
          icon: 'open',
          title: 'Aufgabe öffnen und bearbeiten (Enter oder Doppelklick)',
        },
        { name: 'show', label: 'In Aufgaben', icon: 'aufgabe', title: 'Die Aufgabenliste öffnen' },
        {
          name: 'delete',
          label: 'Löschen',
          icon: 'trash',
          title: 'Aufgabe löschen; lässt sich gleich rückgängig machen',
        },
      ]
    case 'kontakt':
      return [
        {
          name: 'open',
          label: 'Im Adressbuch',
          icon: 'open',
          title: 'Kontakt im Adressbuch zeigen (Enter oder Doppelklick)',
        },
        {
          name: 'write',
          label: 'Mail schreiben',
          icon: 'mail',
          title: 'Diesem Kontakt eine Mail schreiben',
        },
      ]
  }
}

interface Props {
  client: Client
  detail: Detail | null
  result: SearchResult | null
  query: string
  /** Farbe der Fundstellen, `#rrggbb` */
  markColor: string
  onRefine: (piece: string) => void
  onAct: (action: Action['name'], key: string) => void
}

const needlesOf = (result: SearchResult | null, ...keys: string[]): Needle[] =>
  result
    ? result.words.concat(
        ...result.criteria.filter(([key]) => keys.includes(key)).map(([, list]) => list),
      )
    : []

/** Name der Marken im Mail-Rahmen; `safeMailDocument` färbt sie */
const FIND = 'ls-find'

interface Picked {
  text: string
  x: number
  y: number
}

/** Das Markierte als Angebot «Danach suchen»; `null`: nichts Brauchbares markiert */
function pickedText(selection: Selection | null | undefined): string | null {
  const text = selection?.toString().trim().replace(/\s+/g, ' ') ?? ''
  return selection && text && text.length <= 80 ? text : null
}

interface FrameProps {
  view: MailView
  needles: readonly Needle[]
  markColor: string
  onPick: (picked: Picked | null) => void
  /** Rollt die Vorschau so, dass diese Höhe im Rahmen zu sehen ist */
  onFirstMark: (top: number) => void
}

/**
 * Die Mail formatiert, wie der Absender sie gestaltet hat. Der Rahmen führt nichts aus und lädt
 * nichts aus dem Netz; die Fundstellen sind hinterlegt.
 */
function MailFrame({ view, needles, markColor, onPick, onFirstMark }: FrameProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  const html = useMemo(() => safeMailDocument(view.html, view.images, markColor), [view, markColor])
  const signature = JSON.stringify(needles)
  const [loaded, setLoaded] = useState(0)

  // `signature` steht für die Suchwörter, `loaded` für das geladene Dokument
  useEffect(() => {
    const box = frame.current
    const doc = box?.contentDocument
    const win = box?.contentWindow as (Window & typeof globalThis) | null | undefined
    if (!box || !doc?.body || !win || !loaded) return
    const adjust = () => {
      box.style.height = `${Math.ceil(doc.documentElement.scrollHeight)}px`
    }
    adjust()
    const observer = new ResizeObserver(adjust)
    observer.observe(doc.body)
    const found = markRanges(doc, needles)
    // Die Marken gehören zum Dokument im Rahmen, also auch dessen `Highlight`
    if (found.length && win.CSS?.highlights)
      win.CSS.highlights.set(FIND, new win.Highlight(...found))
    else win.CSS?.highlights?.delete(FIND)
    const first = found[0]?.getBoundingClientRect()
    if (first) onFirstMark(box.offsetTop + first.top)
    const onMouseUp = () => {
      const selection = win.getSelection()
      const text = pickedText(selection)
      if (!selection || !text) return onPick(null)
      const rect = selection.getRangeAt(0).getBoundingClientRect()
      onPick({ text, x: box.offsetLeft + rect.left, y: box.offsetTop + rect.bottom + 4 })
    }
    doc.addEventListener('mouseup', onMouseUp)
    return () => {
      observer.disconnect()
      doc.removeEventListener('mouseup', onMouseUp)
    }
  }, [loaded, signature])

  return (
    <iframe
      ref={frame}
      class="mailframe"
      title="Inhalt der Mail"
      sandbox="allow-same-origin"
      srcdoc={html}
      onLoad={() => setLoaded((old) => old + 1)}
    />
  )
}

export function Preview({ client, detail, result, markColor, onRefine, onAct }: Props) {
  const body = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [shown, setShown] = useState<{ key: string; view: MailView } | null>(null)
  const [isPlain, setPlain] = useState(false)
  const key = detail?.doc.key
  const canFormat = detail?.doc.art === 'mail' && !detail.doc.verschl
  useEffect(() => {
    setPicked(null)
    if (body.current) body.current.scrollTop = 0
  }, [key])

  // Die formatierte Fassung kommt nach; bis dahin steht der Text aus dem Verzeichnis da
  useEffect(() => {
    if (!key || !canFormat) return
    let isStale = false
    void client.call('mailView', { key }).then(
      (view) => {
        if (!isStale && view) setShown({ key, view })
      },
      () => {},
    )
    return () => {
      isStale = true
    }
  }, [client, key, canFormat])

  if (!detail) {
    return (
      <aside class="preview empty">
        <p class="dim">Wähle einen Treffer, um ihn hier zu lesen.</p>
      </aside>
    )
  }
  const { doc } = detail
  const fields = refinements(doc).filter((each) => each.key !== 'art' && each.key !== 'typ')
  const byGroup = new Map<string, Refinement[]>()
  for (const field of fields) byGroup.set(field.group, [...(byGroup.get(field.group) ?? []), field])
  const textNeedles = needlesOf(result, 'text', ...(doc.art === 'mail' ? ['ort'] : []))
  const view = canFormat && shown?.key === doc.key ? shown.view : null
  const openFile = (part: string) => onAct('open', attachmentKey(doc.key, part))
  const files = doc.dateien ?? []
  const filesSize = files.reduce((sum, file) => sum + (file.size || 0), 0)

  const onMouseUp = () => {
    const selection = window.getSelection()
    const text = pickedText(selection)
    if (!selection || !text || !body.current?.contains(selection.anchorNode)) {
      setPicked(null)
      return
    }
    const box = selection.getRangeAt(0).getBoundingClientRect()
    const frame = body.current.getBoundingClientRect()
    setPicked({
      text,
      x: box.left - frame.left,
      y: box.bottom - frame.top + body.current.scrollTop + 4,
    })
  }

  return (
    <aside class="preview">
      <header>
        <h2>
          <ArtIcon doc={doc} />{' '}
          <Marked text={doc.titel || '(ohne Betreff)'} needles={needlesOf(result, 'betreff')} />
        </h2>
        <div class="acts">
          {actionsFor(doc).map((action) => (
            <button
              type="button"
              key={action.name}
              title={action.title}
              onClick={() => onAct(action.name, doc.key)}
            >
              <Icon name={action.icon} /> {action.label}
            </button>
          ))}
        </div>
        <dl>
          {doc.datum ? (
            <>
              <dt>{doc.art === 'aufgabe' ? 'Fällig' : 'Datum'}</dt>
              <dd>
                {formatLong(doc.datum)}
                {doc.ende ? ` bis ${formatLong(doc.ende)}` : ''}
                <span class="dates">
                  {fields
                    .filter((each) => each.key === 'datum')
                    .map((each) => (
                      <button
                        type="button"
                        class="link val"
                        key={each.piece}
                        title={`Mit ${each.piece} eingrenzen`}
                        onClick={() => onRefine(each.piece)}
                      >
                        {each.group}
                      </button>
                    ))}
                </span>
              </dd>
            </>
          ) : null}
          {[...byGroup].map(([group, list]) =>
            group === 'Tag' || group === 'Monat' || group === 'Jahr' ? null : (
              <>
                <dt key={`t${group}`}>{group}</dt>
                <dd key={`d${group}`}>
                  {list.map((each) => (
                    <button
                      type="button"
                      class="link val"
                      key={each.piece}
                      title={`Mit ${each.piece} eingrenzen`}
                      onClick={() => onRefine(each.piece)}
                    >
                      {each.key === 'von' && doc.wer && doc.wer !== each.value
                        ? `${doc.wer} <${each.value}>`
                        : each.key === 'konversation'
                          ? `${detail.threadCount} Mails zeigen`
                          : each.value}
                    </button>
                  ))}
                </dd>
              </>
            ),
          )}
          {doc.mailTitel ? (
            <>
              <dt>In der Mail</dt>
              <dd>{doc.mailTitel}</dd>
            </>
          ) : null}
        </dl>
      </header>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Markieren von Text ist keine Bedienung per Taste */}
      <div class={`body${view && !isPlain ? ' formatted' : ''}`} ref={body} onMouseUp={onMouseUp}>
        {view ? (
          <div class="mode">
            <span class="dim" title="Bilder und Schriften aus dem Netz werden nie geladen.">
              {isPlain ? 'Nur der Text' : 'Formatiert, ohne Inhalte aus dem Netz'}
            </span>
            <button
              type="button"
              class="link"
              title={
                isPlain
                  ? 'Zeigt die Mail so, wie der Absender sie gestaltet hat'
                  : 'Zeigt nur den Text, wie er im Verzeichnis steht'
              }
              onClick={() => setPlain(!isPlain)}
            >
              {isPlain ? 'Formatiert zeigen' : 'Nur Text zeigen'}
            </button>
          </div>
        ) : null}
        {view && !isPlain ? (
          <MailFrame
            view={view}
            needles={textNeedles}
            markColor={markColor}
            onPick={setPicked}
            onFirstMark={(top) => {
              if (body.current) body.current.scrollTop = Math.max(0, top - 80)
            }}
          />
        ) : detail.isFetching ? (
          <p class="dim">Der Text wird gerade von Thunderbird geholt …</p>
        ) : doc.verschl ? (
          <p class="dim">
            Diese Mail ist verschlüsselt. Im Verzeichnis stehen nur die Kopfzeilen; öffne sie, um
            sie zu lesen.
          </p>
        ) : detail.text ? (
          <Marked text={detail.text} needles={textNeedles} />
        ) : (
          <p class="dim">
            {doc.art === 'anhang' ? 'Diese Datei enthält keinen lesbaren Text.' : 'Kein Text.'}
          </p>
        )}
        {picked ? (
          <button
            type="button"
            class="pick main"
            style={{ left: `${Math.max(0, picked.x)}px`, top: `${picked.y}px` }}
            title="Das Markierte in die Suche übernehmen"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onRefine(quote(picked.text))
              setPicked(null)
              window.getSelection()?.removeAllRanges()
            }}
          >
            <Icon name="search" /> Danach suchen
          </button>
        ) : null}
      </div>
      {/* Die Anhänge stehen unten wie in Thunderbirds Nachrichtenfenster und rollen nicht mit */}
      {files.length ? (
        <footer class="files">
          <div class="sum">
            <Icon name="anhang" />
            {files.length === 1 ? '1 Anhang' : `${formatCount(files.length)} Anhänge`}
            {filesSize ? ` · ${formatSize(filesSize)}` : ''}
          </div>
          <div class="list">
            {files.map((file) => (
              <button
                type="button"
                class="file flat"
                key={file.part + file.n}
                title="Doppelklick öffnet den Anhang; mit Linus-Mail-Viewer über Thunderbird gelegt"
                onDblClick={() => openFile(file.part)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') openFile(file.part)
                }}
              >
                <Icon name="anhang" />
                <span class="cut">
                  <Marked text={file.n} needles={needlesOf(result, 'anhang')} />
                </span>
                <span class="dim">{formatSize(file.size)}</span>
              </button>
            ))}
          </div>
        </footer>
      ) : null}
    </aside>
  )
}
