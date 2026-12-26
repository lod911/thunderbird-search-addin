import { render } from 'preact'
import { describe, expect, it } from 'vitest'
import '../ui/base.css'
import './search.css'
import { Chips } from './Narrow'

function show(query: string) {
  document.body.replaceChildren()
  const host = document.createElement('div')
  document.body.append(host)
  const asked: string[] = []
  render(<Chips query={query} result={null} onQuery={(next) => asked.push(next)} />, host)
  const chips = [...host.querySelectorAll<HTMLElement>('.chip')]
  return { host, chips, asked }
}

const click = (element: Element | undefined, keys: MouseEventInit = {}) =>
  element?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...keys }))

describe('Schalter unter dem Suchfeld', () => {
  it('Strg+Klick kehrt ein Kriterium um, ein zweiter kehrt es zurück', () => {
    const first = show('albanien von:mira')
    click(first.chips[0], { ctrlKey: true })
    expect(first.asked).toEqual(['albanien nicht von:mira'])

    const second = show('albanien nicht von:mira')
    click(second.chips[0], { ctrlKey: true })
    expect(second.asked).toEqual(['albanien von:mira'])
  })

  it('zeigt ein ausschliessendes Kriterium mit «nicht» davor und in eigener Farbe', () => {
    const { chips } = show('von:mira nicht art:termin')
    const [plain, not] = chips
    expect(plain?.classList.contains('not')).toBe(false)
    expect(not?.classList.contains('not')).toBe(true)
    expect(not?.querySelector('.what')?.textContent).toBe('nicht Art: termin')
    expect(plain?.querySelector('.what')?.textContent).toBe('Von: mira')
    expect(getComputedStyle(not as HTMLElement).borderTopColor).not.toBe(
      getComputedStyle(plain as HTMLElement).borderTopColor,
    )
    expect(not?.getAttribute('title')).toContain('Strg+Klick')
  })

  it('der Knopf im Schalter kehrt auch ohne Maus um', () => {
    const { chips, asked } = show('von:mira')
    const button = chips[0]?.querySelector<HTMLButtonElement>('button.neg')
    expect(button?.getAttribute('aria-pressed')).toBe('false')
    click(button ?? undefined)
    expect(asked).toEqual(['nicht von:mira'])
  })

  it('ein ausschliessendes Suchwort steht als Schalter da und lässt sich entfernen', () => {
    const { chips, asked } = show('offerte nicht rechnung')
    expect(chips).toHaveLength(1)
    expect(chips[0]?.classList.contains('not')).toBe(true)
    expect(chips[0]?.querySelector('.what')?.textContent).toBe('nicht rechnung')
    click(chips[0]?.querySelector('button.x') ?? undefined)
    expect(asked).toEqual(['offerte '])
  })

  it('Umschalt+Klick schaltet ein ausschliessendes Kriterium aus; es bleibt ausschliessend', () => {
    const on = show('nicht von:mira')
    click(on.chips[0], { shiftKey: true })
    expect(on.asked).toEqual(['#nicht von:mira'])

    const off = show('#nicht von:mira')
    expect(off.chips[0]?.classList.contains('off')).toBe(true)
    expect(off.chips[0]?.classList.contains('not')).toBe(true)
    click(off.chips[0], { shiftKey: true })
    expect(off.asked).toEqual(['nicht von:mira'])
  })
})
