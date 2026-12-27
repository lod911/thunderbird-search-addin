import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let removed: number[]
let currentTab: { id?: number } | undefined

beforeEach(() => {
  removed = []
  currentTab = { id: 7 }
  vi.resetModules()
  vi.stubGlobal('messenger', {
    runtime: {},
    windows: {},
    tabs: {
      getCurrent: async () => currentTab,
      remove: async (id: number) => void removed.push(id),
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('Die Seite schliesst ihren Tab', () => {
  it('den Tab, in dem sie steht', async () => {
    const { closeOwnTab } = await import('./client')
    await closeOwnTab()
    expect(removed).toEqual([7])
  })

  it('nichts, wenn sie in keinem Tab steht', async () => {
    currentTab = undefined
    const { closeOwnTab } = await import('./client')
    await closeOwnTab()
    expect(removed).toEqual([])
  })
})
