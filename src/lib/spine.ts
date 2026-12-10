/**
 * Spine geometry and colour for the bookshelf view: plain functions, so they can be
 * tested without a browser.
 */

/** Pages assumed when a book's count is unknown: a middling novel. */
export const DEFAULT_PAGES = 300

/**
 * Thickness in CSS pixels, in proportion to the page count (about one pixel per 15
 * pages, like paper), within limits that keep a pamphlet tappable and a doorstop
 * from filling a row.
 */
export function spineWidth(pages: number | null): number {
  const p = pages && pages > 0 ? pages : DEFAULT_PAGES
  return Math.round(Math.min(60, Math.max(20, 12 + p / 15)))
}

/** Heights vary a little, as real books do; the same book is always the same height. */
export function spineHeight(seed: number): number {
  return 168 + (seed % 5) * 9
}

/**
 * The largest type size (9.5 to 13px, 11 on thin spines) at which the title fits the
 * room it has; past that it ends in an ellipsis. Assumes a little over half an em per letter, as this serif runs.
 */
export function titleSize(title: string, room: number, width: number): number {
  const max = width < 28 ? 11 : 13
  const fit = room / (Math.max(1, title.length) * 0.57)
  return Math.floor(Math.min(max, Math.max(9.5, fit)) * 2) / 2
}

/** The author's surname, as printed at the foot of a spine ("Tolkien"). */
export function surname(authors: string | null): string | null {
  const first = (authors ?? '').split(/,|&| and /)[0]?.trim()
  if (!first) return null
  const words = first.split(/\s+/)
  return words[words.length - 1]!.replace(/[^\p{L}'’-]/gu, '') || null
}

/** Open Library covers at their smallest size, read with CORS for their colour.
 *  The grid never shows this size, so the service worker can't hand back an
 *  unreadable (opaque) copy cached from an ordinary image. */
export function colourSourceUrl(coverUrl: string | null): string | null {
  if (!coverUrl) return null
  const m = /^https:\/\/covers\.openlibrary\.org\/b\/(id|isbn|olid)\/([^/]+)-[SML]\.jpg$/.exec(coverUrl)
  return m ? `https://covers.openlibrary.org/b/${m[1]}/${m[2]}-S.jpg` : null
}

export type Rgb = [number, number, number]

/**
 * The cover's main colour: pixels grouped into coarse buckets, the fullest bucket
 * averaged. Null when there's nothing to go on.
 */
export function dominantColour(rgba: ArrayLike<number>): Rgb | null {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>()
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3]! < 128) continue
    const r = rgba[i]!
    const g = rgba[i + 1]!
    const b = rgba[i + 2]!
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5)
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    bucket.n++
    bucket.r += r
    bucket.g += g
    bucket.b += b
    buckets.set(key, bucket)
  }
  let best: { n: number; r: number; g: number; b: number } | null = null
  for (const bucket of buckets.values()) if (!best || bucket.n > best.n) best = bucket
  return best ? [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)] : null
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

const CREAM: Rgb = [246, 239, 226]
const INK: Rgb = [31, 27, 22]
const hex = (c: Rgb) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`

/** A spine in the cover's colour, with lettering in cream or ink, whichever reads better
 *  (always at least 4.5:1). */
export function spineColours(colour: Rgb): { cloth: string; foil: string } {
  // Paper-white covers make glaring spines: give them a little age.
  const c: Rgb = luminance(colour) > 0.82 ? (colour.map((v, i) => Math.round(v * 0.88 + [216, 207, 191][i]! * 0.12)) as Rgb) : colour
  // Mid-tones read poorly either way: darken them until cream lettering does.
  let cloth = c
  while (Math.max(contrast(cloth, CREAM), contrast(cloth, INK)) < 4.5) cloth = cloth.map((v) => Math.round(v * 0.92)) as Rgb
  return { cloth: hex(cloth), foil: hex(contrast(cloth, CREAM) >= contrast(cloth, INK) ? CREAM : INK) }
}

/** Width of a surname in the small capitals at a spine's foot (9px, spaced). */
const nameLength = (name: string) => Math.round(name.length * 7.4) + 4

/**
 * How a spine's lettering shares its height. The title comes first: the author's
 * surname is printed only when the whole title still fits beside it at the smallest
 * size. `room` is the height between the head band and whatever sits at the foot.
 */
export function layoutSpine(title: string, name: string | null, room: number, width: number): { titleRoom: number; size: number; nameRoom: number } {
  const minTitle = Math.max(1, title.length) * 0.57 * 9.5
  const nameRoom = name ? nameLength(name) + 8 : 0
  const keepName = name !== null && room - nameRoom >= minTitle
  const titleRoom = keepName ? room - nameRoom : room
  return { titleRoom, size: titleSize(title, titleRoom, width), nameRoom: keepName ? nameRoom - 8 : 0 }
}
