// Das Protokoll des Abgleichs: was je Konto geschah und was nicht ging. Es liegt nur im Speicher
// und ist begrenzt; die Seite zeigt es, wenn der User auf den Stand des Abgleichs klickt.

export type LogLevel = 'info' | 'fehler'

export interface LogEntry {
  at: number
  /** Name des Kontos; leer: betrifft alle */
  account: string
  level: LogLevel
  text: string
}

export class SyncLog {
  private entries: LogEntry[] = []

  constructor(
    private readonly max = 400,
    private readonly now: () => number = Date.now,
  ) {}

  add(account: string, level: LogLevel, text: string): void {
    this.entries.push({ at: this.now(), account, level, text })
    if (this.entries.length > this.max) this.entries.splice(0, this.entries.length - this.max)
  }

  list(): LogEntry[] {
    return this.entries.slice()
  }
}

/** Wartet höchstens `ms` auf die Antwort; Thunderbird meldet eine hängende Verbindung nicht selbst */
export function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`keine Antwort nach ${ms / 1000} s`)), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}
