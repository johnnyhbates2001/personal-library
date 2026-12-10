import { parseIsbn } from '../../shared/isbn'
import { asArray, asRecord, getJson, type ProviderContext } from './http'
import { cleanDescription, cleanPageCount, cleanText, normaliseLanguage, type NormalisedEdition } from './normalise'

/** Google's thumbnails come as http with a page-curl effect; ask for https, no curl. */
export function googleCoverUrl(imageLinks: unknown): string | null {
  const links = asRecord(imageLinks)
  const raw = links?.thumbnail ?? links?.smallThumbnail
  if (typeof raw !== 'string') return null
  try {
    const url = new URL(raw)
    url.protocol = 'https:'
    url.searchParams.delete('edge')
    return url.toString()
  } catch {
    return null
  }
}

/** Exported for tests. Returns null unless the volume really carries this ISBN:
 *  Google's `isbn:` search can return near-misses, and a wrong edition is worse
 *  than none. */
export function normaliseGoogleVolume(volume: Record<string, unknown>, isbn13: string): NormalisedEdition | null {
  const info = asRecord(volume.volumeInfo)
  const id = typeof volume.id === 'string' ? volume.id : null
  const title = cleanText(info?.title)
  if (!info || !id || !title) return null

  let isbn10: string | null = null
  let matches = false
  for (const raw of asArray(info.industryIdentifiers)) {
    const identifier = asRecord(raw)
    if (typeof identifier?.identifier !== 'string') continue
    const parsed = parseIsbn(identifier.identifier)
    if (!parsed.ok) continue
    if (parsed.isbn13 === isbn13) matches = true
    if (identifier.type === 'ISBN_10') isbn10 = parsed.isbn10
  }
  if (!matches) return null

  const authors = asArray(info.authors)
    .map((a) => cleanText(a, 200))
    .filter((a): a is string => !!a)
    .map((name) => ({ name, openLibraryId: null }))

  return {
    source: 'google',
    isbn13,
    isbn10,
    title,
    subtitle: cleanText(info.subtitle),
    authors,
    publisher: cleanText(info.publisher),
    publishedDate: cleanText(info.publishedDate, 40),
    pageCount: cleanPageCount(info.pageCount),
    description: cleanDescription(info.description),
    language: normaliseLanguage(info.language),
    editionName: null,
    physicalFormat: null,
    coverUrl: googleCoverUrl(info.imageLinks),
    openLibraryEditionId: null,
    openLibraryWorkId: null,
    workTitle: null,
    googleVolumeId: id,
  }
}

export async function lookupGoogleBooksIsbn(isbn13: string, ctx: ProviderContext): Promise<NormalisedEdition | null> {
  const params = new URLSearchParams({ q: `isbn:${isbn13}`, maxResults: '5', projection: 'full' })
  if (ctx.googleApiKey) params.set('key', ctx.googleApiKey)
  const data = asRecord(await getJson(`https://www.googleapis.com/books/v1/volumes?${params}`, ctx))
  for (const item of asArray(data?.items)) {
    const volume = asRecord(item)
    const edition = volume ? normaliseGoogleVolume(volume, isbn13) : null
    if (edition) return edition
  }
  return null
}
