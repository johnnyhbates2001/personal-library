import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it } from 'vitest'
import type { BookDetail, LibraryPage, SeriesResponse, StatsResponse, UpNextResponse } from '../shared/api'
import { seriesMembers } from '../worker/providers/wikidata'
import { enrichWorks, nextInSeries } from '../worker/services/series'
import { api, createWorld, seedEdition, stubFetch, type TestUser } from './helpers'

let restore: (() => void) | undefined
afterEach(() => {
  restore?.()
  restore = undefined
})

// Wikidata's SPARQL JSON: one binding per row.
const row = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v }]))
const sparql = (rows: Record<string, string>[]) => Response.json({ results: { bindings: rows.map(row) } })

/** A made-up three-book series, "Q900", with Open Library works OL901W–OL903W. */
function stubProviders(options: { wikidataDown?: boolean } = {}) {
  const stub = stubFetch({
    'https://query.wikidata.org/sparql': (url: URL) => {
      if (options.wikidataDown) return new Response('busy', { status: 503 })
      const q = url.searchParams.get('query') ?? ''
      if (q.includes('VALUES ?ol')) {
        // Which series each work is in: the trilogy, plus a wider "universe" with no number.
        return sparql([
          { ol: 'OL901W', series: 'http://www.wikidata.org/entity/Q999', en: 'The Universe' },
          { ol: 'OL901W', series: 'http://www.wikidata.org/entity/Q900', ord: '1', en: 'The Trilogy' },
          { ol: 'OL902W', series: 'http://www.wikidata.org/entity/Q900', ord: '2', en: 'The Trilogy' },
        ])
      }
      if (q.includes('VALUES ?t')) {
        // By title: "Book Five" exists twice, by different authors.
        return sparql([
          { t: 'Book Five', series: 'http://www.wikidata.org/entity/Q777', ord: '1', en: 'Wrong Series', an: 'Someone Else' },
          { t: 'Book Five', series: 'http://www.wikidata.org/entity/Q900', ord: '5', en: 'The Trilogy', an: 'Ann Author' },
        ])
      }
      // The members of Q900 (one row per item, Open Library work and author).
      const item = (q: string) => `http://www.wikidata.org/entity/${q}`
      return sparql([
        { work: item('Q901'), ol: 'OL901W', ord: '1', en: 'Book One', sen: 'The Trilogy', an: 'Ann Author' },
        { work: item('Q902'), ol: 'OL902W', ord: '2', en: 'Book Two', sen: 'The Trilogy', an: 'Ann Author' },
        { work: item('Q903'), ol: 'OL903W', ord: '3', en: 'Book Three', sen: 'The Trilogy', an: 'Ann Author' },
        { work: item('Q903'), ol: 'OL909W', ord: '3', en: 'Book Three', sen: 'The Trilogy', an: 'Ann Author' },
        { work: item('Q904'), ord: '2.5', mul: 'A Novella', an: 'Ann Author' },
        { work: item('Q905'), ord: '3', en: 'Another item numbered three' },
      ])
    },
    'https://openlibrary.org/search.json': (url: URL) => {
      const q = url.searchParams.get('q') ?? ''
      const docs = [
        { key: '/works/OL901W', title: 'Book One', number_of_pages_median: 410, first_publish_year: 1999, author_name: ['Ann Author'], cover_i: 11, cover_edition_key: 'OL1M' },
        { key: '/works/OL902W', title: 'Book Two', number_of_pages_median: 520, author_name: ['Ann Author'], cover_i: 12, cover_edition_key: 'OL2M' },
        { key: '/works/OL903W', title: 'Book Three', author_name: ['Ann Author'], cover_i: 13, cover_edition_key: 'OL3M', first_publish_year: 2020 },
      ].filter((d) => (q.startsWith('key:') ? q.includes(d.key) : q.includes(JSON.stringify(d.title)) && q.includes('"author"')))
      return Response.json({ docs })
    },
  })
  restore = stub.restore
  return stub.calls
}

async function seedSeriesBooks() {
  const one = await seedEdition({ title: 'Book One', openLibraryWorkId: 'OL901W' })
  const two = await seedEdition({ title: 'Book Two', openLibraryWorkId: 'OL902W', pageCount: null })
  return { one, two }
}

const markRead = (user: TestUser, editionId: string) => api(user, 'PUT', `/api/library/books/${editionId}/status`, { status: 'read' })

describe('series lookups', () => {
  it('finds each work’s series on Wikidata, preferring the numbered one, and fills in page counts', async () => {
    const { alex } = await createWorld()
    stubProviders()
    const { one, two } = await seedSeriesBooks()
    await api(alex, 'POST', '/api/library', { editionId: one, owner: 'me' })
    await api(alex, 'POST', '/api/library', { editionId: two, owner: 'me' })

    expect(await enrichWorks(env)).toBe(2)
    const book = (await api<BookDetail>(alex, 'GET', `/api/library/books/${one}`)).body.edition
    expect(book).toMatchObject({ series: 'The Trilogy', seriesNumber: '1' })

    // The edition has no page count of its own; Open Library's typical count stands in.
    const page = (await api<LibraryPage>(alex, 'GET', '/api/library?sort=series')).body
    expect(page.books.map((b) => [b.title, b.series, b.seriesNumber, b.pageCount])).toEqual([
      ['Book One', 'The Trilogy', '1', 410],
      ['Book Two', 'The Trilogy', '2', 520],
    ])
    // And when each was first published, for sorting by year.
    expect(page.books.map((b) => b.year)).toEqual([1999, null])
    // Checked works aren't asked about again for a month.
    expect(await enrichWorks(env)).toBe(0)
  })

  it('matches by title and author when Wikidata has a different Open Library work', async () => {
    const { alex } = await createWorld()
    stubProviders()
    const five = await seedEdition({ title: 'Book Five', openLibraryWorkId: 'OL905W', authors: [{ name: 'A. Author', openLibraryId: null }] })
    await api(alex, 'POST', '/api/library', { editionId: five, owner: 'me' })
    await enrichWorks(env)
    expect((await api<BookDetail>(alex, 'GET', `/api/library/books/${five}`)).body.edition).toMatchObject({ series: 'The Trilogy', seriesNumber: '5' })
  })

  it('asks again later if Wikidata is down, instead of recording "no series"', async () => {
    stubProviders({ wikidataDown: true })
    await seedSeriesBooks()
    expect(await enrichWorks(env)).toBe(0)
    const pending = await env.DB.prepare('SELECT COUNT(*) AS n FROM works WHERE enriched_at IS NULL').first<{ n: number }>()
    expect(pending!.n).toBe(2)
  })

  it('lists a series once per place, with Open Library works only', async () => {
    stubProviders()
    const { name, members } = await seriesMembers('Q900', { userAgent: 'test' })
    expect(name).toBe('The Trilogy')
    expect(members.map((m) => [m.item, m.olWorkId, m.position])).toEqual([
      ['Q901', 'OL901W', '1'],
      ['Q902', 'OL902W', '2'],
      ['Q903', 'OL903W', '3'],
      ['Q904', null, '2.5'],
    ])
  })
})

describe('a book’s series', () => {
  it('merges the household’s books with the rest of the series, in order', async () => {
    const { alex, sam } = await createWorld()
    stubProviders()
    const { one, two } = await seedSeriesBooks()
    await api(alex, 'POST', '/api/library', { editionId: one, owner: 'me' })
    await markRead(alex, one)
    // Book two: Sam read it elsewhere (history only).
    await markRead(sam, two)
    await enrichWorks(env)

    const res = await api<SeriesResponse>(alex, 'GET', `/api/library/books/${one}/series`)
    expect(res.status).toBe(200)
    expect(res.body.name).toBe('The Trilogy')
    expect(res.body.books.map((b) => [b.position, b.title, !!b.editionId, b.owned, b.myStatus])).toEqual([
      ['1', 'Book One', true, true, 'read'],
      ['2', 'Book Two', true, false, 'unread'],
      ['2.5', 'A Novella', false, false, 'unread'],
      ['3', 'Book Three', false, false, 'unread'],
    ])
    expect(res.body.books[3]).toMatchObject({ workId: 'OL903W', openLibraryEditionId: 'OL3M', authors: 'Ann Author', coverUrl: expect.stringContaining('13') })
  })

  it('works for a series typed in by hand, and says so when there isn’t one', async () => {
    const { alex } = await createWorld()
    const a = await seedEdition({ title: 'Zine 2' })
    const b = await seedEdition({ title: 'Zine 1' })
    for (const id of [a, b]) await api(alex, 'POST', '/api/library', { editionId: id, owner: 'me' })
    expect((await api(alex, 'GET', `/api/library/books/${a}/series`)).status).toBe(404)

    await api(alex, 'PATCH', `/api/library/books/${a}`, { series: 'Local Zines', seriesNumber: '2' })
    await api(alex, 'PATCH', `/api/library/books/${b}`, { series: 'local zines', seriesNumber: '1' })
    const res = (await api<SeriesResponse>(alex, 'GET', `/api/library/books/${a}/series`)).body
    expect(res.books.map((x) => [x.position, x.title])).toEqual([
      ['1', 'Zine 1'],
      ['2', 'Zine 2'],
    ])
  })

  it('keeps a household’s series private to it', async () => {
    const { alex, eve } = await createWorld()
    const a = await seedEdition()
    await api(alex, 'POST', '/api/library', { editionId: a, owner: 'me' })
    await api(alex, 'PATCH', `/api/library/books/${a}`, { series: 'Secret Series', seriesNumber: '1' })
    await markRead(eve, a)
    expect((await api(eve, 'GET', `/api/library/books/${a}/series`)).status).toBe(404)
  })
})

describe('next in series', () => {
  it('suggests the next numbered book after the furthest one you’ve read', async () => {
    const { alex } = await createWorld()
    stubProviders()
    const { one, two } = await seedSeriesBooks()
    await markRead(alex, one)
    await enrichWorks(env)
    const user = { id: alex.id, householdId: alex.householdId } as never

    // Nobody in the household has book two yet, so it comes from Open Library.
    expect((await nextInSeries(env, user)).map((b) => [b.title, b.editionId, b.workId])).toEqual([['Book Two', null, 'OL902W']])

    // Started book two: nothing to suggest. Finished it: book three (not the 2.5 novella).
    await api(alex, 'PUT', `/api/library/books/${two}/status`, { status: 'reading' })
    expect(await nextInSeries(env, user)).toEqual([])
    await markRead(alex, two)
    expect((await nextInSeries(env, user)).map((b) => [b.title, b.workId, b.openLibraryEditionId])).toEqual([['Book Three', 'OL903W', 'OL3M']])
  })
})

describe('reading progress', () => {
  it('records your page, starts the book, shows on Up Next and clears when finished', async () => {
    const { alex, eve } = await createWorld()
    const editionId = await seedEdition({ pageCount: 300 })
    await api(alex, 'POST', '/api/library', { editionId, owner: 'me' })
    await api(alex, 'POST', '/api/up-next', { editionId })

    const res = await api<BookDetail>(alex, 'PUT', `/api/library/books/${editionId}/progress`, { page: 120 })
    expect(res.status).toBe(200)
    expect(res.body.readers[0]).toMatchObject({ status: 'reading', progressPage: 120, startedAt: expect.any(Number) })
    const upNext = (await api<UpNextResponse>(alex, 'GET', '/api/up-next')).body.mine[0]
    expect(upNext).toMatchObject({ status: 'reading', progressPage: 120, pageCount: 300 })

    for (const bad of [-1, 2.5, '12', undefined, 60_000]) {
      expect((await api(alex, 'PUT', `/api/library/books/${editionId}/progress`, { page: bad })).status).toBe(400)
    }
    // Only your own: Eve's progress lands in her history, not Alex's.
    await api(eve, 'PUT', `/api/library/books/${editionId}/progress`, { page: 5 })
    expect((await api<BookDetail>(alex, 'GET', `/api/library/books/${editionId}`)).body.readers.map((r) => r.userId)).toEqual([alex.id])

    const done = await api<BookDetail>(alex, 'PUT', `/api/library/books/${editionId}/status`, { status: 'read' })
    expect(done.body.readers[0]).toMatchObject({ status: 'read', progressPage: null })
  })
})

describe('pages in Year in Books', () => {
  it('uses Open Library’s typical page count when the edition has none', async () => {
    const { alex } = await createWorld()
    stubProviders()
    const { one } = await seedSeriesBooks()
    await markRead(alex, one)
    let stats = (await api<StatsResponse>(alex, 'GET', '/api/stats')).body
    expect(stats).toMatchObject({ pagesRead: 0, booksWithoutPages: 1 })
    await enrichWorks(env)
    stats = (await api<StatsResponse>(alex, 'GET', '/api/stats')).body
    expect(stats).toMatchObject({ pagesRead: 410, booksWithoutPages: 0 })
  })
})
