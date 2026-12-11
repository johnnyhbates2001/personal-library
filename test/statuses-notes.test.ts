import { describe, expect, it } from 'vitest'
import type { AddToLibraryResponse, BookDetail, LibraryPage, PickResponse, StatsResponse, UpNextResponse } from '../shared/api'
import { api, createWorld, seedEdition, type TestUser } from './helpers'

let work = 0
const book = (title: string) =>
  seedEdition({ title, pageCount: 300, authors: [{ name: `${title} Writer`, openLibraryId: null }], openLibraryWorkId: `OL${8600 + ++work}W`, workTitle: title })
const own = async (user: TestUser, editionId: string) => {
  const res = await api<AddToLibraryResponse>(user, 'POST', '/api/library', { editionId, owner: 'ours', allowAnotherCopy: true })
  expect(res.status).toBe(201)
}
const status = (user: TestUser, editionId: string, s: string) => api<BookDetail>(user, 'PUT', `/api/library/books/${editionId}/status`, { status: s, today: '2026-12-10' })
const mine = (b: BookDetail, user: TestUser) => b.readers.find((r) => r.userId === user.id)!

describe('paused and did not finish', () => {
  it('keeps the start and page, and stays out of read counts', async () => {
    const { alex } = await createWorld()
    const a = await book('Slow going')
    await own(alex, a)
    await status(alex, a, 'reading')
    await api(alex, 'PUT', `/api/library/books/${a}/progress`, { page: 120, today: '2026-12-10' })
    await api(alex, 'POST', '/api/up-next', { editionId: a })

    const paused = await status(alex, a, 'paused')
    expect(paused.status).toBe(200)
    const p = mine(paused.body, alex)
    expect(p.status).toBe('paused')
    expect(p.progressPage).toBe(120)
    expect(p.startedAt).not.toBeNull()

    // It waits on Up Next, in its own group (and stays on the list).
    const un = (await api<UpNextResponse>(alex, 'GET', '/api/up-next')).body
    expect(un.paused.map((b) => [b.title, b.progressPage])).toEqual([['Slow going', 120]])
    expect(un.mine).toHaveLength(1)

    // Moving the page picks it up again, keeping the start.
    const resumed = await api<BookDetail>(alex, 'PUT', `/api/library/books/${a}/progress`, { page: 130, today: '2026-12-11' })
    expect(mine(resumed.body, alex).status).toBe('reading')
    expect(mine(resumed.body, alex).startedAt).toBe(p.startedAt)

    // Giving up: records when, keeps the page, leaves Up Next.
    const dnf = await status(alex, a, 'did_not_finish')
    const d = mine(dnf.body, alex)
    expect(d.status).toBe('did_not_finish')
    expect(d.finishedAt).not.toBeNull()
    expect(d.progressPage).toBe(130)
    expect((await api<UpNextResponse>(alex, 'GET', '/api/up-next')).body.mine).toHaveLength(0)

    // The stop date can be corrected.
    const when = Date.UTC(2026, 10, 30, 12)
    expect((await api(alex, 'PUT', `/api/library/books/${a}/dates`, { startedAt: Date.UTC(2026, 10, 1, 12), finishedAt: when })).status).toBe(200)

    // Not read: no book this year; Pick leaves it out.
    const stats = (await api<StatsResponse>(alex, 'GET', '/api/stats?year=2026')).body
    expect(stats.booksRead).toBe(0)
    const pick = (await api<PickResponse>(alex, 'GET', '/api/library/pick?who=me')).body
    expect(pick.matches).toBe(0)

    // The Library can find each.
    const lib = (await api<LibraryPage>(alex, 'GET', '/api/library?status=did_not_finish')).body
    expect(lib.books.map((b) => b.title)).toEqual(['Slow going'])
  })

  it('filters for the household: unread by both, read by them and not me', async () => {
    const { alex, sam } = await createWorld()
    const [x, y, z] = [await book('Nobody'), await book('Sam read'), await book('Both read')]
    for (const e of [x, y, z]) await own(alex, e)
    await status(sam, y, 'read')
    await status(sam, z, 'read')
    await status(alex, z, 'read')
    const titles = async (s: string) => (await api<LibraryPage>(alex, 'GET', `/api/library?status=${s}&sort=title`)).body.books.map((b) => b.title)
    expect(await titles('unread_by_all')).toEqual(['Nobody'])
    expect(await titles('read_by_others')).toEqual(['Sam read'])
  })
})

describe('notes and quotes', () => {
  it('are yours to change and your housemate’s to read', async () => {
    const { alex, sam, eve } = await createWorld()
    const a = await book('Quotable')
    await own(alex, a)
    const added = await api<BookDetail>(alex, 'POST', `/api/library/books/${a}/notes`, { kind: 'quote', body: '  It was a bright cold day.  ', page: 1 })
    expect(added.status).toBe(201)
    expect(added.body.notes).toMatchObject([{ kind: 'quote', body: 'It was a bright cold day.', page: 1, userId: alex.id }])
    const id = added.body.notes[0]!.id
    await api(sam, 'POST', `/api/library/books/${a}/notes`, { kind: 'note', body: 'Lend to Mum' })

    const seen = (await api<BookDetail>(sam, 'GET', `/api/library/books/${a}`)).body.notes
    expect(seen.map((n) => n.body)).toEqual(['It was a bright cold day.', 'Lend to Mum'])

    // Only the writer can change or delete a note.
    expect((await api(sam, 'PATCH', `/api/notes/${id}`, { body: 'changed' })).status).toBe(404)
    expect((await api(sam, 'DELETE', `/api/notes/${id}`)).status).toBe(404)
    const edited = await api<BookDetail>(alex, 'PATCH', `/api/notes/${id}`, { body: 'It was a bright cold day in April.', page: 3 })
    expect(edited.body.notes[0]).toMatchObject({ body: 'It was a bright cold day in April.', page: 3 })

    // Another household can't add to or see the book.
    expect((await api(eve, 'POST', `/api/library/books/${a}/notes`, { body: 'hi' })).status).toBe(404)
    expect((await api(alex, 'POST', `/api/library/books/${a}/notes`, { body: '   ' })).status).toBe(400)

    // Your notes go in your export; your housemate's don't.
    const exported = (await api(alex, 'GET', '/api/export')).body
    expect(exported.notes.map((n: { text: string }) => n.text)).toEqual(['It was a bright cold day in April.'])

    expect((await api<BookDetail>(alex, 'DELETE', `/api/notes/${id}`)).body.notes).toHaveLength(1)
  })
})
