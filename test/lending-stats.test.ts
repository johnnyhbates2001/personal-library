import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { BookDetail, LibraryPage, LoansResponse, StatsResponse } from '../shared/api'
import { api, createWorld, seedEdition, type TestUser } from './helpers'

async function addCopy(user: TestUser, editionId: string, owner = 'me') {
  return (await api(user, 'POST', '/api/library', { editionId, owner })).body.copy as { id: string }
}

const lend = (user: TestUser, copyId: string, body: Record<string, unknown>) => api<BookDetail>(user, 'POST', `/api/library/copies/${copyId}/loans`, body)

describe('lending', () => {
  it('lends a copy, shows it on the book and in the library, and takes it back', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await seedEdition({ title: 'Lent' })
    await seedEdition({ title: 'Kept' }).then((id) => addCopy(alex, id))
    const copy = await addCopy(alex, editionId)

    const lent = await lend(sam, copy.id, { borrower: '  Kasia ', note: 'Loved the first one' })
    expect(lent.status).toBe(201)
    expect(lent.body.copies[0].loan).toMatchObject({ borrower: 'Kasia', lentByUserId: sam.id, note: 'Loved the first one' })

    const library = (await api<LibraryPage>(alex, 'GET', '/api/library?owner=lent')).body
    expect(library.books.map((b) => [b.title, b.copies[0].lentTo])).toEqual([['Lent', 'Kasia']])

    // Only one loan at a time.
    expect((await lend(alex, copy.id, { borrower: 'Tom' })).status).toBe(409)

    const loans = (await api<LoansResponse>(alex, 'GET', '/api/loans')).body
    expect(loans.active.map((l) => [l.title, l.borrower, l.copyId])).toEqual([['Lent', 'Kasia', copy.id]])

    const back = await api<BookDetail>(alex, 'POST', `/api/loans/${loans.active[0].id}/return`)
    expect(back.status).toBe(200)
    expect(back.body.copies[0].loan).toBeNull()
    expect((await api<LibraryPage>(alex, 'GET', '/api/library?owner=lent')).body.total).toBe(0)

    // Past borrowers are offered next time.
    const after = (await api<LoansResponse>(alex, 'GET', '/api/loans')).body
    expect(after).toEqual({ active: [], borrowers: ['Kasia'] })
    expect((await lend(alex, copy.id, { borrower: 'Tom' })).status).toBe(201)
  })

  it('checks the borrower and date', async () => {
    const { alex } = await createWorld()
    const copy = await addCopy(alex, await seedEdition())
    for (const bad of [{}, { borrower: '' }, { borrower: 'x'.repeat(81) }, { borrower: 'A', lentAt: Date.now() + 5 * 86_400_000 }, { borrower: 'A', lentAt: 'yesterday' }]) {
      expect((await lend(alex, copy.id, bad)).status).toBe(400)
    }
    const lentAt = Date.UTC(2025, 3, 1)
    expect((await lend(alex, copy.id, { borrower: 'A', lentAt })).body.copies[0].loan?.lentAt).toBe(lentAt)
  })

  it('stays inside the household', async () => {
    const { alex, eve } = await createWorld()
    const copy = await addCopy(alex, await seedEdition())
    expect((await lend(eve, copy.id, { borrower: 'Mallory' })).status).toBe(404)
    const lent = await lend(alex, copy.id, { borrower: 'Kasia' })
    const loanId = lent.body.copies[0].loan!.id
    expect((await api(eve, 'POST', `/api/loans/${loanId}/return`)).status).toBe(404)
    expect((await api<LoansResponse>(eve, 'GET', '/api/loans')).body).toEqual({ active: [], borrowers: [] })
  })

  it('goes with the copy when it is removed', async () => {
    const { alex } = await createWorld()
    const copy = await addCopy(alex, await seedEdition())
    await lend(alex, copy.id, { borrower: 'Kasia' })
    await api(alex, 'DELETE', `/api/library/copies/${copy.id}`)
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM loans WHERE copy_id = ?').bind(copy.id).first<{ n: number }>()
    expect(left!.n).toBe(0)
  })
})

describe('reading history', () => {
  it('keeps books you read but don’t own, visible to your housemate but off the shelf', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await seedEdition({ title: 'Borrowed from the library' })
    const res = await api<BookDetail>(alex, 'PUT', `/api/library/books/${editionId}/status`, { status: 'read' })
    expect(res.status).toBe(200)
    expect(res.body.copies).toEqual([])
    expect((await api<LibraryPage>(alex, 'GET', '/api/library')).body.total).toBe(0)
    const asSam = await api<BookDetail>(sam, 'GET', `/api/library/books/${editionId}`)
    expect(asSam.body.readers).toEqual([expect.objectContaining({ userId: alex.id, status: 'read' })])
  })
})

describe('reading stats', () => {
  const finish = async (user: TestUser, title: string, when: number | null, extra: { rating?: number; pages?: number; authors?: string } = {}) => {
    const editionId = await seedEdition({ title, pageCount: extra.pages ?? null, authors: [{ name: extra.authors ?? 'Someone', openLibraryId: null }] })
    await env.DB.prepare("INSERT INTO reading_states (user_id, edition_id, status, finished_at, rating, updated_at) VALUES (?, ?, 'read', ?, ?, 0)")
      .bind(user.id, editionId, when, extra.rating ?? null)
      .run()
    return editionId
  }

  it('summarises a year of reading', async () => {
    const { alex, sam, eve } = await createWorld()
    await finish(alex, 'Short', Date.UTC(2025, 0, 10, 12), { pages: 120, rating: 3, authors: 'Ann Leckie' })
    await finish(alex, 'Long', Date.UTC(2025, 2, 5, 12), { pages: 900, rating: 5, authors: 'Ann Leckie' })
    await finish(alex, 'Unknown length', Date.UTC(2025, 2, 20, 12), { authors: 'Becky Chambers' })
    await finish(alex, 'Last year', Date.UTC(2024, 6, 1, 12), { pages: 300 })
    await finish(alex, 'No date', null, { pages: 200 })
    await finish(sam, 'Sams', Date.UTC(2025, 4, 1, 12), { pages: 250 })
    await finish(eve, 'Eves', Date.UTC(2025, 4, 1, 12), { pages: 999 })
    expect((await api(alex, 'PUT', '/api/stats/goal', { year: 2025, target: 12 })).status).toBe(204)

    const res = await api<StatsResponse>(alex, 'GET', '/api/stats?year=2025&tz=0')
    expect(res.status).toBe(200)
    const s = res.body
    expect(s).toMatchObject({ year: 2025, goal: 12, booksRead: 3, pagesRead: 1020, booksWithoutPages: 1, averageRating: 4, ratings: [0, 0, 1, 0, 1] })
    expect(s.years).toEqual(expect.arrayContaining([2025, 2024]))
    expect(s.byMonth.slice(0, 4)).toEqual([1, 0, 2, 0])
    expect(s.topAuthors[0]).toEqual({ name: 'Ann Leckie', count: 2 })
    expect(s.highlights.longest?.title).toBe('Long')
    expect(s.highlights.shortest?.title).toBe('Short')
    expect(s.highlights.favourite?.title).toBe('Long')
    expect(s.highlights.first?.title).toBe('Short')
    expect(s.highlights.latest?.title).toBe('Unknown length')
    expect(s.books.map((b) => b.title)).toEqual(['Unknown length', 'Long', 'Short'])
    expect(s.undated.map((b) => b.title)).toEqual(['No date'])
    expect(s.allTime).toEqual({ booksRead: 5, pagesRead: 1520 })
    expect(s.household).toEqual([{ memberId: sam.id, booksRead: 1, pagesRead: 250 }])
  })

  it('shows the shelf at a glance and a calendar of reading days', async () => {
    const { alex, sam, eve } = await createWorld()
    const shelf = async (title: string, pages: number | null, owner: 'me' | 'ours' = 'ours', who = alex) => {
      const editionId = await seedEdition({ title, pageCount: pages })
      expect((await api(who, 'POST', '/api/library', { editionId, owner })).status).toBe(201)
      return editionId
    }
    const a = await shelf('Glance A', 200)
    const b = await shelf('Glance B', 400, 'me')
    await shelf('Glance B again', null)
    expect((await api(sam, 'POST', '/api/library', { editionId: b, owner: 'me', allowAnotherCopy: true })).status).toBe(201) // a second copy
    await shelf('Eve’s book', 999, 'me', eve)
    await env.DB.prepare("UPDATE library_items SET special_tags = 'signed' WHERE edition_id = ? AND owner_user_id = ?").bind(b, sam.id).run()
    const state = (user: TestUser, editionId: string, status: string, started: number | null, finished: number | null) =>
      env.DB.prepare('INSERT OR REPLACE INTO reading_states (user_id, edition_id, status, started_at, finished_at, updated_at) VALUES (?, ?, ?, ?, ?, 0)')
        .bind(user.id, editionId, status, started, finished)
        .run()
    await state(alex, a, 'read', Date.UTC(2025, 1, 1, 9), Date.UTC(2025, 1, 14, 21))
    await state(alex, b, 'reading', Date.UTC(2025, 1, 14, 22), null)
    await state(sam, a, 'read', null, Date.UTC(2025, 1, 2))
    // Read but not on the shelf: in the calendar, not in the shelf counts.
    await finish(alex, 'Library loan', Date.UTC(2025, 5, 3, 12))

    const s = (await api<StatsResponse>(alex, 'GET', '/api/stats?year=2025&tz=0')).body
    expect(s.library).toMatchObject({ books: 3, copies: 4, special: 1, averagePages: 300 })
    expect(s.library.readers).toEqual([
      { memberId: alex.id, read: 1, reading: 1 },
      { memberId: sam.id, read: 1, reading: 0 },
    ])
    expect(s.activity).toEqual([
      { date: '2025-02-01', started: [{ editionId: a, title: 'Glance A' }], finished: [], read: [] },
      { date: '2025-02-14', started: [{ editionId: b, title: 'Glance B' }], finished: [{ editionId: a, title: 'Glance A' }], read: [] },
      { date: '2025-06-03', started: [], finished: [expect.objectContaining({ title: 'Library loan' })], read: [] },
    ])
    // Days follow the reader's time zone: 22:00 UTC on the 14th is the 15th in Tokyo.
    const tokyo = (await api<StatsResponse>(alex, 'GET', '/api/stats?year=2025&tz=-540')).body
    expect(tokyo.activity.map((d) => d.date)).toEqual(['2025-02-01', '2025-02-15', '2025-06-03'])
    expect((await api<StatsResponse>(alex, 'GET', '/api/stats?year=2024&tz=0')).body.activity).toEqual([])
  })

  it('counts a book finished late on New Year’s Eve in the reader’s own time zone', async () => {
    const { alex } = await createWorld()
    // 23:30 on 31 Dec in New York is 04:30 UTC on 1 Jan.
    await finish(alex, 'Party book', Date.UTC(2026, 0, 1, 4, 30))
    expect((await api<StatsResponse>(alex, 'GET', '/api/stats?year=2025&tz=300')).body.booksRead).toBe(1)
    expect((await api<StatsResponse>(alex, 'GET', '/api/stats?year=2025&tz=0')).body.booksRead).toBe(0)
  })

  it('sets and clears a goal, and checks input', async () => {
    const { alex } = await createWorld()
    for (const bad of [{ year: 2025, target: 0 }, { year: 2025, target: 2.5 }, { year: 'soon', target: 3 }, { year: 2025, target: '3' }]) {
      expect((await api(alex, 'PUT', '/api/stats/goal', bad)).status).toBe(400)
    }
    await api(alex, 'PUT', '/api/stats/goal', { year: 2025, target: 20 })
    await api(alex, 'PUT', '/api/stats/goal', { year: 2025, target: null })
    expect((await api<StatsResponse>(alex, 'GET', '/api/stats?year=2025')).body.goal).toBeNull()
    expect((await api(alex, 'GET', '/api/stats?tz=9999')).status).toBe(400)
  })
})
