/**
 * The one shape every metadata provider's response is converted into before Folio
 * stores it. Providers fill what they know and leave the rest null; nothing is
 * invented.
 */
export interface NormalisedAuthor {
  name: string
  openLibraryId: string | null
}

export interface NormalisedEdition {
  source: 'openlibrary' | 'google'
  isbn13: string | null
  isbn10: string | null
  title: string
  subtitle: string | null
  authors: NormalisedAuthor[]
  publisher: string | null
  publishedDate: string | null
  pageCount: number | null
  description: string | null
  /** ISO 639-1 where known ("en"), otherwise the provider's code. */
  language: string | null
  editionName: string | null
  physicalFormat: string | null
  coverUrl: string | null
  openLibraryEditionId: string | null
  openLibraryWorkId: string | null
  workTitle: string | null
  googleVolumeId: string | null
  /** The work's Open Library subjects, as given (used for recommendations). */
  subjects?: string[]
  /** A series named by the source (e.g. a Goodreads title), used until Wikidata says otherwise. */
  series?: string | null
  seriesNumber?: string | null
}

const MAX_DESCRIPTION = 6000
const MAX_TEXT = 500

/** Trims, collapses whitespace, and returns null for empty or non-string values. */
export function cleanText(value: unknown, max = MAX_TEXT): string | null {
  if (typeof value !== 'string') return null
  const text = value.replace(/\s+/g, ' ').trim()
  if (!text) return null
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text
}

/** Descriptions keep paragraph breaks but lose any HTML (Google sends some). */
export function cleanDescription(value: unknown): string | null {
  const raw =
    typeof value === 'string'
      ? value
      : value && typeof value === 'object' && 'value' in value
        ? (value as { value: unknown }).value
        : null
  if (typeof raw !== 'string') return null
  const text = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (!text) return null
  return text.length > MAX_DESCRIPTION ? text.slice(0, MAX_DESCRIPTION - 1).trimEnd() + '…' : text
}

export function cleanPageCount(value: unknown): number | null {
  const n = typeof value === 'string' ? Number.parseInt(value, 10) : value
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n < 50_000 ? n : null
}

// MARC 21 codes (Open Library) to ISO 639-1 (Google, and what Intl.DisplayNames wants).
const MARC_TO_ISO: Record<string, string> = {
  eng: 'en', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', spa: 'es', ita: 'it', por: 'pt',
  dut: 'nl', nld: 'nl', swe: 'sv', nor: 'no', dan: 'da', fin: 'fi', ice: 'is', isl: 'is',
  pol: 'pl', cze: 'cs', ces: 'cs', hun: 'hu', rus: 'ru', ukr: 'uk', gre: 'el', ell: 'el',
  tur: 'tr', ara: 'ar', heb: 'he', hin: 'hi', jpn: 'ja', chi: 'zh', zho: 'zh', kor: 'ko',
  wel: 'cy', cym: 'cy', gle: 'ga', lat: 'la',
}

export function normaliseLanguage(code: unknown): string | null {
  if (typeof code !== 'string') return null
  const c = code.trim().toLowerCase().replace(/^\/languages\//, '')
  if (!c) return null
  if (MARC_TO_ISO[c]) return MARC_TO_ISO[c]
  return /^[a-z]{2,3}(-[a-z0-9]+)?$/.test(c) ? c : null
}

const NAME_SUFFIXES = new Set(['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv'])
const SURNAME_PARTICLES = new Set(['le', 'la', 'de', 'du', 'da', 'di', 'del', 'della', 'der', 'van', 'von', 'ten', 'ter', 'st.'])

/**
 * Surname-first sort key from a display string of authors (first author only):
 * "J. R. R. Tolkien, Christopher Tolkien" gives "tolkien, j. r. r.",
 * "Ursula K. Le Guin" gives "le guin, ursula k.", "Homer" gives "homer".
 */
export function authorSortKey(authorsText: string | null): string | null {
  const first = authorsText?.split(/\s*[,;&]\s*|\s+and\s+/i)[0]?.trim()
  if (!first) return null
  const parts = first.split(/\s+/)
  while (parts.length > 1 && NAME_SUFFIXES.has(parts[parts.length - 1].toLowerCase())) parts.pop()
  if (parts.length === 1) return parts[0].toLowerCase()
  let surnameStart = parts.length - 1
  while (surnameStart > 1 && SURNAME_PARTICLES.has(parts[surnameStart - 1].toLowerCase())) surnameStart--
  const surname = parts.slice(surnameStart).join(' ')
  const given = parts.slice(0, surnameStart).join(' ')
  return `${surname}, ${given}`.toLowerCase()
}

export function joinAuthors(authors: NormalisedAuthor[]): string | null {
  const names = authors.map((a) => a.name).filter(Boolean)
  return names.length ? names.join(', ') : null
}

/** Fill gaps in a primary record from a secondary one for the SAME edition (same
 *  ISBN). Never replaces a value the primary provider supplied. */
export function fillGaps(primary: NormalisedEdition, secondary: NormalisedEdition): NormalisedEdition {
  return {
    ...primary,
    isbn10: primary.isbn10 ?? secondary.isbn10,
    subtitle: primary.subtitle ?? secondary.subtitle,
    authors: primary.authors.length ? primary.authors : secondary.authors,
    publisher: primary.publisher ?? secondary.publisher,
    publishedDate: primary.publishedDate ?? secondary.publishedDate,
    pageCount: primary.pageCount ?? secondary.pageCount,
    description: primary.description ?? secondary.description,
    language: primary.language ?? secondary.language,
    coverUrl: primary.coverUrl ?? secondary.coverUrl,
    googleVolumeId: primary.googleVolumeId ?? secondary.googleVolumeId,
  }
}
