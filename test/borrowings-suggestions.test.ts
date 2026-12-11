import { afterEach, describe, expect, it } from 'vitest'
import type { AddToLibraryResponse, BookDetail, StatsResponse, SuggestionsResponse, UpNextResponse } from '../shared/api'
import type { FolioExportV1 } from '../shared/export'
import type { ImportBook, ImportResponse } from '../shared/importCsv'
import { parseImport } from '../shared/importCsv'
import { dueLabel } from '../src/lib/format'
import { api, createWorld, seedEdition, stubFetch, type TestUser } from './helpers'

let work = 0
const book = (title: string) =>
  seedEdition({ title, pageCount: 250, authors: [{ name: `${title} Writer`, openLibraryId: null }], openLibraryWorkId: `OL${7700 + ++work}W`, workTitle: title })
const own = async (user: TestUser, editionId: string) => {
  const res = await api<AddToLibraryResponse>(user, 'POST', '/api/library', { editionId, owner: 'ours', allowAnotherCopy: true })
  expect(res.status).toBe(201)
}
const detail = async (user: TestUser, editionId: string) => api<BookDetail>(user, 'GET', `/api/library/books/${editionId}`)
const borrow = (user: TestUser, editionId: string, body: object) => api<BookDetail>(user, 'POST', `/api/library/books/${editionId}/borrowings`, body)

let restore: (() => void) | undefined
afterEach(() => {
  restore?.()
  restore = undefined
})

describe('books we’ve borrowed', () => {
  it('borrows, shows on Up Next and the book page, and is given back', async () => {
    const { alex, sam, eve } = await createWorld()
    const a = await book('From the Library')
    const b = await book('From a Friend')

    // A book nobody in the household has seen before.
    expect((await detail(alex, a)).status).toBe(404)
    const borrowed = await borrow(alex, a, { lender: 'Central Library', dueOn: '2027-01-08', note: 'Renewed once' })
    expect(borrowed.status).toBe(201)
    expect(borrowed.body.borrowings).toEqual([
      { id: expect.any(String), userId: alex.id, lender: 'Central Library', borrowedAt: expect.any(Number), dueOn: '2027-01-08', returnedAt: null, note: 'Renewed once' },
    ])
    // Borrowing it again before it's back is a mistake.
    expect((await borrow(alex, a, { lender: 'Central Library' })).status).toBe(409)
    await borrow(alex, b, { lender: 'Jo' })

    // Your housemate sees it on the book page; someone outside doesn't.
    expect((await detail(sam, a)).body.borrowings[0]).toMatchObject({ userId: alex.id, lender: 'Central Library' })
    expect((await detail(eve, a)).status).toBe(404)

    // Up Next lists them, soonest due first (no due date last).
    const upNext = (await api<UpNextResponse>(alex, 'GET', '/api/up-next')).body
    expect(upNext.borrowed.map((x) => [x.title, x.lender, x.dueOn])).toEqual([
      ['From the Library', 'Central Library', '2027-01-08'],
      ['From a Friend', 'Jo', null],
    ])
    expect((await api<UpNextResponse>(sam, 'GET', '/api/up-next')).body.borrowed).toEqual([])
    expect((await api<{ lenders: string[] }>(sam, 'GET', '/api/borrowings/lenders')).body.lenders).toEqual(['Jo', 'Central Library'])

    // Only the borrower changes it.
    const id = borrowed.body.borrowings[0]!.id
    expect((await api(sam, 'PATCH', `/api/borrowings/${id}`, { dueOn: '2027-02-01' })).status).toBe(404)
    expect((await api(sam, 'POST', `/api/borrowings/${id}/return`)).status).toBe(404)
    const renewed = await api<BookDetail>(alex, 'PATCH', `/api/borrowings/${id}`, { dueOn: '2027-02-01', note: '' })
    expect(renewed.body.borrowings[0]).toMatchObject({ dueOn: '2027-02-01', note: null, lender: 'Central Library' })
    expect((await api(alex, 'PATCH', `/api/borrowings/${id}`, { dueOn: '1 Feb' })).status).toBe(400)
    const noDue = await api<BookDetail>(alex, 'PATCH', `/api/borrowings/${id}`, { dueOn: '' })
    expect(noDue.body.borrowings[0]!.dueOn).toBeNull()

    // Given back: off Up Next, kept on the book page as history, and you can borrow it again.
    const back = await api<BookDetail>(alex, 'POST', `/api/borrowings/${id}/return`)
    expect(back.body.borrowings[0]!.returnedAt).toEqual(expect.any(Number))
    expect((await api<UpNextResponse>(alex, 'GET', '/api/up-next')).body.borrowed.map((x) => x.title)).toEqual(['From a Friend'])
    expect((await borrow(alex, a, { lender: 'Central Library' })).status).toBe(201)

    // In the export.
    const file = (await api<FolioExportV1>(alex, 'GET', '/api/export')).body
    expect(file.borrowings).toHaveLength(3)
    expect(file.borrowings!.find((x) => x.returnedAt)).toMatchObject({ book: a, lender: 'Central Library', dueOn: null })

    // Deleting one entered by mistake.
    const jo = (await detail(alex, b)).body.borrowings[0]!.id
    expect((await api<BookDetail>(alex, 'DELETE', `/api/borrowings/${jo}`)).body.borrowings).toEqual([])
  })

  it('checks what it’s given', async () => {
    const { alex } = await createWorld()
    const a = await book('Checked')
    for (const bad of [{}, { lender: '' }, { lender: 'x'.repeat(81) }, { lender: 'A', dueOn: '2027-02-30' }, { lender: 'A', note: 'x'.repeat(301) }]) {
      expect((await borrow(alex, a, bad)).status).toBe(400)
    }
    expect((await borrow(alex, '00000000-0000-4000-8000-000000000000', { lender: 'A' })).status).toBe(404)
  })

  it('says when it’s due', () => {
    expect(dueLabel('2026-12-11', '2026-12-11')).toEqual({ text: 'Due today', tone: 'soon' })
    expect(dueLabel('2026-12-12', '2026-12-11')).toEqual({ text: 'Due tomorrow', tone: 'soon' })
    expect(dueLabel('2026-12-16', '2026-12-11')).toEqual({ text: 'Due in 5 days', tone: 'soon' })
    expect(dueLabel('2027-01-20', '2026-12-11').tone).toBe('later')
    expect(dueLabel('2026-12-10', '2026-12-11')).toEqual({ text: '1 day overdue', tone: 'overdue' })
    expect(dueLabel('2026-12-01', '2026-12-11')).toEqual({ text: '10 days overdue', tone: 'overdue' })
  })
})

describe('“You’d like this”', () => {
  it('suggests a book to your housemate, who sees it in Discover', async () => {
    const { alex, sam, eve } = await createWorld()
    const a = await book('Must Read')
    await own(alex, a)

    const sent = await api<BookDetail>(alex, 'POST', `/api/library/books/${a}/suggestions`, { toUserId: sam.id, message: 'The ending!' })
    expect(sent.status).toBe(201)
    expect(sent.body.suggestions).toEqual([{ id: expect.any(String), fromUserId: alex.id, toUserId: sam.id, message: 'The ending!', createdAt: expect.any(Number) }])
    expect((await api(alex, 'POST', `/api/library/books/${a}/suggestions`, { toUserId: sam.id })).status).toBe(409)
    // Not to yourself, not outside the household, not a book you can't see.
    expect((await api(alex, 'POST', `/api/library/books/${a}/suggestions`, { toUserId: alex.id })).status).toBe(400)
    expect((await api(alex, 'POST', `/api/library/books/${a}/suggestions`, { toUserId: eve.id })).status).toBe(400)
    expect((await api(eve, 'POST', `/api/library/books/${a}/suggestions`, { toUserId: alex.id })).status).toBe(404)
    expect((await api(alex, 'POST', `/api/library/books/${a}/suggestions`, { toUserId: sam.id, message: 'x'.repeat(281) })).status).toBe(400)

    const forSam = (await api<SuggestionsResponse>(sam, 'GET', '/api/suggestions')).body.received
    expect(forSam).toEqual([
      expect.objectContaining({ fromUserId: alex.id, editionId: a, title: 'Must Read', message: 'The ending!', owned: true, inMyUpNext: false, onMyWishlist: false, myStatus: 'unread' }),
    ])
    expect((await api<SuggestionsResponse>(alex, 'GET', '/api/suggestions')).body.received).toEqual([])
    expect((await detail(sam, a)).body.suggestions).toHaveLength(1)

    // Once Sam has read it, it leaves Discover.
    await api(sam, 'PUT', `/api/library/books/${a}/status`, { status: 'read', today: '2026-12-10' })
    expect((await api<SuggestionsResponse>(sam, 'GET', '/api/suggestions')).body.received).toEqual([])
    await api(sam, 'PUT', `/api/library/books/${a}/status`, { status: 'unread', today: '2026-12-10' })

    // Dismissed by Sam (or taken back by Alex), it's gone for both; Eve can't touch it.
    const id = forSam[0]!.id
    expect((await api(eve, 'DELETE', `/api/suggestions/${id}`)).status).toBe(404)
    expect((await api(sam, 'DELETE', `/api/suggestions/${id}`)).status).toBe(204)
    expect((await api(sam, 'DELETE', `/api/suggestions/${id}`)).status).toBe(404)
    expect((await detail(alex, a)).body.suggestions).toEqual([])
    // And it can be suggested again.
    expect((await api(alex, 'POST', `/api/library/books/${a}/suggestions`, { toUserId: sam.id })).status).toBe(201)
  })
})

describe('Goodreads Read Count', () => {
  it('reads the column and adds undated earlier reads, once', async () => {
    const csv = [
      'Book Id,Title,Author,Additional Authors,ISBN,ISBN13,My Rating,Number of Pages,Date Read,Exclusive Shelf,Owned Copies,Read Count',
      '1,Comfort Read,Some Writer,,,,5,200,2026/03/01,read,0,3',
      '2,Once Only,Some Writer,,,,4,200,2026/03/02,read,0,1',
      '3,Someday,Some Writer,,,,0,200,,to-read,0,0',
    ].join('\n')
    const parsed = parseImport(csv)
    expect(parsed.books.map((b) => b.readCount)).toEqual([3, 1, 0])

    const { alex } = await createWorld()
    const stub = stubFetch({ 'https://openlibrary.org/search.json': () => Response.json({ docs: [] }) })
    restore = stub.restore
    const run = (books: ImportBook[]) => api<ImportResponse>(alex, 'POST', '/api/import', { books, addOwned: false })
    const first = await run(parsed.books.slice(0, 2))
    expect(first.status).toBe(200)
    const comfort = first.body.results[0]!.editionId!
    const pastReads = (await detail(alex, comfort)).body.pastReads
    expect(pastReads).toHaveLength(2)
    expect(pastReads.every((r) => r.finishedAt === null && r.startedAt === null)).toBe(true)
    expect((await detail(alex, first.body.results[1]!.editionId!)).body.pastReads).toEqual([])

    // Importing the same file again doesn't add more.
    await run(parsed.books.slice(0, 2))
    expect((await detail(alex, comfort)).body.pastReads).toHaveLength(2)
    const stats = (await api<StatsResponse>(alex, 'GET', '/api/stats?year=2026')).body
    expect(stats.booksRead).toBe(2)
    expect(stats.allTime.booksRead).toBe(4)
  })
})

describe('On this day', () => {
  it('finds books finished around today in earlier years', async () => {
    const { alex } = await createWorld()
    const day = 86_400_000
    const finish = async (title: string, at: number, rating?: number) => {
      const id = await book(title)
      await own(alex, id)
      await api(alex, 'PUT', `/api/library/books/${id}/status`, { status: 'read', today: '2026-12-10' })
      expect((await api(alex, 'PUT', `/api/library/books/${id}/dates`, { finishedAt: at })).status).toBe(200)
      if (rating) await api(alex, 'PUT', `/api/library/books/${id}/rating`, { rating })
    }
    const now = Date.now()
    const yearAgo = new Date(now)
    yearAgo.setUTCFullYear(yearAgo.getUTCFullYear() - 1)
    const twoYearsAgo = new Date(now)
    twoYearsAgo.setUTCFullYear(twoYearsAgo.getUTCFullYear() - 2)
    await finish('A Year Ago', yearAgo.getTime(), 5)
    await finish('Two Years Back', twoYearsAgo.getTime() - 2 * day)
    await finish('Last Week', now - 2 * day)
    await finish('Too Far', yearAgo.getTime() - 20 * day)

    const stats = (await api<StatsResponse>(alex, 'GET', '/api/stats?tz=0')).body
    expect(stats.onThisDay.map((m) => [m.book.title, m.yearsAgo, m.daysOff])).toEqual([
      ['A Year Ago', 1, 0],
      ['Two Years Back', 2, 2],
    ])
    expect(stats.onThisDay[0]!.book.rating).toBe(5)
  })
})
