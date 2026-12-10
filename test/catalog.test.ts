import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it } from 'vitest'
import type { LookupResponse } from '../shared/api'
import { api, createWorld, stubFetch } from './helpers'
import { normaliseOpenLibraryEdition } from '../worker/providers/openLibrary'
import { normaliseGoogleVolume } from '../worker/providers/googleBooks'
import { fetchFromProviders } from '../worker/services/catalog'
import { authorSortKey, cleanDescription, normaliseLanguage } from '../worker/providers/normalise'

// Trimmed versions of real Open Library / Google Books responses for The Hobbit
// (HarperCollins paperback, ISBN 9780261102217).
const OL_EDITION = {
  key: '/books/OL7353617M',
  title: 'The Hobbit',
  subtitle: 'or There and Back Again',
  publishers: ['HarperCollins'],
  publish_date: '1999',
  number_of_pages: 310,
  physical_format: 'Paperback',
  languages: [{ key: '/languages/eng' }],
  covers: [8406786, -1],
  isbn_13: ['9780261102217'],
  isbn_10: ['0261102214'],
  works: [{ key: '/works/OL262758W' }],
  authors: [{ key: '/authors/OL26320A' }],
}
const OL_WORK = {
  key: '/works/OL262758W',
  title: 'The Hobbit',
  description: { type: '/type/text', value: 'Bilbo Baggins is a hobbit who enjoys a comfortable life.' },
  authors: [{ author: { key: '/authors/OL26320A' } }],
  subjects: ['Fantasy', 'Dragons', '  '],
}
const OL_AUTHOR = { key: '/authors/OL26320A', name: 'J.R.R. Tolkien' }
const GOOGLE = {
  items: [
    {
      id: 'pD6arNyKyi8C',
      volumeInfo: {
        title: 'The Hobbit',
        authors: ['J. R. R. Tolkien'],
        publisher: 'HarperCollins UK',
        publishedDate: '2012-02-15',
        description: '<p>A great modern classic</p><p>and the prelude to <b>The Lord of the Rings</b>.</p>',
        pageCount: 336,
        language: 'en',
        industryIdentifiers: [
          { type: 'ISBN_10', identifier: '0261102214' },
          { type: 'ISBN_13', identifier: '9780261102217' },
        ],
        imageLinks: { thumbnail: 'http://books.google.com/books/content?id=pD6arNyKyi8C&printsec=frontcover&img=1&zoom=1&edge=curl' },
      },
    },
  ],
}

const providers = (overrides: Record<string, unknown> = {}) =>
  stubFetch({
    'https://openlibrary.org/isbn/9780261102217': OL_EDITION,
    'https://openlibrary.org/works/OL262758W': OL_WORK,
    'https://openlibrary.org/authors/OL26320A': OL_AUTHOR,
    'https://www.googleapis.com/books/v1/volumes': GOOGLE,
    ...overrides,
  })

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

describe('normalising provider data', () => {
  it('maps an Open Library edition without inventing anything', () => {
    const result = normaliseOpenLibraryEdition(OL_EDITION, OL_WORK, new Map([['OL26320A', 'J.R.R. Tolkien']]))
    expect(result).toEqual({
      source: 'openlibrary',
      isbn13: '9780261102217',
      isbn10: '0261102214',
      title: 'The Hobbit',
      subtitle: 'or There and Back Again',
      authors: [{ name: 'J.R.R. Tolkien', openLibraryId: 'OL26320A' }],
      publisher: 'HarperCollins',
      publishedDate: '1999',
      pageCount: 310,
      description: 'Bilbo Baggins is a hobbit who enjoys a comfortable life.',
      language: 'en',
      editionName: null,
      physicalFormat: 'Paperback',
      coverUrl: 'https://covers.openlibrary.org/b/id/8406786-L.jpg',
      openLibraryEditionId: 'OL7353617M',
      openLibraryWorkId: 'OL262758W',
      workTitle: 'The Hobbit',
      googleVolumeId: null,
      subjects: ['Fantasy', 'Dragons'],
    })
  })

  it('leaves missing Open Library fields empty', () => {
    const result = normaliseOpenLibraryEdition({ key: '/books/OL1M', title: 'Sparse', covers: [-1] }, null, new Map())
    expect(result).toMatchObject({ title: 'Sparse', authors: [], coverUrl: null, pageCount: null, description: null, isbn13: null, openLibraryWorkId: null })
  })

  it('maps a Google volume, cleaning the HTML and cover URL', () => {
    const result = normaliseGoogleVolume(GOOGLE.items[0], '9780261102217')!
    expect(result.description).toBe('A great modern classic\n\nand the prelude to The Lord of the Rings.')
    expect(result.coverUrl).toBe('https://books.google.com/books/content?id=pD6arNyKyi8C&printsec=frontcover&img=1&zoom=1')
    expect(result.isbn10).toBe('0261102214')
    expect(result.googleVolumeId).toBe('pD6arNyKyi8C')
  })

  it('ignores a Google result for a different ISBN', () => {
    expect(normaliseGoogleVolume(GOOGLE.items[0], '9780547928227')).toBeNull()
  })

  it('normalises languages, descriptions and author sort keys', () => {
    expect(normaliseLanguage('/languages/fre')).toBe('fr')
    expect(normaliseLanguage('en')).toBe('en')
    expect(normaliseLanguage('<script>')).toBeNull()
    expect(cleanDescription({ value: '  Fish &amp; chips<br>tonight ' })).toBe('Fish & chips\ntonight')
    expect(authorSortKey('J. R. R. Tolkien, Christopher Tolkien')).toBe('tolkien, j. r. r.')
    expect(authorSortKey('Ursula K. Le Guin')).toBe('le guin, ursula k.')
    expect(authorSortKey('Martin Luther King Jr.')).toBe('king, martin luther')
    expect(authorSortKey('Homer')).toBe('homer')
    expect(authorSortKey(null)).toBeNull()
  })
})

describe('ISBN lookup', () => {
  it('fetches, merges and stores a new edition, then serves it from D1', async () => {
    const { alex } = await createWorld()
    const stub = providers()
    restore = stub.restore

    const first = await api<LookupResponse>(alex, 'GET', '/api/books/isbn/978-0-261-10221-7')
    expect(first.status).toBe(200)
    expect(first.body.edition).toMatchObject({
      title: 'The Hobbit',
      authors: 'J.R.R. Tolkien',
      publisher: 'HarperCollins',
      pageCount: 310,
      isbn13: '9780261102217',
      openLibraryEditionId: 'OL7353617M',
      openLibraryWorkId: 'OL262758W',
      // No API key in tests: Google's shared quota isn't touched when Open Library knows the book.
      googleVolumeId: null,
    })
    expect(stub.calls.some((url) => url.includes('googleapis.com'))).toBe(false)
    expect(first.body.presence).toEqual({ copies: [], myWishlistItemId: null, wishlistUserIds: [] })

    const callsAfterFirst = stub.calls.length
    const second = await api<LookupResponse>(alex, 'GET', '/api/books/isbn/0261102214')
    expect(second.body.edition.id).toBe(first.body.edition.id)
    expect(stub.calls.length).toBe(callsAfterFirst)
  })

  it('with an API key, asks Google too and lets it fill gaps only', async () => {
    const stub = providers()
    restore = stub.restore
    const merged = await fetchFromProviders('9780261102217', { userAgent: 'test', googleApiKey: 'test-key' })
    // Open Library's values win; Google only fills gaps.
    expect(merged).toMatchObject({ publisher: 'HarperCollins', pageCount: 310, openLibraryEditionId: 'OL7353617M', googleVolumeId: 'pD6arNyKyi8C' })
    expect(stub.calls.some((url) => url.includes('key=test-key'))).toBe(true)
  })

  it('falls back to Google Books when Open Library has no record', async () => {
    const { alex } = await createWorld()
    restore = providers({ 'https://openlibrary.org/isbn/': () => new Response('Not found', { status: 404 }) }).restore
    const res = await api<LookupResponse>(alex, 'GET', '/api/books/isbn/9780261102217')
    expect(res.status).toBe(200)
    expect(res.body.edition).toMatchObject({ source: 'google', publisher: 'HarperCollins UK', openLibraryEditionId: null })
  })

  it('works with Open Library alone when Google is unavailable', async () => {
    const { alex } = await createWorld()
    restore = providers({ 'https://www.googleapis.com/': () => new Response('quota', { status: 429 }) }).restore
    const res = await api<LookupResponse>(alex, 'GET', '/api/books/isbn/9780261102217')
    expect(res.status).toBe(200)
    expect(res.body.edition.source).toBe('openlibrary')
    expect(res.body.edition.googleVolumeId).toBeNull()
  })

  it('remembers ISBNs nobody knows, so rescans don’t hit the providers', async () => {
    const { alex } = await createWorld()
    const stub = stubFetch({})
    restore = stub.restore
    const first = await api(alex, 'GET', '/api/books/isbn/9781234567897')
    expect(first.status).toBe(404)
    const calls = stub.calls.length
    expect((await api(alex, 'GET', '/api/books/isbn/9781234567897')).status).toBe(404)
    expect(stub.calls.length).toBe(calls)
  })

  it('reports provider outages without recording a miss', async () => {
    const { alex } = await createWorld()
    restore = stubFetch({ 'https://': () => new Response('down', { status: 502 }) }).restore
    const res = await api(alex, 'GET', '/api/books/isbn/9780261102217')
    expect(res.status).toBe(503)
    expect(res.body.error.code).toBe('provider_unavailable')
    const misses = await env.DB.prepare('SELECT COUNT(*) AS n FROM isbn_misses').first<{ n: number }>()
    expect(misses!.n).toBe(0)
  })

  it('explains invalid and non-book barcodes', async () => {
    const { alex } = await createWorld()
    const bad = await api(alex, 'GET', '/api/books/isbn/9780261102218')
    expect(bad.status).toBe(400)
    expect(bad.body.error.details.reason).toBe('checksum')
    const product = await api(alex, 'GET', '/api/books/isbn/5000159484695')
    expect(product.body.error.details.reason).toBe('not_a_book')
  })

  it('shows where a scanned book already is in the household', async () => {
    const { alex, sam } = await createWorld()
    restore = providers().restore
    const { body } = await api<LookupResponse>(alex, 'GET', '/api/books/isbn/9780261102217')
    await api(sam, 'POST', '/api/library', { editionId: body.edition.id, owner: 'me' })

    const again = await api<LookupResponse>(alex, 'GET', '/api/books/isbn/9780261102217')
    expect(again.body.presence.copies.map((c) => c.ownerUserId)).toEqual([sam.id])
  })

  it('rate-limits runaway lookups', async () => {
    const { alex } = await createWorld()
    restore = stubFetch({}).restore
    await env.DB.prepare('INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 150)')
      .bind(`lookup:${alex.id}`, Math.floor(Date.now() / 600_000) * 600_000)
      .run()
    expect((await api(alex, 'GET', '/api/books/isbn/9780261102217')).status).toBe(429)
  })
})

describe('manual entry', () => {
  it('creates a book with only a title', async () => {
    const { alex } = await createWorld()
    const res = await api<LookupResponse>(alex, 'POST', '/api/books/manual', { title: 'Grandma’s Recipes' })
    expect(res.status).toBe(201)
    expect(res.body.edition).toMatchObject({ title: 'Grandma’s Recipes', isbn13: null, authors: null, source: 'manual' })
  })

  it('stores every optional field and normalises the ISBN', async () => {
    const { alex } = await createWorld()
    const res = await api<LookupResponse>(alex, 'POST', '/api/books/manual', {
      title: 'Local History',
      authors: 'Ann Smith, Bob Jones',
      isbn: '0-261-10221-4',
      publisher: 'Small Press',
      publishedDate: '2003',
      pageCount: '212',
      description: 'About the town.',
    })
    expect(res.status).toBe(201)
    expect(res.body.edition).toMatchObject({ isbn13: '9780261102217', authors: 'Ann Smith, Bob Jones', pageCount: 212 })
    const authors = await env.DB.prepare('SELECT COUNT(*) AS n FROM edition_authors WHERE edition_id = ?').bind(res.body.edition.id).first<{ n: number }>()
    expect(authors!.n).toBe(2)
  })

  it('returns the existing edition instead of duplicating a known ISBN', async () => {
    const { alex } = await createWorld()
    restore = providers().restore
    const known = await api<LookupResponse>(alex, 'GET', '/api/books/isbn/9780261102217')
    const manual = await api<LookupResponse>(alex, 'POST', '/api/books/manual', { title: 'Hobbit', isbn: '9780261102217' })
    expect(manual.body.edition.id).toBe(known.body.edition.id)
  })

  it('requires a title and a valid ISBN if one is given', async () => {
    const { alex } = await createWorld()
    expect((await api(alex, 'POST', '/api/books/manual', { title: '  ' })).status).toBe(400)
    expect((await api(alex, 'POST', '/api/books/manual', { title: 'X', isbn: '123' })).status).toBe(400)
  })
})
