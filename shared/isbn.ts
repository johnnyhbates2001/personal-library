/**
 * ISBN handling shared by the scanner, the manual-entry form and the API.
 *
 * Folio stores every ISBN as a canonical ISBN-13 (digits only). ISBN-10s are
 * accepted on input and converted. An ISBN identifies an edition, never a work.
 */

/** Removes spaces and hyphens, uppercases the ISBN-10 check character "x". */
export function cleanIsbn(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase()
}

export function isValidIsbn13(isbn: string): boolean {
  if (!/^\d{13}$/.test(isbn)) return false
  return isbn13CheckDigit(isbn.slice(0, 12)) === isbn[12]
}

export function isValidIsbn10(isbn: string): boolean {
  if (!/^\d{9}[\dX]$/.test(isbn)) return false
  let sum = 0
  for (let i = 0; i < 10; i++) {
    const value = isbn[i] === 'X' ? 10 : Number(isbn[i])
    sum += value * (10 - i)
  }
  return sum % 11 === 0
}

/** Check digit for the first 12 digits of an ISBN-13 / EAN-13. */
export function isbn13CheckDigit(first12: string): string {
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3)
  return String((10 - (sum % 10)) % 10)
}

export function isbn10To13(isbn10: string): string {
  const core = '978' + isbn10.slice(0, 9)
  return core + isbn13CheckDigit(core)
}

/** ISBN-13s starting 978 have an ISBN-10 equivalent; 979 ones don't. */
export function isbn13To10(isbn13: string): string | null {
  if (!isbn13.startsWith('978')) return null
  const core = isbn13.slice(3, 12)
  let sum = 0
  for (let i = 0; i < 9; i++) sum += Number(core[i]) * (10 - i)
  const check = (11 - (sum % 11)) % 11
  return core + (check === 10 ? 'X' : String(check))
}

export type IsbnParseResult =
  | { ok: true; isbn13: string; isbn10: string | null }
  | { ok: false; reason: 'empty' | 'format' | 'checksum' | 'not_a_book' }

/**
 * Parses anything a person might type or a scanner might read: ISBN-13, ISBN-10,
 * with or without hyphens and spaces.
 */
export function parseIsbn(input: string): IsbnParseResult {
  const isbn = cleanIsbn(input)
  if (isbn.length === 0) return { ok: false, reason: 'empty' }

  if (isbn.length === 10) {
    if (!/^\d{9}[\dX]$/.test(isbn)) return { ok: false, reason: 'format' }
    if (!isValidIsbn10(isbn)) return { ok: false, reason: 'checksum' }
    return { ok: true, isbn13: isbn10To13(isbn), isbn10: isbn }
  }

  if (isbn.length === 13) {
    if (!/^\d{13}$/.test(isbn)) return { ok: false, reason: 'format' }
    if (!isValidIsbn13(isbn)) return { ok: false, reason: 'checksum' }
    // A valid EAN-13 outside the "Bookland" prefixes is a product barcode, not a book.
    if (!isbn.startsWith('978') && !isbn.startsWith('979')) return { ok: false, reason: 'not_a_book' }
    return { ok: true, isbn13: isbn, isbn10: isbn13To10(isbn) }
  }

  return { ok: false, reason: 'format' }
}
