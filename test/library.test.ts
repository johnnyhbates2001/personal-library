import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { BookDetail, LibraryPage } from '../shared/api'
import { api, createWorld, seedEdition, type TestUser } from './helpers'

async function add(user: TestUser, editionId: string, owner = 'me', allowAnotherCopy = false) {
  return api(user, 'POST', '/api/library', { editionId, owner, allowAnotherCopy })
}

async function list(user: TestUser, query = '') {
  return (await api<LibraryPage>(user, 'GET', `/api/library${query}`)).body
}

describe('adding books', () => {
  it('adds an edition to the household shelf as unread', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await seedEdition({ title: 'The Hobbit' })
    const res = await add(alex, editionId)
    expect(res.status).toBe(201)
    expect(res.body.copy.ownerUserId).toBe(alex.id)

    // Both people in the household see it.
    for (const user of [alex, sam]) {
      const page = await list(user)
      expect(page.total).toBe(1)
      expect(page.books[0].title).toBe('The Hobbit')
      expect(page.books[0].readers).toEqual([])
    }
  })

  it('refuses a duplicate copy for the same owner', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    await add(alex, editionId)
    const again = await add(alex, editionId, 'me', true)
    expect(again.status).toBe(409)
    expect(again.body.error.code).toBe('already_owned')
    expect((await list(alex)).total).toBe(1)
  })

  it('asks before adding a second copy someone else in the household owns', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await seedEdition()
    await add(alex, editionId)

    const asked = await add(sam, editionId)
    expect(asked.status).toBe(409)
    expect(asked.body.error.details.copies).toHaveLength(1)

    const confirmed = await add(sam, editionId, 'me', true)
    expect(confirmed.status).toBe(201)

    // Still one tile, with both copies on it.
    const page = await list(alex)
    expect(page.total).toBe(1)
    expect(page.books[0].copies.map((c) => c.ownerUserId).sort()).toEqual([alex.id, sam.id].sort())
  })

  it('allows only one shared ("Ours") copy', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await seedEdition()
    expect((await add(alex, editionId, 'ours')).status).toBe(201)
    expect((await add(sam, editionId, 'ours', true)).status).toBe(409)
  })

  it('can add a book for a housemate, but not for a stranger', async () => {
    const { alex, sam, eve } = await createWorld()
    const editionId = await seedEdition()
    const forSam = await add(alex, editionId, `member:${sam.id}`)
    expect(forSam.status).toBe(201)
    expect(forSam.body.copy.ownerUserId).toBe(sam.id)
    const forEve = await add(alex, await seedEdition(), `member:${eve.id}`)
    expect(forEve.status).toBe(400)
  })

  it('treats different editions of the same work as different books', async () => {
    const { alex } = await createWorld()
    const paperback = await seedEdition({ title: 'The Hobbit', isbn13: '9780261102217', openLibraryWorkId: 'OL262758W', physicalFormat: 'Paperback' })
    const hardback = await seedEdition({ title: 'The Hobbit', isbn13: '9780547928227', openLibraryWorkId: 'OL262758W', physicalFormat: 'Hardcover' })
    expect(paperback).not.toBe(hardback)
    expect((await add(alex, paperback)).status).toBe(201)
    expect((await add(alex, hardback)).status).toBe(201)
    expect((await list(alex)).total).toBe(2)

    // Both editions point at the one work.
    const works = await env.DB.prepare('SELECT COUNT(DISTINCT work_id) AS n FROM editions WHERE work_id IS NOT NULL').first<{ n: number }>()
    expect(works!.n).toBe(1)
  })
})

describe('ownership filters', () => {
  it('filters by mine, a housemate, and ours', async () => {
    const { alex, sam } = await createWorld()
    const mine = await seedEdition({ title: 'Mine' })
    const hers = await seedEdition({ title: 'Hers' })
    const ours = await seedEdition({ title: 'Ours' })
    await add(alex, mine)
    await add(sam, hers)
    await add(alex, ours, 'ours')

    const titles = async (q: string) => (await list(alex, q)).books.map((b) => b.title).sort()
    expect(await titles('')).toEqual(['Hers', 'Mine', 'Ours'])
    expect(await titles('?owner=mine')).toEqual(['Mine'])
    expect(await titles(`?owner=member:${sam.id}`)).toEqual(['Hers'])
    expect(await titles('?owner=ours')).toEqual(['Ours'])
  })
})

describe('privacy between households', () => {
  it('keeps each household’s library private', async () => {
    const { alex, eve } = await createWorld()
    const editionId = await seedEdition()
    const { body } = await add(alex, editionId)

    expect((await list(eve)).total).toBe(0)
    expect((await api(eve, 'GET', `/api/library/books/${editionId}`)).status).toBe(404)
    expect((await api(eve, 'DELETE', `/api/library/copies/${body.copy.id}`)).status).toBe(404)
    expect((await api(eve, 'PATCH', `/api/library/books/${editionId}`, { title: 'Hacked' })).status).toBe(404)
    expect((await api(eve, 'PATCH', `/api/library/copies/${body.copy.id}`, { owner: 'me' })).status).toBe(404)

    // Eve can log the same book in her own reading history, but sees nothing of Alex's
    // copy, and Alex sees nothing of her reading.
    const evesView = await api<BookDetail>(eve, 'PUT', `/api/library/books/${editionId}/status`, { status: 'read' })
    expect(evesView.status).toBe(200)
    expect(evesView.body.copies).toEqual([])
    expect(evesView.body.readers.map((r) => r.userId)).toEqual([eve.id])
    expect((await api<BookDetail>(alex, 'GET', `/api/library/books/${editionId}`)).body.readers).toEqual([])
    expect((await list(eve)).total).toBe(0)
  })

  it('lets two households own the same edition independently', async () => {
    const { alex, eve } = await createWorld()
    const editionId = await seedEdition()
    expect((await add(alex, editionId)).status).toBe(201)
    expect((await add(eve, editionId)).status).toBe(201)

    // Removing it from one household leaves the other, and the shared edition, alone.
    const alexCopy = (await api<BookDetail>(alex, 'GET', `/api/library/books/${editionId}`)).body.copies[0]
    expect((await api(alex, 'DELETE', `/api/library/copies/${alexCopy.id}`)).status).toBe(200)
    expect((await list(alex)).total).toBe(0)
    expect((await list(eve)).total).toBe(1)
    const edition = await env.DB.prepare('SELECT id FROM editions WHERE id = ?').bind(editionId).first()
    expect(edition).not.toBeNull()
  })
})

describe('changing and removing copies', () => {
  it('lets you remove your own or a shared copy, not a housemate’s', async () => {
    const { alex, sam } = await createWorld()
    const samsBook = await seedEdition()
    const sharedBook = await seedEdition()
    const samCopy = (await add(sam, samsBook)).body.copy
    const sharedCopy = (await add(sam, sharedBook, 'ours')).body.copy

    expect((await api(alex, 'DELETE', `/api/library/copies/${samCopy.id}`)).status).toBe(403)
    expect((await api(alex, 'DELETE', `/api/library/copies/${sharedCopy.id}`)).status).toBe(200)
    expect((await api(sam, 'DELETE', `/api/library/copies/${samCopy.id}`)).status).toBe(200)
  })

  it('changes who owns a copy', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await seedEdition()
    const copy = (await add(alex, editionId)).body.copy
    const res = await api<BookDetail>(alex, 'PATCH', `/api/library/copies/${copy.id}`, { owner: 'ours' })
    expect(res.status).toBe(200)
    expect(res.body.copies[0].ownerUserId).toBeNull()
    // Now shared, Sam can claim it.
    const claimed = await api<BookDetail>(sam, 'PATCH', `/api/library/copies/${copy.id}`, { owner: 'me' })
    expect(claimed.body.copies[0].ownerUserId).toBe(sam.id)
    // And it's no longer Alex's to change.
    expect((await api(alex, 'PATCH', `/api/library/copies/${copy.id}`, { owner: 'me' })).status).toBe(403)
  })

  it('cleans up Up Next, reading states and corrections when the last copy goes', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await seedEdition({ title: 'Original' })
    const alexCopy = (await add(alex, editionId)).body.copy
    const samCopy = (await add(sam, editionId, 'me', true)).body.copy

    await api(alex, 'POST', '/api/up-next', { editionId })
    await api(sam, 'POST', '/api/up-next', { editionId })
    await api(alex, 'PUT', `/api/library/books/${editionId}/status`, { status: 'reading' })
    await api(alex, 'PATCH', `/api/library/books/${editionId}`, { title: 'Corrected' })

    const count = async (sql: string) => (await env.DB.prepare(sql).bind(editionId).first<{ n: number }>())!.n

    // One copy left: nothing personal is removed.
    await api(alex, 'DELETE', `/api/library/copies/${alexCopy.id}`)
    expect(await count('SELECT COUNT(*) AS n FROM up_next_entries WHERE edition_id = ?')).toBe(2)
    expect(await count('SELECT COUNT(*) AS n FROM reading_states WHERE edition_id = ?')).toBe(1)

    // An unread, unrated state means nothing once the book has gone.
    await env.DB.prepare("INSERT INTO reading_states (user_id, edition_id, status, updated_at) VALUES (?, ?, 'unread', 0)").bind(sam.id, editionId).run()

    // Last copy gone: Up Next goes, but Alex's reading stays as history (with the
    // household's corrections, so it keeps its corrected title).
    await api(sam, 'DELETE', `/api/library/copies/${samCopy.id}`)
    expect(await count('SELECT COUNT(*) AS n FROM up_next_entries WHERE edition_id = ?')).toBe(0)
    expect(await count('SELECT COUNT(*) AS n FROM reading_states WHERE edition_id = ?')).toBe(1)
    expect(await count('SELECT COUNT(*) AS n FROM household_edition_overrides WHERE edition_id = ?')).toBe(1)
    expect((await api<BookDetail>(alex, 'GET', `/api/library/books/${editionId}`)).body.edition.title).toBe('Corrected')

    // Once that history is cleared too, the corrections go.
    await api(alex, 'PUT', `/api/library/books/${editionId}/status`, { status: 'unread' })
    expect(await count('SELECT COUNT(*) AS n FROM reading_states WHERE edition_id = ?')).toBe(0)
    expect((await api(alex, 'GET', `/api/library/books/${editionId}`)).status).toBe(404)
    expect(await count('SELECT COUNT(*) AS n FROM editions WHERE id = ?')).toBe(1)
  })
})

describe('reading status', () => {
  it('is tracked separately for each person', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await seedEdition()
    await add(alex, editionId)

    // Sam can read Alex's book.
    const res = await api<BookDetail>(sam, 'PUT', `/api/library/books/${editionId}/status`, { status: 'reading' })
    expect(res.status).toBe(200)
    expect(res.body.readers).toEqual([expect.objectContaining({ userId: sam.id, status: 'reading' })])

    expect((await list(alex, '?status=unread')).total).toBe(1)
    expect((await list(sam, '?status=reading')).total).toBe(1)
    expect((await list(sam, '?status=unread')).total).toBe(0)
  })

  it('records when a book was started and finished', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    await add(alex, editionId)
    const reading = (await api<BookDetail>(alex, 'PUT', `/api/library/books/${editionId}/status`, { status: 'reading' })).body.readers[0]
    expect(reading.startedAt).not.toBeNull()
    expect(reading.finishedAt).toBeNull()
    const read = (await api<BookDetail>(alex, 'PUT', `/api/library/books/${editionId}/status`, { status: 'read' })).body.readers[0]
    expect(read.startedAt).toBe(reading.startedAt)
    expect(read.finishedAt).not.toBeNull()
    const unread = (await api<BookDetail>(alex, 'PUT', `/api/library/books/${editionId}/status`, { status: 'unread' })).body.readers[0]
    expect(unread).toMatchObject({ status: 'unread', startedAt: null, finishedAt: null })
  })

  it('rejects unknown statuses', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    await add(alex, editionId)
    expect((await api(alex, 'PUT', `/api/library/books/${editionId}/status`, { status: 'abandoned' })).status).toBe(400)
  })

  it('takes a finished book off your Up Next, but not your housemate’s', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await seedEdition()
    await add(alex, editionId)
    await api(alex, 'POST', '/api/up-next', { editionId })
    await api(sam, 'POST', '/api/up-next', { editionId })

    await api(alex, 'PUT', `/api/library/books/${editionId}/status`, { status: 'read' })
    expect((await api(alex, 'GET', '/api/up-next')).body.mine).toEqual([])
    expect((await api(sam, 'GET', '/api/up-next')).body.mine).toHaveLength(1)
  })
})

describe('reading dates and pace', () => {
  const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 12)

  it('lets you fix when you started and finished, within reason', async () => {
    const { alex, sam } = await createWorld()
    const id = await seedEdition({ pageCount: 300 })
    await add(alex, id)
    const dates = (user: TestUser, body: unknown) => api<BookDetail>(user, 'PUT', `/api/library/books/${id}/dates`, body)

    expect((await dates(alex, { startedAt: day(2020, 1, 1) })).status).toBe(400) // unread: no dates yet
    await api(alex, 'PUT', `/api/library/books/${id}/status`, { status: 'read' })
    const fixed = await dates(alex, { startedAt: day(2019, 6, 1), finishedAt: day(2019, 6, 20) })
    expect(fixed.status).toBe(200)
    expect(fixed.body.readers.find((r) => r.userId === alex.id)).toMatchObject({ startedAt: day(2019, 6, 1), finishedAt: day(2019, 6, 20) })

    // Clearing the start date only.
    expect((await dates(alex, { startedAt: null })).body.readers[0]).toMatchObject({ startedAt: null, finishedAt: day(2019, 6, 20) })
    expect((await dates(alex, { finishedAt: null })).status).toBe(400) // a read book keeps a finish date
    expect((await dates(alex, { startedAt: day(2019, 7, 1) })).status).toBe(400) // after the finish
    expect((await dates(alex, { finishedAt: Date.now() + 7 * 86_400_000 })).status).toBe(400) // the future
    expect((await dates(alex, { finishedAt: 'yesterday' })).status).toBe(400)
    expect((await dates(sam, { startedAt: day(2019, 6, 1) })).status).toBe(400) // Sam hasn't read it

    // Year in Books follows the corrected date.
    const stats = await api(alex, 'GET', '/api/stats?year=2019&tz=0')
    expect(stats.body.booksRead).toBe(1)
  })

  it('works out your usual pace while you read', async () => {
    const { alex } = await createWorld()
    const read = async (pages: number, days: number) => {
      const id = await seedEdition({ pageCount: pages })
      await add(alex, id)
      await api(alex, 'PUT', `/api/library/books/${id}/status`, { status: 'read' })
      await api(alex, 'PUT', `/api/library/books/${id}/dates`, { startedAt: day(2025, 3, 1), finishedAt: day(2025, 3, 1 + days) })
    }
    const current = await seedEdition({ pageCount: 400 })
    await add(alex, current)
    const reading = async () => (await api<BookDetail>(alex, 'PUT', `/api/library/books/${current}/status`, { status: 'reading' })).body

    await read(300, 10) // 30 a day
    expect((await reading()).myPace).toBeNull() // one book isn't enough
    await read(500, 10) // 50 a day
    await read(100, 0) // finished the same day: 100 a day
    expect((await reading()).myPace).toEqual({ pagesPerDay: 50, basis: 'books', count: 3 })
    // Only while reading.
    expect((await api<BookDetail>(alex, 'PUT', `/api/library/books/${current}/status`, { status: 'unread' })).body.myPace).toBeNull()
  })
})

describe('ratings', () => {
  const rate = (user: TestUser, editionId: string, rating: unknown) => api<BookDetail>(user, 'PUT', `/api/library/books/${editionId}/rating`, { rating })

  it('are personal, and visible to a housemate', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await seedEdition()
    await add(alex, editionId)
    await api(alex, 'PUT', `/api/library/books/${editionId}/status`, { status: 'read' })

    expect((await rate(alex, editionId, 4)).body.readers).toEqual([expect.objectContaining({ userId: alex.id, status: 'read', rating: 4 })])
    // Sam can rate it too without touching Alex's rating, and sees both.
    const asSam = (await rate(sam, editionId, 2)).body.readers
    expect(asSam).toHaveLength(2)
    expect(asSam).toEqual(expect.arrayContaining([
      expect.objectContaining({ userId: alex.id, rating: 4 }),
      expect.objectContaining({ userId: sam.id, rating: 2, status: 'unread' }),
    ]))
  })

  it('survive a status change and can be cleared', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    await add(alex, editionId)
    await rate(alex, editionId, 5)
    const rereading = (await api<BookDetail>(alex, 'PUT', `/api/library/books/${editionId}/status`, { status: 'reading' })).body.readers[0]
    expect(rereading).toMatchObject({ status: 'reading', rating: 5 })
    expect((await rate(alex, editionId, null)).body.readers[0]).toMatchObject({ status: 'reading', rating: null })
  })

  it('accept only whole numbers from 1 to 5, or null', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    await add(alex, editionId)
    for (const bad of [0, 6, 2.5, '3', undefined, true]) expect((await rate(alex, editionId, bad)).status).toBe(400)
    expect((await rate(alex, editionId, 1)).status).toBe(200)
  })

  it('work for books you don’t own, and stay inside the household', async () => {
    const { alex, sam, eve } = await createWorld()
    const editionId = await seedEdition()
    expect((await rate(alex, editionId, 3)).status).toBe(200)
    expect((await rate(eve, editionId, 1)).status).toBe(200)
    const asSam = await api<BookDetail>(sam, 'GET', `/api/library/books/${editionId}`)
    expect(asSam.body.readers).toEqual([expect.objectContaining({ userId: alex.id, rating: 3 })])
    expect((await rate(alex, crypto.randomUUID(), 3)).status).toBe(404)
  })

  it('stay as reading history when the household’s last copy is removed', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    const copy = (await add(alex, editionId)).body.copy
    await rate(alex, editionId, 3)
    await api(alex, 'DELETE', `/api/library/copies/${copy.id}`)
    const left = await env.DB.prepare('SELECT rating FROM reading_states WHERE edition_id = ?').bind(editionId).all<{ rating: number }>()
    expect(left.results).toEqual([{ rating: 3 }])
  })
})

describe('household corrections', () => {
  it('are shared within the household and invisible elsewhere', async () => {
    const { alex, sam, eve } = await createWorld()
    const editionId = await seedEdition({ title: 'Teh Hobbit', publisher: 'Allen & Unwin' })
    await add(alex, editionId)
    await add(eve, editionId)

    const res = await api<BookDetail>(alex, 'PATCH', `/api/library/books/${editionId}`, { title: 'The Hobbit', publisher: null })
    expect(res.status).toBe(200)
    expect(res.body.edition.title).toBe('The Hobbit')
    expect(res.body.edition.publisher).toBeNull()
    expect(res.body.correctedFields.sort()).toEqual(['publisher', 'title'])
    expect(res.body.original.title).toBe('Teh Hobbit')

    expect((await api<BookDetail>(sam, 'GET', `/api/library/books/${editionId}`)).body.edition.title).toBe('The Hobbit')
    expect((await list(sam)).books[0].title).toBe('The Hobbit')

    // The other household and the shared record are untouched.
    expect((await api<BookDetail>(eve, 'GET', `/api/library/books/${editionId}`)).body.edition.title).toBe('Teh Hobbit')
    const shared = await env.DB.prepare('SELECT title, publisher FROM editions WHERE id = ?').bind(editionId).first()
    expect(shared).toEqual({ title: 'Teh Hobbit', publisher: 'Allen & Unwin' })
  })

  it('setting a field back to the original removes the correction', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition({ title: 'Original' })
    await add(alex, editionId)
    await api(alex, 'PATCH', `/api/library/books/${editionId}`, { title: 'Changed' })
    const res = await api<BookDetail>(alex, 'PATCH', `/api/library/books/${editionId}`, { title: 'Original' })
    expect(res.body.correctedFields).toEqual([])
    const rows = await env.DB.prepare('SELECT COUNT(*) AS n FROM household_edition_overrides').first<{ n: number }>()
    expect(rows!.n).toBe(0)
  })

  it('validates corrections', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    await add(alex, editionId)
    const patch = (body: unknown) => api(alex, 'PATCH', `/api/library/books/${editionId}`, body)
    expect((await patch({ title: '' })).status).toBe(400)
    expect((await patch({ pageCount: -3 })).status).toBe(400)
    expect((await patch({ coverUrl: 'javascript:alert(1)' })).status).toBe(400)
    expect((await patch({ isAdmin: true })).status).toBe(400)
    expect((await patch({ pageCount: 320, coverUrl: 'https://example.com/c.jpg' })).status).toBe(200)
  })
})

describe('search and sort', () => {
  it('searches titles, authors and ISBNs', async () => {
    const { alex } = await createWorld()
    for (const book of [
      { title: 'The Hobbit', authors: [{ name: 'J. R. R. Tolkien', openLibraryId: null }], isbn13: '9780261102217' },
      { title: 'A Wizard of Earthsea', authors: [{ name: 'Ursula K. Le Guin', openLibraryId: null }] },
      { title: '100% Literal_Match', authors: [{ name: 'Someone', openLibraryId: null }] },
    ]) {
      await add(alex, await seedEdition(book))
    }
    const titles = async (q: string) => (await list(alex, `?q=${encodeURIComponent(q)}`)).books.map((b) => b.title)
    expect(await titles('hobbit')).toEqual(['The Hobbit'])
    expect(await titles('le guin')).toEqual(['A Wizard of Earthsea'])
    expect(await titles('978-0-261-10221-7')).toEqual(['The Hobbit'])
    // LIKE wildcards in the query are matched literally.
    expect(await titles('%')).toEqual(['100% Literal_Match'])
    expect(await titles('_')).toEqual(['100% Literal_Match'])
  })

  it('sorts titles ignoring leading articles, and authors by surname', async () => {
    const { alex } = await createWorld()
    for (const [title, author] of [
      ['The Hobbit', 'J. R. R. Tolkien'],
      ['A Wizard of Earthsea', 'Ursula K. Le Guin'],
      ['Beloved', 'Toni Morrison'],
      ['Middlemarch', 'George Eliot'],
    ]) {
      await add(alex, await seedEdition({ title, authors: [{ name: author, openLibraryId: null }] }))
    }
    const byTitle = (await list(alex, '?sort=title')).books.map((b) => b.title)
    expect(byTitle).toEqual(['Beloved', 'The Hobbit', 'Middlemarch', 'A Wizard of Earthsea'])
    const byAuthor = (await list(alex, '?sort=author')).books.map((b) => b.authors)
    expect(byAuthor).toEqual(['George Eliot', 'Ursula K. Le Guin', 'Toni Morrison', 'J. R. R. Tolkien'])
  })

  it('sorts by your own rating, then by year first published', async () => {
    const { alex, sam } = await createWorld()
    const pride = await seedEdition({ title: 'Pride and Prejudice', publishedDate: '1991', openLibraryWorkId: 'OL66554W' })
    const dune = await seedEdition({ title: 'Dune', publishedDate: 'August 1, 1990' })
    const modern = await seedEdition({ title: 'Modern', publishedDate: '2020-09-29' })
    const undated = await seedEdition({ title: 'Undated', publishedDate: null })
    for (const id of [pride, dune, modern, undated]) await add(alex, id)
    // Open Library says the work was first published in 1813.
    await env.DB.prepare("UPDATE works SET first_publish_year = 1813 WHERE ol_work_id = 'OL66554W'").run()

    const byYear = (await list(alex, '?sort=year')).books
    expect(byYear.map((b) => [b.title, b.year])).toEqual([
      ['Pride and Prejudice', 1813],
      ['Dune', 1990],
      ['Modern', 2020],
      ['Undated', null],
    ])
    // A household's corrected date wins.
    expect((await api(alex, 'PATCH', `/api/library/books/${modern}`, { publishedDate: 'c. 1700' })).status).toBe(200)
    expect((await list(alex, '?sort=year')).books.map((b) => b.title)).toEqual(['Modern', 'Pride and Prejudice', 'Dune', 'Undated'])

    const rate = (user: TestUser, id: string, rating: number) => api(user, 'PUT', `/api/library/books/${id}/rating`, { rating })
    await rate(alex, dune, 3)
    await rate(alex, modern, 5)
    await rate(sam, undated, 5) // Sam's ratings don't change Alex's order
    const byRating = (await list(alex, '?sort=rating')).books
    expect(byRating.map((b) => [b.title, b.myRating])).toEqual([
      ['Modern', 5],
      ['Dune', 3],
      ['Pride and Prejudice', null],
      ['Undated', null],
    ])
    expect((await api(alex, 'GET', '/api/library?sort=random')).status).toBe(400)
  })

  it('pages through large libraries', async () => {
    const { alex } = await createWorld()
    for (let i = 0; i < 25; i++) await add(alex, await seedEdition())
    const first = await list(alex, '?limit=10')
    expect(first.books).toHaveLength(10)
    expect(first.total).toBe(25)
    expect(first.nextOffset).toBe(10)
    const last = await list(alex, '?limit=10&offset=20')
    expect(last.books).toHaveLength(5)
    expect(last.nextOffset).toBeNull()
  })
})
