import { describe, expect, it } from 'vitest'
import { cleanIsbn, isbn10To13, isbn13To10, isValidIsbn10, isValidIsbn13, parseIsbn } from './isbn'

// Real ISBNs: The Hobbit (HarperCollins 2011 paperback) and Dune (Ace 1990).
const HOBBIT_13 = '9780261102217'
const HOBBIT_10 = '0261102214'
const DUNE_13 = '9780441172719'
const DUNE_10 = '0441172717'

describe('ISBN-13 validation', () => {
  it('accepts valid ISBN-13s', () => {
    expect(isValidIsbn13(HOBBIT_13)).toBe(true)
    expect(isValidIsbn13(DUNE_13)).toBe(true)
  })

  it('rejects a wrong check digit', () => {
    expect(isValidIsbn13('9780261102218')).toBe(false)
  })

  it('rejects the wrong length or non-digits', () => {
    expect(isValidIsbn13('978026110221')).toBe(false)
    expect(isValidIsbn13('97802611022X7')).toBe(false)
  })
})

describe('ISBN-10 validation', () => {
  it('accepts valid ISBN-10s, including an X check character', () => {
    expect(isValidIsbn10(HOBBIT_10)).toBe(true)
    expect(isValidIsbn10('080442957X')).toBe(true)
  })

  it('rejects a wrong check digit', () => {
    expect(isValidIsbn10('0261102215')).toBe(false)
  })

  it('only allows X in the last position', () => {
    expect(isValidIsbn10('08044295X7')).toBe(false)
  })
})

describe('conversion', () => {
  it('converts ISBN-10 to ISBN-13', () => {
    expect(isbn10To13(HOBBIT_10)).toBe(HOBBIT_13)
    expect(isbn10To13(DUNE_10)).toBe(DUNE_13)
    expect(isbn10To13('080442957X')).toBe('9780804429573')
  })

  it('converts 978 ISBN-13 back to ISBN-10', () => {
    expect(isbn13To10(HOBBIT_13)).toBe(HOBBIT_10)
    expect(isbn13To10('9780804429573')).toBe('080442957X')
  })

  it('has no ISBN-10 for 979 prefixes', () => {
    expect(isbn13To10('9791032305690')).toBeNull()
  })

  it('round-trips', () => {
    for (const isbn10 of [HOBBIT_10, DUNE_10, '080442957X']) {
      expect(isbn13To10(isbn10To13(isbn10))).toBe(isbn10)
    }
  })
})

describe('parseIsbn', () => {
  it('cleans hyphens, spaces and a lowercase x', () => {
    expect(cleanIsbn(' 978-0-261-10221-7 ')).toBe(HOBBIT_13)
    expect(cleanIsbn('0-8044-2957-x')).toBe('080442957X')
  })

  it('parses a hyphenated ISBN-13', () => {
    expect(parseIsbn('978-0-261-10221-7')).toEqual({ ok: true, isbn13: HOBBIT_13, isbn10: HOBBIT_10 })
  })

  it('parses an ISBN-10 into its ISBN-13', () => {
    expect(parseIsbn(DUNE_10)).toEqual({ ok: true, isbn13: DUNE_13, isbn10: DUNE_10 })
  })

  it('parses a 979 ISBN with no ISBN-10', () => {
    expect(parseIsbn('9791032305690')).toEqual({ ok: true, isbn13: '9791032305690', isbn10: null })
  })

  it('explains why input is rejected', () => {
    expect(parseIsbn('')).toEqual({ ok: false, reason: 'empty' })
    expect(parseIsbn('12345')).toEqual({ ok: false, reason: 'format' })
    expect(parseIsbn('9780261102218')).toEqual({ ok: false, reason: 'checksum' })
    expect(parseIsbn('0261102215')).toEqual({ ok: false, reason: 'checksum' })
  })

  it('recognises a valid EAN-13 that is not a book', () => {
    // A valid grocery-product EAN (check digit correct, but not a 978/979 "Bookland" code).
    expect(parseIsbn('5000159484695')).toEqual({ ok: false, reason: 'not_a_book' })
  })
})
