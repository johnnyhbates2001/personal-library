import { useLayoutEffect, useRef, type RefObject } from 'react'
import { DUR, EASE, reducedMotion } from './motion'

/** Remembers where every book (`data-flip`) was, and when the list changes, glides each from there to its new place. */
export function useFlipOnChange(ref: RefObject<HTMLElement | null>, key: string) {
  const last = useRef<Map<string, { x: number; y: number }>>(new Map())
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    const now = new Map<string, { x: number; y: number }>()
    const items = root.querySelectorAll<HTMLElement>('[data-flip]')
    const moves: [HTMLElement, number, number][] = []
    const fresh: HTMLElement[] = []
    items.forEach((el) => {
      const r = el.getBoundingClientRect()
      const at = { x: r.left + window.scrollX, y: r.top + window.scrollY }
      now.set(el.dataset.flip!, at)
      if (r.bottom < -80 || r.top > window.innerHeight + 80) return
      const was = last.current.get(el.dataset.flip!)
      if (!was) fresh.push(el)
      else if (Math.abs(was.x - at.x) > 1 || Math.abs(was.y - at.y) > 1) moves.push([el, was.x - at.x, was.y - at.y])
    })
    if (last.current.size && !reducedMotion()) {
      for (const [el, dx, dy] of moves) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: DUR.long, easing: EASE.nav })
      fresh.slice(0, 12).forEach((el, i) =>
        el.animate([{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: DUR.base, delay: 60 + i * 25, easing: EASE.out, fill: 'backwards' }),
      )
    }
    last.current = now
  }, [ref, key])
}

