import { describe, expect, it } from 'vitest'
import { type Activity, IDLE_MS, paceOf, restAfter } from './pace'

const quiet: Activity = { busy: [], idleMs: 0 }
const fetching: Activity = { busy: ['a1'], idleMs: 0 }
const DEFAULTS = { indexFetching: 'wait', indexQuiet: 'throttle' } as const

describe('Während Thunderbird abholt (R4)', () => {
  it('«Nur warten» hält jedes Konto an, auch die schon abgeholten', () => {
    expect(paceOf(DEFAULTS, fetching, 'a1')).toBe('fetching')
    expect(paceOf(DEFAULTS, fetching, 'a2')).toBe('fetching')
  })

  it('«Nur drosseln» liest in jedem Konto langsam mit', () => {
    const settings = { ...DEFAULTS, indexFetching: 'throttle' } as const
    expect(paceOf(settings, fetching, 'a1')).toBe('slow')
    expect(paceOf(settings, fetching, 'a2')).toBe('slow')
  })

  it('«Warten und drosseln» hält nur das Konto an, bei dem Thunderbird abholt', () => {
    const settings = { ...DEFAULTS, indexFetching: 'both' } as const
    expect(paceOf(settings, fetching, 'a1')).toBe('fetching')
    expect(paceOf(settings, fetching, 'a2')).toBe('slow')
  })
})

describe('Wenn Thunderbird ruhig ist (R5)', () => {
  const resting: Activity = { busy: [], idleMs: IDLE_MS }

  it('«Nur drosseln» liest sofort, langsam, gleich ob der User arbeitet', () => {
    expect(paceOf(DEFAULTS, quiet, 'a1')).toBe('slow')
    expect(paceOf(DEFAULTS, resting, 'a1')).toBe('slow')
  })

  it('«Nur warten» wartet auf eine Pause des Users und liest dann mit vollem Tempo', () => {
    const settings = { ...DEFAULTS, indexQuiet: 'wait' } as const
    expect(paceOf(settings, quiet, 'a1')).toBe('user')
    expect(paceOf(settings, resting, 'a1')).toBe('fast')
  })

  it('«Warten und drosseln» wartet auf eine Pause und liest dann langsam', () => {
    const settings = { ...DEFAULTS, indexQuiet: 'both' } as const
    expect(paceOf(settings, quiet, 'a1')).toBe('user')
    expect(paceOf(settings, resting, 'a1')).toBe('slow')
  })

  it('meldet das System keine Pausen, wartet niemand ewig darauf', () => {
    const settings = { ...DEFAULTS, indexQuiet: 'wait' } as const
    expect(paceOf(settings, { busy: [], idleMs: null }, 'a1')).toBe('fast')
  })
})

describe('Mails, die nur auf dem Server liegen (R6)', () => {
  it('warten in jeder Einstellung, bis Thunderbird fertig ist', () => {
    const settings = { ...DEFAULTS, indexFetching: 'throttle' } as const
    expect(paceOf(settings, fetching, 'a2', true)).toBe('fetching')
  })

  it('kommen nie mit vollem Tempo', () => {
    const settings = { ...DEFAULTS, indexQuiet: 'wait' } as const
    expect(paceOf(settings, { busy: [], idleMs: IDLE_MS }, 'a1', true)).toBe('slow')
  })
})

describe('Pause nach einem Schritt', () => {
  it('dauert dreimal so lange wie der Schritt, in Grenzen', () => {
    expect(restAfter(100)).toBe(300)
    expect(restAfter(0)).toBe(50)
    expect(restAfter(60_000)).toBe(1500)
  })
})
