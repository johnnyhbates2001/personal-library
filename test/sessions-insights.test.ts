import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it } from 'vitest'
import type { BookDetail, CountriesResponse, StatsResponse } from '../shared/api'
import type { FolioExportV1 } from '../shared/export'
import { enrichSettings } from '../worker/services/series'
import { isoDay } from '../worker/services/sessions'
import { api, createWorld, seedEdition, stubFetch, type TestUser } from './helpers'

let restore: (() => void) | undefined
afterEach(() => {
  restore?.()
  restore = undefined
})

const DAY = 86_400_000
const today = () => isoDay(Date.now())
const daysAgo = (n: number) => isoDay(Date.now() - n * DAY)

const own = async (user: TestUser, editionId: string) => {
  const res = await api<{ book: BookDetail }>(user, 'POST', '/api/library', { editionId, owner: 'ours', allowAnotherCopy: true })
  expect(res.status).toBe(201)
  return res.body.book
}
const status = (user: TestUser, editionId: string, value: string, day: string | undefined = today()) =>
  api<BookDetail>(user, 'PUT', `/api/library/books/${editionId}/status`, { status: value, today: day })
const page = (user: TestUser, editionId: string, value: number | null, day: string | undefined = today()) =>
  api<BookDetail>(user, 'PUT', `/api/library/books/${editionId}/progress`, { page: value, today: day })
const log = (user: TestUser, editionId: string, body: Record<string, unknown>) => api<BookDetail>(user, 'POST', `/api/library/books/${editionId}/sessions`, body)
const shape = (b: BookDetail) => b.mySessions.map((s) => [s.day, s.startPage, s.endPage, s.minutes])

describe('reading sessions', () => {
  it('records today’s session as your page moves, and finishes it when you mark the book read', async () => {
    const { alex, sam } = await createWorld()
    const id = await seedEdition({ pageCount: 300 })
    await own(alex, id)

    // Setting a page on a book you hadn't started starts a session from the beginning.
    let book = (await page(alex, id, 30)).body
    expect(book.readers.find((r) => r.userId === alex.id)?.status).toBe('reading')
    expect(shape(book)).toEqual([[today(), 0, 30, null]])
    expect(book.mySessions[0]!.pages).toBe(30)

    // Later the same day: the same session, extended.
    book = (await page(alex, id, 55)).body
    expect(shape(book)).toEqual([[today(), 0, 55, null]])

    // Going back a little is a correction to today's session.
    book = (await page(alex, id, 50)).body
    expect(shape(book)).toEqual([[today(), 0, 50, null]])

    // No "today" (an older app): the page changes, no session is recorded.
    await api(alex, 'PUT', `/api/library/books/${id}/progress`, { page: 60 })
    expect(shape((await api<BookDetail>(alex, 'GET', `/api/library/books/${id}`)).body)).toEqual([[today(), 0, 50, null]])

    // Marking it read takes today's session to the last page.
    book = (await status(alex, id, 'read')).body
    expect(shape(book)).toEqual([[today(), 0, 300, null]])

    // Sessions are your own: Sam sees none of Alex's.
    expect((await api<BookDetail>(sam, 'GET', `/api/library/books/${id}`)).body.mySessions).toEqual([])

    // Back to unread forgets them.
    expect((await status(alex, id, 'unread')).body.mySessions).toEqual([])
  })

  it('starts a new day’s session where you were, and ignores a "today" that isn’t near today', async () => {
    const { alex } = await createWorld()
    const id = await seedEdition({ pageCount: 400 })
    await own(alex, id)
    await status(alex, id, 'reading')
    await page(alex, id, 40, daysAgo(1))
    const book = (await page(alex, id, 90)).body
    expect(shape(book)).toEqual([
      [today(), 40, 90, null],
      [daysAgo(1), null, 40, null],
    ])
    // A phone clock a week out is ignored.
    await page(alex, id, 120, daysAgo(7))
    expect((await api<BookDetail>(alex, 'GET', `/api/library/books/${id}`)).body.mySessions).toHaveLength(2)
  })

  it('logs sessions by hand, keeps your page on the latest, and lets you correct or remove them', async () => {
    const { alex, sam } = await createWorld()
    const id = await seedEdition({ pageCount: 500 })
    await own(alex, id)

    // Logging a session on a book you haven't started: reading from that day.
    let res = await log(alex, id, { day: daysAgo(3), endPage: 40, minutes: 35 })
    expect(res.status).toBe(200)
    const mine = () => res.body.readers.find((r) => r.userId === alex.id)!
    expect(mine().status).toBe('reading')
    expect(isoDay(mine().startedAt!)).toBe(daysAgo(3))
    expect(mine().progressPage).toBe(40)
    expect(shape(res.body)).toEqual([[daysAgo(3), 0, 40, 35]])

    // The next one starts where the last ended.
    res = await log(alex, id, { day: daysAgo(1), endPage: 95 })
    expect(shape(res.body)[0]).toEqual([daysAgo(1), 40, 95, null])
    expect(mine().progressPage).toBe(95)

    // An earlier day doesn't move your page back.
    res = await log(alex, id, { day: daysAgo(5), startPage: 0, endPage: 10 })
    expect(mine().progressPage).toBe(95)
    expect(isoDay(mine().startedAt!)).toBe(daysAgo(5))

    // Logging the same day again corrects it; `replaces` moves one to another day.
    res = await log(alex, id, { day: daysAgo(1), startPage: 40, endPage: 100, minutes: 50 })
    expect(shape(res.body)[0]).toEqual([daysAgo(1), 40, 100, 50])
    const moved = res.body.mySessions[0]!.id
    res = await log(alex, id, { day: daysAgo(2), startPage: 40, endPage: 100, minutes: 50, replaces: moved })
    expect(res.body.mySessions.map((s) => s.day)).toEqual([daysAgo(2), daysAgo(3), daysAgo(5)])

    // Bad input.
    expect((await log(alex, id, { day: daysAgo(1), startPage: 80, endPage: 20 })).status).toBe(400)
    expect((await log(alex, id, { day: isoDay(Date.now() + 5 * DAY), endPage: 20 })).status).toBe(400)
    expect((await log(alex, id, { day: '2026-02-30', endPage: 20 })).status).toBe(400)
    expect((await log(alex, id, { day: daysAgo(1), endPage: 20, minutes: 0 })).status).toBe(400)

    // Only your own sessions can be removed.
    const last = res.body.mySessions[0]!.id
    expect((await api(sam, 'DELETE', `/api/sessions/${last}`)).status).toBe(404)
    const after = await api<BookDetail>(alex, 'DELETE', `/api/sessions/${last}`)
    expect(after.body.mySessions).toHaveLength(2)
  })

  it('works out your pace from recent sessions when there are enough', async () => {
    const { alex } = await createWorld()
    const id = await seedEdition({ pageCount: 600 })
    await own(alex, id)
    await log(alex, id, { day: daysAgo(13), startPage: 0, endPage: 70 })
    await log(alex, id, { day: daysAgo(6), endPage: 140 })
    const res = await log(alex, id, { day: daysAgo(1), endPage: 210 })
    // 210 pages over the 14 days from the first session to today.
    expect(res.body.myPace).toEqual({ pagesPerDay: 15, basis: 'sessions', count: 3 })
  })

  it('appears in Year in Books and in the export', async () => {
    const { alex } = await createWorld()
    const id = await seedEdition({ title: 'Sessions Book', pageCount: 200 })
    await own(alex, id)
    const year = Number(today().slice(0, 4))
    await log(alex, id, { day: `${year}-01-02`, startPage: 0, endPage: 30, minutes: 45 })
    await log(alex, id, { day: `${year}-01-03`, endPage: 50 })
    await log(alex, id, { day: `${year - 1}-12-31`, startPage: 0, endPage: 5 })

    const stats = (await api<StatsResponse>(alex, 'GET', `/api/stats?year=${year}&tz=0`)).body
    expect(stats.sessions).toEqual({ days: 2, pages: 20 + 30, minutes: 45 })
    expect(stats.activity.filter((d) => d.read.length).map((d) => [d.date, d.read[0]!.pages, d.read[0]!.title])).toEqual([
      [`${year}-01-02`, 30, 'Sessions Book'],
      [`${year}-01-03`, 20, 'Sessions Book'],
    ])

    const file = (await api<FolioExportV1>(alex, 'GET', '/api/export')).body
    expect(file.readingSessions.map((s) => [s.day, s.startPage, s.endPage, s.minutes])).toEqual([
      [`${year - 1}-12-31`, 0, 5, null],
      [`${year}-01-02`, 0, 30, 45],
      [`${year}-01-03`, 30, 50, null],
    ])
    expect(file.books.some((b) => b.ref === id)).toBe(true)
  })
})

describe('insights', () => {
  const finish = async (user: TestUser, editionId: string, at: number, rating?: number) => {
    await status(user, editionId, 'read')
    await api(user, 'PUT', `/api/library/books/${editionId}/dates`, { finishedAt: at })
    if (rating) await api(user, 'PUT', `/api/library/books/${editionId}/rating`, { rating })
  }

  it('shows how the shelf grew and how your reading changed year by year', async () => {
    const { alex } = await createWorld()
    const year = new Date().getUTCFullYear()
    const ids = []
    for (let i = 0; i < 4; i++) ids.push(await seedEdition({ pageCount: 100 * (i + 1), authors: [{ name: i < 2 ? 'Ann Author' : 'Bo Writer', openLibraryId: null }] }))
    for (const id of ids) await own(alex, id)
    // Two books came in three years ago, one last year; one this year.
    await env.DB.prepare('UPDATE library_items SET added_at = ? WHERE edition_id IN (?, ?)').bind(Date.UTC(year - 3, 5, 1), ids[0], ids[1]).run()
    await env.DB.prepare('UPDATE library_items SET added_at = ? WHERE edition_id = ?').bind(Date.UTC(year - 1, 5, 1), ids[2]).run()

    await finish(alex, ids[0]!, Date.UTC(year - 1, 2, 1), 4)
    await finish(alex, ids[1]!, Date.UTC(year - 1, 3, 1), 2)
    await finish(alex, ids[2]!, Date.UTC(year - 2, 3, 1))

    const stats = (await api<StatsResponse>(alex, 'GET', `/api/stats?year=${year - 1}&tz=0`)).body
    expect(stats.growth).toEqual([
      { year: year - 3, added: 2, total: 2 },
      { year: year - 2, added: 0, total: 2 },
      { year: year - 1, added: 1, total: 3 },
      { year, added: 1, total: 4 },
    ])
    expect(stats.library.addedInYear).toBe(1)
    expect(stats.tastes).toEqual([
      expect.objectContaining({ year: year - 2, booksRead: 1, averagePages: 300, averageRating: null, topAuthor: null }),
      expect.objectContaining({ year: year - 1, booksRead: 2, averagePages: 150, averageRating: 3, topAuthor: 'Ann Author' }),
    ])
  })
})

describe('where stories are set', () => {
  const row = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v }]))
  const sparql = (rows: Record<string, string>[]) => Response.json({ results: { bindings: rows.map(row) } })

  function stubWikidata(options: { down?: boolean } = {}) {
    const stub = stubFetch({
      'https://query.wikidata.org/sparql': (url: URL) => {
        if (options.down) return new Response('busy', { status: 503 })
        const q = url.searchParams.get('query') ?? ''
        if (q.includes('VALUES ?ol')) {
          return sparql([
            { ol: 'OL1W', iso: '826', cName: 'United Kingdom', pName: 'London' },
            { ol: 'OL1W', iso: '826', cName: 'United Kingdom', pName: 'Yorkshire' },
            { ol: 'OL1W', iso: '250', cName: 'France', pName: 'France' },
          ])
        }
        // By title and author: the right author only.
        return sparql([
          { t: 'Snow Country', an: 'Yasunari Kawabata', iso: '392', cName: 'Japan', pName: 'Niigata Prefecture' },
          { t: 'Snow Country', an: 'Someone Else', iso: '840', cName: 'United States of America', pName: 'Alaska' },
        ])
      },
    })
    restore = stub.restore
  }

  it('looks up settings, maps books by where they’re set, and suggests books from countries you haven’t read', async () => {
    const { alex } = await createWorld()
    const tale = await seedEdition({ title: 'A Tale', openLibraryWorkId: 'OL1W', workTitle: 'A Tale', authors: [{ name: 'Charles Dickens', openLibraryId: null }] })
    const snow = await seedEdition({ title: 'Snow Country', openLibraryWorkId: 'OL2W', workTitle: 'Snow Country', authors: [{ name: 'Yasunari Kawabata', openLibraryId: null }] })
    const nowhere = await seedEdition({ title: 'Nowhere', openLibraryWorkId: 'OL3W', workTitle: 'Nowhere' })
    for (const id of [tale, snow, nowhere]) await own(alex, id)

    stubWikidata({ down: true })
    expect(await enrichSettings(env)).toBe(0)
    restore!()
    stubWikidata()
    expect(await enrichSettings(env)).toBe(3)
    expect(await enrichSettings(env)).toBe(0) // all checked recently

    await status(alex, tale, 'read')
    await status(alex, nowhere, 'read')
    const map = (await api<CountriesResponse>(alex, 'GET', '/api/countries?scope=me&by=settings')).body
    expect(map.basis).toBe('settings')
    expect(map.total).toBe(2)
    expect(map.unknown).toBe(1)
    expect(map.countries.map((c) => [c.name, c.books.map((b) => [b.title, b.place])])).toEqual([
      ['France', [['A Tale', 'France']]],
      ['United Kingdom', [['A Tale', 'London, Yorkshire']]],
    ])
    // Snow Country is still on the shelf, unread: somewhere new to read about.
    expect(map.toRead.map((c) => [c.name, c.books.map((b) => [b.title, b.source])])).toEqual([['Japan', [['Snow Country', 'shelf']]]])

    // The shelf map has no suggestions; the authors map is unaffected.
    expect((await api<CountriesResponse>(alex, 'GET', '/api/countries?scope=shelf&by=settings')).body.toRead).toEqual([])
    expect((await api<CountriesResponse>(alex, 'GET', '/api/countries?scope=me')).body.basis).toBe('authors')
    expect((await api(alex, 'GET', '/api/countries?scope=me&by=moon')).status).toBe(400)
  })

  it('suggests Discover picks by authors Folio has placed', async () => {
    const { alex } = await createWorld()
    const read = await seedEdition({ title: 'Read One', authors: [{ name: 'Ann Author', openLibraryId: null }] })
    await own(alex, read)
    await status(alex, read, 'read')
    await env.DB.prepare("UPDATE authors SET country_code = '250', country_name = 'France' WHERE name = 'Ann Author'").run()
    // An author from Japan known to Folio through another household's book.
    await seedEdition({ title: 'Elsewhere', authors: [{ name: 'Kaz Writer', openLibraryId: null }] })
    await env.DB.prepare("UPDATE authors SET country_code = '392', country_name = 'Japan' WHERE name = 'Kaz Writer'").run()
    await env.DB.prepare(
      `INSERT INTO recommendations (user_id, ol_work_id, rank, title, authors, reason, score) VALUES
         (?1, 'OL9W', 1, 'Pick', 'Kaz Writer', 'Because', 1), (?1, 'OL8W', 2, 'Unplaced', 'Nobody Known', 'Because', 1)`,
    )
      .bind(alex.id)
      .run()
    const map = (await api<CountriesResponse>(alex, 'GET', '/api/countries?scope=me')).body
    expect(map.toRead).toEqual([{ code: '392', name: 'Japan', books: [expect.objectContaining({ workId: 'OL9W', editionId: null, source: 'discover' })] }])
  })
})
