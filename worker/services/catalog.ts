import type { BookDetail, EditionCandidate, HouseholdPresence, LookupResponse, ManualBookRequest, WishlistResponse, WorkDetail, WorkSearchResult } from '../../shared/api'
import { parseIsbn } from '../../shared/isbn'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { authorStatements, clearMiss, findEditionIdBy, getEditionForHousehold, isRecentMiss, recordMiss, saveEdition } from '../db/editions'
import { badRequest, HttpError, notFound } from '../lib/http'
import { newId } from '../lib/ids'
import { enforceRateLimit } from '../lib/rateLimit'
import { cached as edgeCached } from '../lib/edgeCache'
import { getHouseholdPresence } from '../db/library'
import { ProviderError, type ProviderContext } from '../providers/http'
import {
  getOpenLibraryEdition,
  getOpenLibraryWork,
  getOpenLibraryWorkWithAuthors,
  rankEditions,
  typicalEdition,
  listOpenLibraryWorkEditions,
  lookupOpenLibraryIsbn,
  searchOpenLibraryWorks,
  type SearchField,
} from '../providers/openLibrary'
import { lookupGoogleBooksIsbn } from '../providers/googleBooks'
import { addToWishlist } from './wishlist'
import { getBookDetail } from './library'
import { fillGaps, type NormalisedEdition } from '../providers/normalise'

const unavailable = () =>
  new HttpError(503, 'provider_unavailable', 'Book details aren’t available right now. Check your connection, or add the book by hand.')

export function providerContext(env: Env): ProviderContext {
  const contact = env.OPENLIBRARY_CONTACT ? `; ${env.OPENLIBRARY_CONTACT}` : ''
  return {
    userAgent: `Folio/${env.APP_VERSION} (personal library app${contact})`,
    googleApiKey: env.GOOGLE_BOOKS_API_KEY,
  }
}

async function lookupLimit(env: Env, user: SessionUser) {
  // Generous for scanning a whole shelf, but stops a runaway loop hammering providers.
  await enforceRateLimit(env, `lookup:${user.id}`, 150, 10 * 60, 'That’s a lot of lookups at once. Give it a minute and try again.')
}

async function buildLookupResponse(env: Env, user: SessionUser, editionId: string): Promise<LookupResponse> {
  const view = await getEditionForHousehold(env.DB, user.householdId, editionId)
  if (!view) throw notFound()
  const presence: HouseholdPresence = await getHouseholdPresence(env.DB, user, editionId)
  return { edition: view.edition, presence }
}

/**
 * Asks the providers about an ISBN. Open Library is the primary source.
 *
 * With a Google Books API key, both are asked at once and Google fills gaps for the
 * same ISBN (descriptions, page counts). Without a key, Google's shared anonymous
 * quota is usually exhausted, so it's only tried when Open Library has no record.
 *
 * Returns null if nobody knows the ISBN. Throws ProviderError only when the
 * answer is unknown because providers couldn't be reached.
 */
export async function fetchFromProviders(isbn13: string, ctx: ProviderContext): Promise<NormalisedEdition | null> {
  if (!ctx.googleApiKey) {
    let ol: NormalisedEdition | null
    try {
      ol = await lookupOpenLibraryIsbn(isbn13, ctx)
    } catch (error) {
      // Open Library is down: Google is the only hope, but a miss proves nothing.
      const gb = await lookupGoogleBooksIsbn(isbn13, ctx).catch(() => null)
      if (gb) return gb
      throw error instanceof ProviderError ? error : new ProviderError('Open Library failed', { cause: error })
    }
    if (ol) return ol
    try {
      return await lookupGoogleBooksIsbn(isbn13, ctx)
    } catch {
      return null // Open Library answered "no such book"; Google couldn't add anything.
    }
  }

  const [openLibrary, google] = await Promise.allSettled([lookupOpenLibraryIsbn(isbn13, ctx), lookupGoogleBooksIsbn(isbn13, ctx)])
  const ol = openLibrary.status === 'fulfilled' ? openLibrary.value : null
  const gb = google.status === 'fulfilled' ? google.value : null
  if (ol && gb) return fillGaps(ol, gb)
  if (ol || gb) return ol ?? gb
  if (openLibrary.status === 'rejected' && google.status === 'rejected') {
    throw new ProviderError('All providers failed', { cause: openLibrary.reason })
  }
  // One answered "not found" and the other failed: if Open Library is down we
  // can't be sure, so don't record a miss.
  if (openLibrary.status === 'rejected') throw new ProviderError('Open Library failed', { cause: openLibrary.reason })
  return null
}

export async function lookupIsbn(env: Env, user: SessionUser, rawIsbn: string): Promise<LookupResponse> {
  const parsed = parseIsbn(rawIsbn)
  if (!parsed.ok) {
    throw new HttpError(
      400,
      'invalid_request',
      parsed.reason === 'not_a_book' ? 'That barcode isn’t a book’s ISBN.' : 'That doesn’t look like a valid ISBN.',
      { reason: parsed.reason },
    )
  }
  const { isbn13 } = parsed

  // Already known? Then no external call at all.
  const known = await findEditionIdBy(env.DB, { isbn13 })
  if (known) return buildLookupResponse(env, user, known)

  if (await isRecentMiss(env.DB, isbn13)) throw notFound('We couldn’t find that book. You can add it by hand.')

  await lookupLimit(env, user)
  let found: NormalisedEdition | null
  try {
    found = await fetchFromProviders(isbn13, providerContext(env))
  } catch (error) {
    if (error instanceof ProviderError) {
      console.warn('ISBN lookup failed', isbn13, error.message)
      throw unavailable()
    }
    throw error
  }
  if (!found) {
    await recordMiss(env.DB, isbn13)
    throw notFound('We couldn’t find that book. You can add it by hand.')
  }

  // A provider might know the edition under a different ISBN form; trust the scan.
  const editionId = await saveEdition(env.DB, { ...found, isbn13, isbn10: found.isbn10 ?? parsed.isbn10 })
  return buildLookupResponse(env, user, editionId)
}

/** Brings an edition picked from search results into Folio. */
export async function importOpenLibraryEdition(env: Env, user: SessionUser, olEditionId: string): Promise<LookupResponse> {
  const known = await findEditionIdBy(env.DB, { openLibraryEditionId: olEditionId })
  if (known) return buildLookupResponse(env, user, known)

  await lookupLimit(env, user)
  let found: NormalisedEdition | null
  try {
    found = await getOpenLibraryEdition(olEditionId, providerContext(env))
  } catch (error) {
    if (error instanceof ProviderError) throw unavailable()
    throw error
  }
  if (!found) throw notFound('We couldn’t find that edition.')
  // Same edition may already be stored under its ISBN (e.g. scanned earlier).
  const editionId = await saveEdition(env.DB, found)
  return buildLookupResponse(env, user, editionId)
}

// ─── Search (cached at the edge for an hour; results are public data) ────────────

const SEARCH_TTL_SECONDS = 60 * 60

const cached = <T>(key: string, load: () => Promise<T>) => edgeCached(key, SEARCH_TTL_SECONDS, load)

export async function searchWorks(env: Env, user: SessionUser, query: string, field: SearchField): Promise<WorkSearchResult[]> {
  const q = query.trim().replace(/\s+/g, ' ')
  if (q.length < 2) return []
  await enforceRateLimit(env, `search:${user.id}`, 120, 10 * 60, 'That’s a lot of searches at once. Give it a minute and try again.')
  try {
    return await cached(`search/${field}/${encodeURIComponent(q.toLowerCase())}`, () => searchOpenLibraryWorks(q, field, providerContext(env)))
  } catch (error) {
    if (error instanceof ProviderError) throw unavailable()
    throw error
  }
}

export async function listWorkEditions(env: Env, user: SessionUser, workId: string): Promise<EditionCandidate[]> {
  await enforceRateLimit(env, `search:${user.id}`, 120, 10 * 60, 'That’s a lot of searches at once. Give it a minute and try again.')
  try {
    const editions = await cached(`work-editions/${workId}`, () => listOpenLibraryWorkEditions(workId, providerContext(env)))
    if (!editions) throw notFound('We couldn’t find editions for that book.')
    // Ranked after the cache, so a change to the ranking shows at once.
    return rankEditions(editions)
  } catch (error) {
    if (error instanceof ProviderError) throw unavailable()
    throw error
  }
}

/** A book before choosing an edition: what it is, and whether you have it or want it. */
export async function getWorkDetail(env: Env, user: SessionUser, workId: string): Promise<WorkDetail> {
  await enforceRateLimit(env, `search:${user.id}`, 120, 10 * 60, 'That’s a lot of searches at once. Give it a minute and try again.')
  let work: Awaited<ReturnType<typeof getOpenLibraryWork>>
  try {
    work = await cached(`work/${workId}`, () => getOpenLibraryWork(workId, providerContext(env)))
  } catch (error) {
    if (error instanceof ProviderError) throw unavailable()
    throw error
  }
  if (!work) throw notFound('We couldn’t find that book.')
  const [owned, wished] = await env.DB.batch([
    env.DB.prepare(
      `SELECT 1 AS yes FROM library_items li JOIN editions e ON e.id = li.edition_id JOIN works w ON w.id = e.work_id
       WHERE li.household_id = ? AND w.ol_work_id = ? LIMIT 1`,
    ).bind(user.householdId, workId),
    env.DB.prepare(
      `SELECT 1 AS yes FROM wishlist_items wi JOIN editions e ON e.id = wi.edition_id JOIN works w ON w.id = e.work_id
       WHERE wi.user_id = ? AND w.ol_work_id = ? LIMIT 1`,
    ).bind(user.id, workId),
  ])
  return { ...work, owned: owned!.results.length > 0, onMyWishlist: wished!.results.length > 0 }
}

/** Brings in a typical edition of a book (English, with an ISBN and a cover if
 *  possible), for when you don't mind which edition. */
export async function importTypicalEdition(env: Env, user: SessionUser, workId: string): Promise<LookupResponse> {
  const typical = typicalEdition(await listWorkEditions(env, user, workId))
  if (!typical) throw notFound('We couldn’t find an edition of that book.')
  return importOpenLibraryEdition(env, user, typical.openLibraryEditionId)
}

/** Wishlists a book without choosing an edition: a typical edition stands for it. */
export async function wishlistWork(env: Env, user: SessionUser, workId: string): Promise<WishlistResponse> {
  const { edition } = await importTypicalEdition(env, user, workId)
  return addToWishlist(env, user, edition.id, true)
}

// ─── Manual entry ────────────────────────────────────────────────────────────────

/** Creates an edition from details typed in by hand. If the ISBN is already known,
 *  the existing edition is returned instead of a duplicate. */
export async function createManualEdition(env: Env, user: SessionUser, input: ManualBookRequest): Promise<LookupResponse> {
  let isbn13: string | null = null
  let isbn10: string | null = null
  if (input.isbn) {
    const parsed = parseIsbn(input.isbn)
    if (!parsed.ok) throw new HttpError(400, 'invalid_request', 'That ISBN doesn’t look right. Check it, or leave it blank.')
    isbn13 = parsed.isbn13
    isbn10 = parsed.isbn10
    const known = await findEditionIdBy(env.DB, { isbn13 })
    if (known) return buildLookupResponse(env, user, known)
  }

  const authors = (input.authors ?? '')
    .split(/\s*[,;]\s*|\s+&\s+/)
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => ({ name, openLibraryId: null }))

  const editionId = await saveEdition(env.DB, {
    source: 'manual',
    createdByUserId: user.id,
    isbn13,
    isbn10,
    title: input.title,
    subtitle: input.subtitle ?? null,
    authors,
    publisher: input.publisher ?? null,
    publishedDate: input.publishedDate ?? null,
    pageCount: input.pageCount ?? null,
    description: input.description ?? null,
    language: input.language ?? null,
    editionName: input.editionName ?? null,
    physicalFormat: null,
    coverUrl: input.coverUrl ?? null,
    openLibraryEditionId: null,
    openLibraryWorkId: null,
    workTitle: null,
    googleVolumeId: null,
  })
  if (isbn13) await clearMiss(env.DB, isbn13)
  return buildLookupResponse(env, user, editionId)
}

// ─── Linking a hand-entered book ─────────────────────────────────────────────────

/**
 * Links a book typed in by hand to its Open Library work, so it gets series,
 * subjects, "More like this", author pages and a typical page count. Only gaps are
 * filled (a cover, a description): what was typed in stays as it is.
 */
export async function linkToOpenLibrary(env: Env, user: SessionUser, editionId: string, olWorkId: string): Promise<BookDetail> {
  await getBookDetail(env, user, editionId) // 404 unless the household can see it
  const row = await env.DB.prepare('SELECT source, work_id FROM editions WHERE id = ?').bind(editionId).first<{ source: string; work_id: string | null }>()
  if (row?.source !== 'manual' || row.work_id !== null) throw badRequest('This book is already linked to Open Library.')
  await lookupLimit(env, user)
  let found: Awaited<ReturnType<typeof getOpenLibraryWorkWithAuthors>>
  try {
    found = await getOpenLibraryWorkWithAuthors(olWorkId, providerContext(env))
  } catch (error) {
    if (error instanceof ProviderError) throw unavailable()
    throw error
  }
  if (!found) throw notFound('We couldn’t find that book on Open Library.')
  const { work, authors } = found
  const now = Date.now()
  const db = env.DB
  await db.batch([
    db
      .prepare(
        `INSERT INTO works (id, title, ol_work_id, subjects, subjects_fetched_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
         ON CONFLICT (ol_work_id) DO UPDATE SET
           subjects = COALESCE(works.subjects, excluded.subjects),
           subjects_fetched_at = COALESCE(works.subjects_fetched_at, excluded.subjects_fetched_at)`,
      )
      .bind(newId(), work.title, olWorkId, work.subjects.length ? JSON.stringify(work.subjects) : null, work.subjects.length ? now : null, now),
    db
      .prepare(
        `UPDATE editions SET work_id = (SELECT id FROM works WHERE ol_work_id = ?1),
           cover_url = COALESCE(cover_url, ?2), description = COALESCE(description, ?3), updated_at = ?4
         WHERE id = ?5`,
      )
      .bind(olWorkId, work.coverUrl, work.description, now, editionId),
    // Open Library's authors, so the book joins their author pages (the names you typed still show).
    ...(authors.length ? [db.prepare('DELETE FROM edition_authors WHERE edition_id = ?').bind(editionId), ...authorStatements(db, editionId, authors, now)] : []),
  ])
  return getBookDetail(env, user, editionId, { force: true })
}
