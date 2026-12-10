import type { Edition, ReadingStatus } from '../../shared/api'

export const STATUS_LABEL: Record<ReadingStatus, string> = {
  unread: 'Unread',
  reading: 'Reading',
  read: 'Read',
}

let languageNames: Intl.DisplayNames | null = null
export function languageName(code: string | null): string | null {
  if (!code) return null
  try {
    languageNames ??= new Intl.DisplayNames(['en'], { type: 'language' })
    return languageNames.of(code) ?? code
  } catch {
    return code
  }
}

/** "1999" from "1999", "September 1999" or "1999-09-21". */
export function yearOf(date: string | null): string | null {
  return date?.match(/\b(1[5-9]|20)\d{2}\b/)?.[0] ?? null
}

/** A compact line that tells editions apart: "Paperback · HarperCollins · 1999". */
export function editionLine(edition: Pick<Edition, 'physicalFormat' | 'publisher' | 'publishedDate' | 'editionName'>): string {
  return [edition.editionName, edition.physicalFormat, edition.publisher, yearOf(edition.publishedDate)].filter(Boolean).join(' · ')
}

/** Open Library covers come in S/M/L; grids only need M. */
export function coverAtSize(url: string | null, size: 'M' | 'L'): string | null {
  if (!url) return null
  return url.replace(/-(S|M|L)\.jpg$/, `-${size}.jpg`)
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export function initials(name: string): string {
  return name.trim().charAt(0).toUpperCase() || '?'
}

/** "today", "3 days", "2 weeks", "5 months": how long since a moment. */
export function timeSince(ms: number, now = Date.now()): string {
  const days = Math.floor((now - ms) / 86_400_000)
  if (days < 1) return 'today'
  if (days < 14) return `${days} day${days === 1 ? '' : 's'}`
  if (days < 61) return `${Math.floor(days / 7)} weeks`
  const months = Math.floor(days / 30.44)
  if (months < 24) return `${months} months`
  return `${Math.floor(days / 365.25)} years`
}

/** 9780441478125 → 978 0 441 47812 5: grouped loosely, so it is easy to check against the book. */
export function formatIsbn(isbn: string): string {
  return /^\d{13}$/.test(isbn) ? `${isbn.slice(0, 3)} ${isbn.slice(3, 4)} ${isbn.slice(4, 7)} ${isbn.slice(7, 12)} ${isbn.slice(12)}` : isbn
}
