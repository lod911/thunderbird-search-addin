// Die Leitung einer Seite zum Hintergrund. Reisst sie ab (der Hintergrund startet gerade neu),
// baut sie sich wieder auf und stellt die offenen Fragen noch einmal.
import { type CallName, type Calls, PORT_NAME, type Reply, type Request } from '../shared/protocol'

interface Port {
  postMessage(message: unknown): void
  onMessage: { addListener(listener: (message: unknown) => void): void }
  onDisconnect: { addListener(listener: () => void): void }
}

interface Runtime {
  connect(info: { name: string }): Port
  getManifest(): { version: string }
  getURL(path: string): string
}

interface Messenger {
  runtime: Runtime
  windows: { openDefaultBrowser(url: string): Promise<void> }
  tabs: {
    getCurrent(): Promise<{ id?: number } | undefined>
    remove(id: number): Promise<void>
  }
}

const messenger = (globalThis as unknown as { messenger: Messenger }).messenger

export const runtime = messenger.runtime

/** Öffnet eine Webadresse im Browser des Systems, nicht in Thunderbird */
export const openInBrowser = (url: string): void => {
  messenger.windows.openDefaultBrowser(url).catch((error: unknown) => {
    console.error('[Linus-Suche] Link', error)
  })
}

/** Schliesst den Tab, in dem diese Seite steht: der Tab «Einstellungen» nach «Schliessen» */
export const closeOwnTab = async (): Promise<void> => {
  const current = await messenger.tabs.getCurrent()
  if (current?.id !== undefined) await messenger.tabs.remove(current.id)
}

export type Push = Extract<Reply, { push: string }>

interface Waiting {
  request: Request
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

const RETRY_MS = 250

export class Client {
  private port: Port | null = null
  private next = 1
  private readonly waiting = new Map<number, Waiting>()
  private readonly listeners = new Set<(push: Push) => void>()

  constructor() {
    this.connect()
  }

  private connect(): void {
    const port = runtime.connect({ name: PORT_NAME })
    this.port = port
    port.onMessage.addListener((message) => {
      const reply = message as Reply
      if ('push' in reply) {
        for (const listener of this.listeners) listener(reply)
        return
      }
      const waiting = this.waiting.get(reply.id)
      if (!waiting) return
      this.waiting.delete(reply.id)
      if ('error' in reply) waiting.reject(new Error(reply.error))
      else waiting.resolve(reply.value)
    })
    port.onDisconnect.addListener(() => {
      this.port = null
      setTimeout(() => this.connect(), RETRY_MS)
    })
    for (const { request } of this.waiting.values()) port.postMessage(request)
  }

  call<Name extends CallName>(call: Name, input: Calls[Name][0]): Promise<Calls[Name][1]> {
    const request: Request = { id: this.next, call, input }
    this.next += 1
    return new Promise((resolve, reject) => {
      this.waiting.set(request.id, {
        request,
        resolve: resolve as (value: unknown) => void,
        reject,
      })
      this.port?.postMessage(request)
    })
  }

  onPush(listener: (push: Push) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
