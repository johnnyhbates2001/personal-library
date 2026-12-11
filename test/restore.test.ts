import { describe, expect, it } from 'vitest'
import type { AddToLibraryResponse, BookDetail, LibraryPage, LookupResponse, UpNextResponse, WishlistResponse } from '../shared/api'
import type { FolioExportV1 } from '../shared/export'
import { addCounts, emptyCounts, planRestore, restoreBatches, type RestoreCounts } from '../shared/restore'
import { api, createWorld, seedEdition, type TestUser } from './helpers'

const restore = async (user: TestUser, file: FolioExportV1): Promise<RestoreCounts> => {
  let total = emptyCounts()
  for (const books of restoreBatches(planRestore(JSON.stringify(file)).books)) {
    const res = await api<RestoreCounts>(user, 'POST', '/api/restore', { books })
    expect(res.status).toBe(200)
    total = addCounts(total, res.body)
  }
  return total
}

describe('restore from a Folio export', () => {
  it('brings everything back into an empty household, once', async () => {
    const { alex, eve } = await createWorld()
    const known = await seedEdition({ title: 'Known Book', isbn13: '9780000000017', authors: [{ name: 'Known Writer', openLibraryId: null }], openLibraryWorkId: 'OL7001W', workTitle: 'Known Book' })
    const queued = await seedEdition({ title: 'Queued', authors: [{ name: 'Q Writer', openLibraryId: null }], openLibraryWorkId: 'OL7002W', workTitle: 'Queued' })
    const hand = (await api<LookupResponse>(alex, 'POST', '/api/books/manual', { title: 'My Zine', authors: 'Me', pageCount: 20 })).body.edition.id
    const wanted = await seedEdition({ title: 'Wanted', authors: [{ name: 'W Writer', openLibraryId: null }], openLibraryWorkId: 'OL7003W', workTitle: 'Wanted' })
    for (const id of [known, queued, hand]) expect((await api<AddToLibraryResponse>(alex, 'POST', '/api/library', { editionId: id, owner: id === hand ? 'me' : 'ours', location: 'Hall' })).status).toBe(201)
    await api(alex, 'PUT', `/api/library/books/${known}/status`, { status: 'read' })
    await api(alex, 'PUT', `/api/library/books/${known}/dates`, { startedAt: Date.UTC(2024, 0, 1, 12), finishedAt: Date.UTC(2024, 1, 1, 12) })
    await api(alex, 'PUT', `/api/library/books/${known}/rating`, { rating: 5 })
    await api(alex, 'POST', `/api/library/books/${known}/past-reads`, { finishedAt: Date.UTC(2010, 5, 1, 12), rating: 4 })
    await api(alex, 'POST', `/api/library/books/${known}/notes`, { kind: 'quote', body: 'A fine line.', page: 12 })
    await api(alex, 'PUT', `/api/library/books/${known}/tags`, { tags: ['Favourites'] })
    await api(alex, 'POST', `/api/library/books/${hand}/sessions`, { day: '2026-12-01', startPage: 0, endPage: 10, minutes: 15 })
    await api(alex, 'POST', '/api/up-next', { editionId: queued })
    await api<WishlistResponse>(alex, 'POST', '/api/wishlist', { editionId: wanted })
    const copy = (await api<BookDetail>(alex, 'GET', `/api/library/books/${queued}`)).body.copies[0]!
    await api(alex, 'POST', `/api/library/copies/${copy.id}/loans`, { borrower: 'Nan' })

    const file = (await api<FolioExportV1>(alex, 'GET', '/api/export')).body
    const plan = planRestore(JSON.stringify(file))
    expect(plan.books[0]!.book.title).toBe('Queued') // Up Next first
    expect(plan.totals).toMatchObject({ books: 4, copies: 3, wishlist: 1, notes: 1, sessions: 1 })

    // Into Eve's empty household.
    const first = await restore(eve, file)
    expect(first).toMatchObject({ books: 4, created: 0, copies: 3, reading: 2, pastReads: 1, upNext: 1, wishlist: 1, loans: 1, tags: 1, sessions: 1, notes: 1 })
    const lib = (await api<LibraryPage>(eve, 'GET', '/api/library?sort=title')).body
    expect(lib.books.map((b) => b.title)).toEqual(['Known Book', 'My Zine', 'Queued'])
    const k = (await api<BookDetail>(eve, 'GET', `/api/library/books/${known}`)).body
    expect(k.readers[0]).toMatchObject({ status: 'read', rating: 5, finishedAt: Date.UTC(2024, 1, 1, 12) })
    expect(k.pastReads.map((r) => r.rating)).toEqual([4])
    expect(k.notes.map((n) => n.body)).toEqual(['A fine line.'])
    expect(k.tags).toEqual(['Favourites'])
    expect(k.copies[0]!.location).toBe('Hall')
    expect((await api<UpNextResponse>(eve, 'GET', '/api/up-next')).body.mine.map((e) => e.title)).toEqual(['Queued'])

    // Twice changes nothing.
    const again = await restore(eve, file)
    expect({ ...again, books: 0 }).toEqual(emptyCounts())

    // A book Folio has never seen is recreated from the file.
    const lost: FolioExportV1 = {
      ...file,
      books: [{ ...file.books[0]!, ref: 'x', title: 'Lost Book', isbn13: null, isbn10: null, openLibraryEditionId: null, openLibraryWorkId: null, googleVolumeId: null, source: 'manual', authors: 'Nobody Known' }],
      library: [{ book: 'x', ownership: 'mine', addedAt: '2020-01-01T00:00:00.000Z', location: null, special: { tags: ['signed'], note: 'At a fair' } }],
      reading: [{ book: 'x', status: 'read', startedAt: null, finishedAt: null, rating: null, progressPage: null }],
      pastReads: [], upNext: [], wishlist: [], loans: [], tags: [], readingSessions: [], notes: [],
    }
    expect(await restore(eve, lost)).toMatchObject({ books: 1, created: 1, copies: 1, reading: 1 })
  })

  it('rejects files that aren’t Folio exports', async () => {
    expect(() => planRestore('{"hello":1}')).toThrow(/isn’t a Folio export/)
    expect(() => planRestore('not json')).toThrow(/isn’t a Folio export/)
    const { alex } = await createWorld()
    expect((await api(alex, 'POST', '/api/restore', { books: [] })).status).toBe(400)
    expect((await api(alex, 'POST', '/api/restore', { books: [{ book: { title: '' } }] })).status).toBe(400)
  })
})
