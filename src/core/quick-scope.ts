// «Direkt suchen» beginnt in dem Bereich, in dem der User steht: bei den Mails in Mails, im
// Kalender in Terminen. Der Bereich steht sichtbar neben der Eingabe und lässt sich wegnehmen.

export type QuickArea = 'mail' | 'calendar' | 'tasks' | 'addressbook'

export interface QuickScope {
  area: QuickArea
  /** So heisst der Bereich beim User, etwa «Linus-Kalender» */
  label: string
}

const AREAS: Record<QuickArea, { label: string; criterion: string }> = {
  mail: { label: 'Mail', criterion: 'art:mail,anhang' },
  calendar: { label: 'Kalender', criterion: 'art:termin' },
  tasks: { label: 'Aufgaben', criterion: 'art:aufgabe' },
  addressbook: { label: 'Adressbuch', criterion: 'art:kontakt' },
}

const isArea = (value: string | null): value is QuickArea => value !== null && value in AREAS

/** @returns `null`: kein Bereich, es wird überall gesucht */
export function quickScope(params: URLSearchParams): QuickScope | null {
  const area = params.get('in')
  if (!isArea(area)) return null
  return { area, label: params.get('label')?.trim() || AREAS[area].label }
}

export const quickTitle = (scope: QuickScope | null): string =>
  scope ? `Direkt suchen in ${scope.label}` : 'Direkt suchen überall'

/** Die Eingabe mit dem Bereich davor; nennt der User selbst eine Art, gilt seine */
export function quickQuery(scope: QuickScope | null, text: string): string {
  if (!scope || !text.trim() || /(^|\s)-?art:/i.test(text)) return text
  return `${AREAS[scope.area].criterion} ${text}`
}
