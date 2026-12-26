// Das Suchverzeichnis auf der Platte: Kopfdaten und Fliesstext getrennt in IndexedDB. Die
// Kopfdaten sind beim Start schnell geladen; der Text folgt in Stücken.
import type { Doc } from '../core/types'

const NAME = 'linus-suche'
const DOCS = 'docs'
const TEXTS = 'texts'
const DOC_CHUNK = 4000
const TEXT_CHUNK = 500

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const finished = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })

export class Store {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(name = NAME): Promise<Store> {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(DOCS)) db.createObjectStore(DOCS, { keyPath: 'key' })
      if (!db.objectStoreNames.contains(TEXTS)) db.createObjectStore(TEXTS)
    }
    return new Store(await done(request))
  }

  /** Alle Kopfdaten, in Stücken */
  async eachDocs(take: (docs: Doc[]) => void): Promise<void> {
    let last: string | null = null
    for (;;) {
      const range = last === null ? null : IDBKeyRange.lowerBound(last, true)
      const store = this.db.transaction(DOCS).objectStore(DOCS)
      const docs = (await done(store.getAll(range, DOC_CHUNK))) as Doc[]
      if (!docs.length) return
      take(docs)
      last = docs.at(-1)?.key ?? null
      if (docs.length < DOC_CHUNK) return
    }
  }

  /** Aller Fliesstext, in Stücken */
  async eachTexts(take: (keys: string[], texts: string[]) => void | Promise<void>): Promise<void> {
    let last: string | null = null
    for (;;) {
      const range = last === null ? null : IDBKeyRange.lowerBound(last, true)
      const store = this.db.transaction(TEXTS).objectStore(TEXTS)
      const keysRequest = store.getAllKeys(range, TEXT_CHUNK)
      const texts = (await done(store.getAll(range, TEXT_CHUNK))) as string[]
      const keys = keysRequest.result as string[]
      if (!keys.length) return
      await take(keys, texts)
      last = keys.at(-1) ?? null
      if (keys.length < TEXT_CHUNK) return
    }
  }

  async texts(keys: readonly string[]): Promise<(string | undefined)[]> {
    if (!keys.length) return []
    const store = this.db.transaction(TEXTS).objectStore(TEXTS)
    return Promise.all(keys.map((key) => done(store.get(key)) as Promise<string | undefined>))
  }

  async text(key: string): Promise<string | undefined> {
    return (await this.texts([key]))[0]
  }

  /** Schreibt und löscht in einem Zug */
  async write(changes: {
    docs?: readonly Doc[]
    texts?: readonly [string, string][]
    removed?: readonly string[]
  }): Promise<void> {
    const transaction = this.db.transaction([DOCS, TEXTS], 'readwrite')
    const docs = transaction.objectStore(DOCS)
    const texts = transaction.objectStore(TEXTS)
    for (const doc of changes.docs ?? []) docs.put(doc)
    for (const [key, text] of changes.texts ?? []) texts.put(text, key)
    for (const key of changes.removed ?? []) {
      docs.delete(key)
      texts.delete(key)
    }
    await finished(transaction)
  }

  async clear(): Promise<void> {
    const transaction = this.db.transaction([DOCS, TEXTS], 'readwrite')
    transaction.objectStore(DOCS).clear()
    transaction.objectStore(TEXTS).clear()
    await finished(transaction)
  }
}
