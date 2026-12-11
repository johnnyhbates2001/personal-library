import { describe, expect, it } from 'vitest'
import type { AddToLibraryResponse, BookDetail, StatsResponse } from '../shared/api'
import type { FolioExportV1 } from '../shared/export'
import { api, createWorld, seedEdition, type TestUser } from './helpers'

let work = 0
const book = (title: string) =>
  seedEdition({ title, pageCount: 300, authors: [{ name: `${title} Writer`, openLibraryId: null }], openLibraryWorkId: `OL${8800 + ++work}W`, workTitle: title })
const own = async (user: TestUser, editionId: string) => {
  const res = await api<AddToLibraryResponse>(user, 'POST', '/api/library', { editionId, owner: 'ours', allowAnotherCopy: true })
  expect(res.status).toBe(201)
}
const status = (user: TestUser, editionId: string, s: string) => api<BookDetail>(user, 'PUT', `/api/library/books/${editionId}/status`, { status: s, today: '2026-12-10' })
const mine = (b: BookDetail, user: TestUser) => b.readers.find((r) => r.userId === user.id)!
const stats = async (user: TestUser, year: number) => (await api<StatsResponse>(user, 'GET', `/api/stats?year=${year}`)).body

/** Read in June 2025 and rated 4. */
async function readLastYear(user: TestUser, editionId: string) {
  await status(user, editionId, 'read')
  expect((await api(user, 'PUT', `/api/library/books/${editionId}/dates`, { startedAt: Date.UTC(2025, 5, 1, 12), finishedAt: Date.UTC(2025, 5, 20, 12) })).status).toBe(200)
  await api(user, 'PUT', `/api/library/books/${editionId}/rating`, { rating: 4 })
}

describe('re-reads', () => {
  it('keeps the earlier read when you read a book again, and counts both', async () => {
    const { alex } = await createWorld()
    const a = await book('Twice Told')
    await own(alex, a)
    await readLastYear(alex, a)
    await api(alex, 'POST', `/api/library/books/${a}/sessions`, { day: '2025-06-10', startPage: 0, endPage: 280 })

    // Choosing Reading on a book finished long ago starts a re-read.
    const again = (await status(alex, a, 'reading')).body
    expect(mine(again, alex)).toMatchObject({ status: 'reading', finishedAt: null, rating: 4, progressPage: null })
    expect(again.pastReads).toEqual([{ id: expect.any(String), startedAt: Date.UTC(2025, 5, 1, 12), finishedAt: Date.UTC(2025, 5, 20, 12), rating: 4 }])

    // A session starts this read afresh, not from where the last one ended.
    await api(alex, 'POST', `/api/library/books/${a}/sessions`, { day: '2026-12-09', endPage: 40 })
    const withSession = (await api<BookDetail>(alex, 'GET', `/api/library/books/${a}`)).body
    expect(withSession.mySessions.find((s) => s.day === '2026-12-09')!.endPage).toBe(40)
    expect(withSession.mySessions.find((s) => s.day === '2026-12-09')!.pages).toBeNull()

    await status(alex, a, 'read')
    await api(alex, 'PUT', `/api/library/books/${a}/rating`, { rating: 5 })
    const thisYear = await stats(alex, 2026)
    expect(thisYear.booksRead).toBe(1)
    expect(thisYear.books[0]).toMatchObject({ title: 'Twice Told', rating: 5, reread: true })
    const lastYear = await stats(alex, 2025)
    expect(lastYear.booksRead).toBe(1)
    expect(lastYear.books[0]).toMatchObject({ rating: 4, reread: false })
    expect(thisYear.allTime.booksRead).toBe(2)

    // Both reads are in the export.
    const file = (await api<FolioExportV1>(alex, 'GET', '/api/export')).body
    expect(file.pastReads).toEqual([{ book: a, startedAt: '2025-06-01T12:00:00.000Z', finishedAt: '2025-06-20T12:00:00.000Z', rating: 4 }])
  })

  it('treats reading straight after marking read as a correction, and can be undone', async () => {
    const { alex } = await createWorld()
    const a = await book('Oops')
    await own(alex, a)
    await status(alex, a, 'read')
    expect((await status(alex, a, 'reading')).body.pastReads).toEqual([])

    // "Read it again", then "not re-reading after all".
    const b = await book('Changed my mind')
    await own(alex, b)
    await readLastYear(alex, b)
    expect((await api(alex, 'POST', `/api/library/books/${a}/reread`, {})).status).toBe(400)
    const started = (await api<BookDetail>(alex, 'POST', `/api/library/books/${b}/reread`, {})).body
    expect(started.pastReads).toHaveLength(1)
    await api(alex, 'PUT', `/api/library/books/${b}/progress`, { page: 30, today: '2026-12-10' })
    const back = (await api<BookDetail>(alex, 'DELETE', `/api/library/books/${b}/reread`)).body
    expect(back.pastReads).toEqual([])
    expect(mine(back, alex)).toMatchObject({ status: 'read', finishedAt: Date.UTC(2025, 5, 20, 12), rating: 4 })
    expect(back.mySessions).toEqual([])
    expect((await api(alex, 'DELETE', `/api/library/books/${b}/reread`)).status).toBe(400)
  })

  it('adds and removes earlier reads; only your own', async () => {
    const { alex, sam } = await createWorld()
    const a = await book('At School')
    await own(alex, a)
    expect((await api(alex, 'POST', `/api/library/books/${a}/past-reads`, { finishedAt: Date.UTC(2001, 4, 1, 12) })).status).toBe(400)
    await status(alex, a, 'read')
    const added = await api<BookDetail>(alex, 'POST', `/api/library/books/${a}/past-reads`, { finishedAt: Date.UTC(2001, 4, 1, 12), rating: 3 })
    expect(added.status).toBe(201)
    const undated = await api<BookDetail>(alex, 'POST', `/api/library/books/${a}/past-reads`, {})
    expect(undated.body.pastReads.map((r) => r.finishedAt)).toEqual([Date.UTC(2001, 4, 1, 12), null])
    expect((await api(alex, 'POST', `/api/library/books/${a}/past-reads`, { startedAt: Date.UTC(2002, 0, 2), finishedAt: Date.UTC(2002, 0, 1) })).status).toBe(400)
    expect((await stats(alex, 2001)).booksRead).toBe(1)
    expect((await stats(alex, 2026)).allTime.booksRead).toBe(3)

    const id = added.body.pastReads[0]!.id
    expect((await api(sam, 'DELETE', `/api/past-reads/${id}`)).status).toBe(404)
    // Your housemate doesn't see your earlier reads.
    expect((await api<BookDetail>(sam, 'GET', `/api/library/books/${a}`)).body.pastReads).toEqual([])
    const after = await api<BookDetail>(alex, 'DELETE', `/api/past-reads/${id}`)
    expect(after.body.pastReads).toHaveLength(1)
  })
})
