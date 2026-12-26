// Die Vorschau rechts: Kopf, Aktionen und der Text mit den Fundstellen. Jeder Wert im Kopf
// ist ein Knopf, der die Suche damit eingrenzt.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Needle } from '../core/fuzzy'
import { quote } from '../core/query'
import type { Doc } from '../core/types'
import type { ActionName, Detail, SearchResult } from '../shared/protocol'
import { ArtIcon, formatLong, formatSize, Icon, type IconName, Marked } from '../ui/parts'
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
  detail: Detail | null
  result: SearchResult | null
  query: string
  onRefine: (piece: string) => void
  onAct: (action: Action['name'], key: string) => void
}

const needlesOf = (result: SearchResult | null, ...keys: string[]): Needle[] =>
  result
    ? result.words.concat(
        ...result.criteria.filter(([key]) => keys.includes(key)).map(([, list]) => list),
      )
    : []

export function Preview({ detail, result, onRefine, onAct }: Props) {
  const body = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<{ text: string; x: number; y: number } | null>(null)
  const key = detail?.doc.key
  useEffect(() => {
    setPicked(null)
    if (body.current) body.current.scrollTop = 0
  }, [key])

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

  const onMouseUp = () => {
    const selection = window.getSelection()
    const text = selection?.toString().trim().replace(/\s+/g, ' ') ?? ''
    if (!selection || !text || text.length > 80 || !body.current?.contains(selection.anchorNode)) {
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
          {doc.dateien?.length ? (
            <>
              <dt>Anhänge</dt>
              <dd>
                {doc.dateien.map((file) => (
                  <span class="file" key={file.part + file.n}>
                    <Icon name="anhang" />{' '}
                    <Marked text={file.n} needles={needlesOf(result, 'anhang')} />{' '}
                    <span class="dim">{formatSize(file.size)}</span>
                  </span>
                ))}
              </dd>
            </>
          ) : null}
          {doc.mailTitel ? (
            <>
              <dt>In der Mail</dt>
              <dd>{doc.mailTitel}</dd>
            </>
          ) : null}
        </dl>
      </header>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Markieren von Text ist keine Bedienung per Taste */}
      <div class="body" ref={body} onMouseUp={onMouseUp}>
        {detail.isFetching ? (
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
    </aside>
  )
}
