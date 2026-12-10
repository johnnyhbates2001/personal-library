import { describe, expect, it } from 'vitest'
import { colourSourceUrl, contrast, dominantColour, layoutSpine, spineColours, spineWidth, surname, titleSize, type Rgb } from './spine'

describe('spines', () => {
  it('are as thick as their page count, within limits', () => {
    expect(spineWidth(150)).toBe(22)
    expect(spineWidth(300)).toBe(32)
    expect(spineWidth(600)).toBe(52)
    // Twice the pages, clearly thicker.
    expect(spineWidth(600) / spineWidth(300)).toBeGreaterThan(1.5)
    expect(spineWidth(40)).toBe(20)
    expect(spineWidth(2000)).toBe(60)
    expect(spineWidth(null)).toBe(spineWidth(300))
  })

  it('shrink long titles to fit, down to a readable size', () => {
    expect(titleSize('Emma', 120, 40)).toBe(13)
    expect(titleSize('The Name of the Wind', 130, 40)).toBe(11)
    expect(titleSize('A Very Long Title That Will Never Fit On Any Spine', 100, 40)).toBe(9.5)
    expect(titleSize('Emma', 120, 24)).toBe(11)
  })

  it('print the first author’s surname', () => {
    expect(surname('J.R.R. Tolkien')).toBe('Tolkien')
    expect(surname('Ursula K. Le Guin, Someone Else')).toBe('Guin')
    expect(surname(null)).toBeNull()
  })

  it('read colour only from small Open Library covers', () => {
    expect(colourSourceUrl('https://covers.openlibrary.org/b/id/123-L.jpg')).toBe('https://covers.openlibrary.org/b/id/123-S.jpg')
    expect(colourSourceUrl('https://covers.openlibrary.org/b/isbn/9780141439518-M.jpg')).toBe('https://covers.openlibrary.org/b/isbn/9780141439518-S.jpg')
    expect(colourSourceUrl('https://books.google.com/books/content?id=x')).toBeNull()
    expect(colourSourceUrl(null)).toBeNull()
  })

  it('take the main colour of a cover, with legible lettering', () => {
    const px = (c: Rgb, n: number) => Array.from({ length: n }, () => [...c, 255]).flat()
    const navy: Rgb = [30, 40, 90]
    expect(dominantColour([...px(navy, 30), ...px([250, 250, 250], 10), ...px([200, 30, 30], 5)])).toEqual(navy)
    expect(dominantColour([])).toBeNull()

    for (const c of [navy, [250, 248, 240], [230, 190, 40], [120, 120, 120]] as Rgb[]) {
      const { cloth, foil } = spineColours(c)
      const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb
      expect(contrast(rgb(cloth), rgb(foil))).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('spine lettering', () => {
  it('prints the surname only when the whole title still fits', () => {
    const short = layoutSpine('Emma', 'Austen', 140, 40)
    expect(short.nameRoom).toBeGreaterThan(0)
    expect(short.size).toBe(13)
    const long = layoutSpine('The Name of the Wind', 'Rothfuss', 130, 40)
    expect(long.nameRoom).toBe(0)
    expect(long.titleRoom).toBe(130)
    // The title fits in full at its size.
    expect('The Name of the Wind'.length * 0.57 * long.size).toBeLessThanOrEqual(long.titleRoom)
    expect(layoutSpine('Emma', null, 140, 40).nameRoom).toBe(0)
  })
})
