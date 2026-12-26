import { describe, expect, it, vi } from 'vitest'
import type { Doc } from '../core/types'
import type { Indexer } from './indexer'
import { loadMailView, MAX_IMAGE_BYTES } from './mail-view'
import type { Tb, TbPart } from './tb'

const mail = { key: 'm:1', art: 'mail' } as Doc
const file = { key: 'a:1', art: 'anhang' } as Doc

const html = { contentType: 'text/html', body: '<p>Hallo <img src="cid:logo@firma"></p>' }
const logo = {
  contentType: 'image/png',
  name: 'logo.png',
  partName: '1.2',
  headers: { 'content-id': ['<logo@firma>'] },
}

function setup(full: TbPart, bytes = new Uint8Array([137, 80, 78, 71])) {
  const getAttachmentFile = vi.fn(async () => new File([bytes], 'logo.png', { type: 'image/png' }))
  const tb = { messages: { getFull: async () => full, getAttachmentFile } } as unknown as Tb
  const indexer = {
    index: { get: (key: string) => ({ doc: [mail, file].find((doc) => doc.key === key) }) },
    messageId: async (key: string) => (key === 'm:1' ? 42 : null),
  } as unknown as Indexer
  return { tb, indexer, getAttachmentFile }
}

describe('loadMailView: was die Vorschau zum formatierten Zeigen braucht', () => {
  it('liefert das HTML und die Bilder der Mail als eingebettete Daten', async () => {
    const { tb, indexer, getAttachmentFile } = setup({ parts: [html, logo] })
    const view = await loadMailView(tb, indexer, 'm:1')
    expect(view?.html).toBe(html.body)
    expect(view?.images).toEqual({ 'logo@firma': 'data:image/png;base64,iVBORw==' })
    expect(getAttachmentFile).toHaveBeenCalledWith(42, '1.2')
  })

  it('gibt nichts zurück für reine Text-Mails, Anhänge und unbekannte Einträge', async () => {
    const plain = setup({ parts: [{ contentType: 'text/plain', body: 'Hallo' }] })
    expect(await loadMailView(plain.tb, plain.indexer, 'm:1')).toBeNull()
    const { tb, indexer } = setup({ parts: [html] })
    expect(await loadMailView(tb, indexer, 'a:1')).toBeNull()
    expect(await loadMailView(tb, indexer, 'gibt-es-nicht')).toBeNull()
  })

  it('lässt ein übergrosses Bild weg, statt die Vorschau aufzuhalten', async () => {
    const { tb, indexer } = setup({ parts: [html, logo] }, new Uint8Array(MAX_IMAGE_BYTES + 1))
    const view = await loadMailView(tb, indexer, 'm:1')
    expect(view?.html).toBe(html.body)
    expect(view?.images).toEqual({})
  })

  it('zeigt die Mail auch, wenn sich ein Bild nicht holen lässt', async () => {
    const { tb, indexer, getAttachmentFile } = setup({ parts: [html, logo] })
    getAttachmentFile.mockRejectedValue(new Error('weg'))
    expect((await loadMailView(tb, indexer, 'm:1'))?.images).toEqual({})
  })
})
