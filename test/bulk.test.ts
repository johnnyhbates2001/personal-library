import { describe, expect, it } from 'vitest'
import type { AddToLibraryResponse, BookDetail, BulkEditResponse, ShelvesResponse, UpNextResponse } from '../shared/api'
import { api, createWorld, seedEdition, type TestUser } from './helpers'

let work = 0
const book = (title: string) =>
  seedEdition({ title, authors: [{ name: `${title} Writer`, openLibraryId: null }], openLibraryWorkId: `OL${8900 + ++work}W`, workTitle: title })
const add = async (user: TestUser, editionId: string, owner = 'ours') => {
  const res = await api<AddToLibraryResponse>(user, 'POST', '/api/library', { editionId, owner, allowAnotherCopy: true })
  expect(res.status).toBe(201)
}
const bulk = (user: TestUser, editionIds: string[], action: object) => api<BulkEditResponse>(user, 'POST', '/api/library/bulk', { editionIds, action })
const detail = async (user: TestUser, id: string) => (await api<BookDetail>(user, 'GET', `/api/library/books/${id}`)).body

describe('bulk edit', () => {
  it('places, shelves, tags, marks read and queues many books at once', async () => {
    const { alex, sam } = await createWorld()
    const [a, b, c] = [await book('Alpha'), await book('Beta'), await book('Gamma')]
    await add(alex, a)
    await add(alex, b)
    await add(sam, c, 'me')

    expect((await bulk(alex, [a, b, c], { kind: 'place', location: 'Hall cupboard' })).body).toEqual({ changed: 3, skipped: 0 })
    expect((await detail(alex, c)).copies[0]!.location).toBe('Hall cupboard')

    // A shelf: in the order picked; typing a shelf's label does the same.
    const roomId = (await api<{ id: string }>(alex, 'POST', '/api/shelves/rooms', { name: 'Study' })).body.id
    await api(alex, 'POST', '/api/shelves/bookcases', { roomId, name: 'Low', shelves: 1 })
    const shelf = (await api<ShelvesResponse>(alex, 'GET', '/api/shelves')).body.rooms[0]!.bookcases[0]!.shelves[0]!
    expect((await bulk(alex, [c, a], { kind: 'shelf', shelfId: shelf.id })).body.changed).toBe(2)
    expect((await bulk(alex, [b], { kind: 'place', location: 'study · low · shelf 1' })).body.changed).toBe(1)
    const on = (await api<ShelvesResponse>(alex, 'GET', '/api/shelves')).body.rooms[0]!.bookcases[0]!.shelves[0]!.books.map((x) => x.title)
    expect(on).toEqual(['Gamma', 'Alpha', 'Beta'])

    // Tags: spelled as the household already spells them; removing is case-blind.
    await api(alex, 'PUT', `/api/library/books/${a}/tags`, { tags: ['Classics'] })
    expect((await bulk(alex, [a, b], { kind: 'addTag', tag: 'classics' })).body).toEqual({ changed: 1, skipped: 1 })
    expect((await detail(alex, b)).tags).toEqual(['Classics'])
    expect((await bulk(sam, [a, b, c], { kind: 'removeTag', tag: 'CLASSICS' })).body).toEqual({ changed: 2, skipped: 1 })

    // Mark read: undated; a book you're reading stays as it is.
    await api(alex, 'PUT', `/api/library/books/${c}/status`, { status: 'reading' })
    expect((await bulk(alex, [a, b, c], { kind: 'markRead' })).body).toEqual({ changed: 2, skipped: 1 })
    const read = (await detail(alex, a)).readers.find((r) => r.userId === alex.id)!
    expect(read).toMatchObject({ status: 'read', finishedAt: null })

    // Up Next: not books you've read; not twice.
    expect((await bulk(sam, [a, c], { kind: 'upNext' })).body.changed).toBe(2)
    expect((await bulk(sam, [a, c], { kind: 'upNext' })).body.changed).toBe(0)
    expect((await bulk(alex, [a, c], { kind: 'upNext' })).body).toEqual({ changed: 1, skipped: 1 })
    expect((await api<UpNextResponse>(sam, 'GET', '/api/up-next')).body.mine.map((e) => e.title)).toEqual(['Alpha', 'Gamma'])
  })

  it('changes owners and removes only copies you may', async () => {
    const { alex, sam, eve } = await createWorld()
    const [a, b, c] = [await book('One'), await book('Two'), await book('Three')]
    await add(alex, a)
    await add(alex, b, 'me')
    await add(sam, c, 'me')
    expect((await bulk(alex, [a, b, c], { kind: 'owner', owner: `member:${sam.id}` })).body).toEqual({ changed: 2, skipped: 1 })
    expect((await detail(alex, a)).copies[0]!.ownerUserId).toBe(sam.id)
    // Someone outside the household can't touch them.
    expect((await bulk(eve, [a, b, c], { kind: 'remove' })).body).toEqual({ changed: 0, skipped: 3 })
    expect((await bulk(alex, [a, b, c], { kind: 'remove' })).body).toEqual({ changed: 0, skipped: 3 })
    expect((await bulk(sam, [a, c], { kind: 'remove' })).body).toEqual({ changed: 2, skipped: 0 })
    expect((await api(alex, 'GET', `/api/library/books/${a}`)).status).toBe(404)

    expect((await bulk(alex, [], { kind: 'remove' })).status).toBe(400)
    expect((await bulk(alex, [b], { kind: 'explode' })).status).toBe(400)
  })
})
