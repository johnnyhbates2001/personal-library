/** Book counts bin into five steps of one hue (see --map-1…5 in index.css).
 *  Fixed bins, so a colour means the same number whoever's map you look at. */
export const BINS = [
  { min: 1, label: '1' },
  { min: 2, label: '2–4' },
  { min: 5, label: '5–9' },
  { min: 10, label: '10–24' },
  { min: 25, label: '25+' },
] as const

export function binOf(count: number): number {
  let bin = -1
  BINS.forEach((b, i) => {
    if (count >= b.min) bin = i
  })
  return bin
}

export const fillFor = (count: number) => (count > 0 ? `var(--map-${binOf(count) + 1})` : 'var(--map-empty)')
