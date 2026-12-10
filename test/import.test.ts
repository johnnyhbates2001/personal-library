import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it } from 'vitest'
import type { BookDetail, LibraryPage, WishlistResponse } from '../shared/api'
import type { ImportBook, ImportResponse } from '../shared/importCsv'
import { api, createWorld, seedEdition, stubFetch, type TestUser } from './helpers'

let restore: (() => void) | undefined
afterEach(() => {
  restore?.()
  restore = undefined
})

const book = (over: Partial<ImportBook>): ImportBook => ({
  title: 'Untitled',
  authors: null,
  isbn13: null,
  status: 'read',
  rating: null,
  finishedAt: null,
  owned: false,
  pageCount: null,
  publisher: null,
  year: null,
  series: null,
  seriesNumber: null,
  ...over,
})

const doc = (work: string, title: string, author: string, edition: string, isbns: string[]) => ({
  key: `/works/${work}`,
  title,
  author_name: [author],
  author_key: [`${work}A`.replace('W', '')],
  cover_i: 42,
  subject: ['Fantasy fiction'],
  editions: { docs: [{ key: `/books/${edition}`, title, isbn: isbns, cover_i: 43, publisher: ['Pub'], language: ['eng'] }] },
})

function stubOpenLibrary(byIsbn: object[], byTitle: Record<string, object[]> = {}) {
  const stub = stubFetch({
    'https://openlibrary.org/search.json': (url: URL) => {
      if (url.searchParams.get('q')?.startsWith('isbn:')) return Response.json({ docs: byIsbn })
      return Response.json({ docs: byTitle[url.searchParams.get('title') ?? ''] ?? [] })
    },
  })
  restore = stub.restore
  return stub.calls
}

const run = (user: TestUser, books: ImportBook[], addOwned = false) => api<ImportResponse>(user, 'POST', '/api/import', { books, addOwned })

describe('importing', () => {
  it('matches by ISBN in one request, then by title, then keeps the export’s details', async () => {
    const { alex } = await createWorld()
    const calls = stubOpenLibrary(
      [doc('OL1W', 'The Hobbit', 'J.R.R. Tolkien', 'OL1M', ['9780261102217', '0261102214'])],
      { Piranesi: [doc('OL2W', 'Piranesi', 'Susanna Clarke', 'OL2M', ['9781526622419'])] },
    )
    const res = await run(alex, [
      book({ title: 'The Hobbit', isbn13: '9780261102217', rating: 5, finishedAt: '2024-02-11', pageCount: 310 }),
      book({ title: 'Piranesi', authors: 'Susanna Clarke', status: 'reading' }),
      book({ title: 'My Grandma’s Recipes', authors: 'Grandma', status: 'to-read' }),
    ])
    expect(res.status).toBe(200)
    expect(res.body.results.map((r) => [r.title, r.outcome, r.match])).toEqual([
      ['The Hobbit', 'added', 'isbn'],
      ['Piranesi', 'added', 'search'],
      ['My Grandma’s Recipes', 'wishlisted', 'manual'],
    ])
    expect(calls.filter((c) => c.includes('isbn%3A')).length).toBe(1)

    const hobbit = (await api<BookDetail>(alex, 'GET', `/api/library/books/${res.body.results[0].editionId}`)).body
    expect(hobbit.edition).toMatchObject({ title: 'The Hobbit', authors: 'J.R.R. Tolkien', openLibraryEditionId: 'OL1M', pageCount: 310, coverUrl: expect.stringContaining('43') })
    expect(hobbit.readers[0]).toMatchObject({ status: 'read', rating: 5, finishedAt: Date.UTC(2024, 1, 11, 12) })
    expect(hobbit.copies).toEqual([])
    const subjects = await env.DB.prepare("SELECT subjects FROM works WHERE ol_work_id = 'OL1W'").first<{ subjects: string }>()
    expect(JSON.parse(subjects!.subjects)).toEqual(['Fantasy fiction'])

    // Read books are history, not shelf; to-read goes on the wishlist.
    expect((await api<LibraryPage>(alex, 'GET', '/api/library')).body.total).toBe(0)
    expect((await api<WishlistResponse>(alex, 'GET', '/api/wishlist')).body.mine.map((w) => w.edition.title)).toEqual(['My Grandma’s Recipes'])
  })

  it('never overwrites what Folio already has, and is safe to run twice', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition({ title: 'Dune', isbn13: '9780441172719' })
    await api(alex, 'POST', '/api/library', { editionId, owner: 'me' })
    await api(alex, 'PUT', `/api/library/books/${editionId}/rating`, { rating: 2 })
    const calls = stubOpenLibrary([])

    const dune = book({ title: 'Dune', isbn13: '9780441172719', rating: 5, finishedAt: '2023-05-01' })
    const first = await run(alex, [dune, { ...dune }])
    expect(first.body.results.map((r) => r.outcome)).toEqual(['updated', 'unchanged'])
    // No book lookups (background author-country checks on Wikidata may run).
    expect(calls.filter((c) => !c.startsWith('https://query.wikidata.org/'))).toEqual([])
    const reader = (await api<BookDetail>(alex, 'GET', `/api/library/books/${editionId}`)).body.readers[0]
    expect(reader).toMatchObject({ status: 'read', rating: 2, finishedAt: Date.UTC(2023, 4, 1, 12) })

    expect((await run(alex, [dune])).body.results[0].outcome).toBe('unchanged')
  })

  it('reuses a hand-made edition instead of making another', async () => {
    const { alex, sam } = await createWorld()
    stubOpenLibrary([])
    const zine = book({ title: 'Local Zine', authors: 'A Friend' })
    const a = (await run(alex, [zine])).body.results[0]
    const b = (await run(sam, [zine])).body.results[0]
    expect(a.match).toBe('manual')
    expect(b.editionId).toBe(a.editionId)
  })

  it('puts owned books on the shelf only when asked, and not twice', async () => {
    const { alex, sam } = await createWorld()
    stubOpenLibrary([doc('OL3W', 'Owned', 'X', 'OL3M', ['9780593135204'])])
    const owned = book({ title: 'Owned', isbn13: '9780593135204', status: 'to-read', owned: true })
    expect((await run(alex, [owned])).body.results[0]).toMatchObject({ outcome: 'wishlisted', shelved: false })
    const res = await run(alex, [owned], true)
    expect(res.body.results[0]).toMatchObject({ outcome: 'added', shelved: true })
    const page = (await api<LibraryPage>(alex, 'GET', '/api/library')).body
    expect(page.books.map((b) => [b.title, b.copies[0].ownerUserId])).toEqual([['Owned', alex.id]])
    // Shelving it took it off the wishlist; Sam importing the same book doesn't add a copy.
    expect((await api<WishlistResponse>(alex, 'GET', '/api/wishlist')).body.mine).toEqual([])
    expect((await run(sam, [owned], true)).body.results[0].shelved).toBe(false)
  })

  it('fails books it can’t look up instead of guessing, so they can be retried', async () => {
    const { alex } = await createWorld()
    const stub = stubFetch({ 'https://openlibrary.org/': () => new Response('down', { status: 503 }) })
    restore = stub.restore
    const res = await run(alex, [book({ title: 'A', isbn13: '9780261102217' }), book({ title: 'B' })])
    expect(res.body.results.map((r) => r.outcome)).toEqual(['failed', 'failed'])
    const editions = await env.DB.prepare('SELECT COUNT(*) AS n FROM editions').first<{ n: number }>()
    expect(editions!.n).toBe(0)
  })

  it('checks what it’s sent', async () => {
    const { alex } = await createWorld()
    expect((await api(alex, 'POST', '/api/import', { books: [] })).status).toBe(400)
    expect((await run(alex, Array.from({ length: 21 }, () => book({})))).status).toBe(400)
    expect((await run(alex, [book({ title: ' ' })])).status).toBe(400)
    expect((await run(alex, [{ ...book({}), status: 'dnf' as never }])).status).toBe(400)
  })
})
