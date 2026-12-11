import { describe, expect, it } from 'vitest'
import type { AddToLibraryResponse, BookDetail, LibraryPage, ShelvesResponse } from '../shared/api'
import { api, createWorld, seedEdition, type TestUser } from './helpers'

let work = 0
const book = (title: string) =>
  seedEdition({ title, authors: [{ name: `${title} Writer`, openLibraryId: null }], openLibraryWorkId: `OL${8100 + ++work}W`, workTitle: title })

const own = async (user: TestUser, editionId: string, location?: string) => {
  const res = await api<AddToLibraryResponse>(user, 'POST', '/api/library', { editionId, owner: 'ours', allowAnotherCopy: true, location })
  expect(res.status).toBe(201)
  return res.body.copy.id
}
const shelves = async (user: TestUser) => (await api<ShelvesResponse>(user, 'GET', '/api/shelves')).body
const room = async (user: TestUser, name: string) => (await api<{ id: string }>(user, 'POST', '/api/shelves/rooms', { name })).body.id
const bookcase = async (user: TestUser, roomId: string, name: string, count = 3) =>
  (await api<{ id: string }>(user, 'POST', '/api/shelves/bookcases', { roomId, name, shelves: count })).body.id
const titlesOn = (data: ShelvesResponse, label: string) =>
  data.rooms.flatMap((r) => r.bookcases.flatMap((b) => b.shelves)).find((s) => s.label === label)!.books.map((b) => b.title)

describe('bookshelves', () => {
  it('builds rooms, bookcases and shelves, and keeps places in step', async () => {
    const { alex, sam, eve } = await createWorld()
    const living = await room(alex, 'Living room')
    expect((await api(sam, 'POST', '/api/shelves/rooms', { name: 'living ROOM' })).status).toBe(409)
    const tall = await bookcase(sam, living, 'Tall', 3)
    let data = await shelves(alex)
    expect(data.rooms).toHaveLength(1)
    expect(data.rooms[0]!.bookcases[0]!.shelves.map((s) => s.label)).toEqual(['Living room · Tall · Shelf 1', 'Living room · Tall · Shelf 2', 'Living room · Tall · Shelf 3'])
    const [top, middle] = data.rooms[0]!.bookcases[0]!.shelves.map((s) => s.id)

    const a = await own(alex, await book('Apple'))
    const b = await own(alex, await book('Banana'))
    const c = await own(sam, await book('Cherry'))

    // Arranging by hand: either of you, any copy.
    expect((await api(sam, 'PUT', `/api/shelves/${top}/books`, { copyIds: [c, a, b] })).status).toBe(204)
    data = await shelves(alex)
    expect(titlesOn(data, 'Living room · Tall · Shelf 1')).toEqual(['Cherry', 'Apple', 'Banana'])
    expect(data.unshelved).toBe(0)

    // The place text follows the shelf, so the Where filter finds it.
    const where = await api<LibraryPage>(alex, 'GET', `/api/library?location=${encodeURIComponent('Living room · Tall · Shelf 1')}`)
    expect(where.body.total).toBe(3)

    // Move one down a shelf; reorder; take one off.
    await api(alex, 'PUT', `/api/library/copies/${a}/shelf`, { shelfId: middle })
    await api(alex, 'PUT', `/api/shelves/${top}/books`, { copyIds: [b] })
    data = await shelves(alex)
    expect(titlesOn(data, 'Living room · Tall · Shelf 1')).toEqual(['Banana'])
    expect(titlesOn(data, 'Living room · Tall · Shelf 2')).toEqual(['Apple'])
    expect(data.unshelved).toBe(1)

    // Renaming relabels every copy.
    await api(alex, 'PATCH', `/api/shelves/rooms/${living}`, { name: 'Lounge' })
    await api(alex, 'PATCH', `/api/shelves/bookcases/${tall}`, { name: 'Oak' })
    data = await shelves(alex)
    expect(titlesOn(data, 'Lounge · Oak · Shelf 2')).toEqual(['Apple'])
    expect(data.rooms[0]!.bookcases[0]!.shelves[1]!.books[0]!.copies[0]!.location).toBe('Lounge · Oak · Shelf 2')

    // Taking out the top shelf: its books lose their place, the rest move up.
    await api(alex, 'DELETE', `/api/shelves/${top}`)
    data = await shelves(alex)
    expect(data.rooms[0]!.bookcases[0]!.shelves.map((s) => s.number)).toEqual([1, 2])
    expect(titlesOn(data, 'Lounge · Oak · Shelf 1')).toEqual(['Apple'])
    expect(data.unshelved).toBe(2)

    // Another household sees none of it and can't touch it.
    expect((await shelves(eve)).rooms).toEqual([])
    expect((await api(eve, 'PUT', `/api/shelves/${middle}/books`, { copyIds: [] })).status).toBe(404)
    expect((await api(eve, 'PUT', `/api/library/copies/${a}/shelf`, { shelfId: null })).status).toBe(404)
  })

  it('scans a shelf left to right', async () => {
    const { alex } = await createWorld()
    const study = await room(alex, 'Study')
    await bookcase(alex, study, 'Desk', 1)
    const shelf = (await shelves(alex)).rooms[0]!.bookcases[0]!.shelves[0]!.id
    const one = await book('One')
    const two = await book('Two')
    await own(alex, one)
    await own(alex, two)
    for (const e of [two, one]) expect((await api(alex, 'POST', `/api/shelves/${shelf}/books`, { editionId: e })).status).toBe(200)
    expect(titlesOn(await shelves(alex), 'Study · Desk · Shelf 1')).toEqual(['Two', 'One'])
    // A rescan puts the shelf in the order scanned.
    await api(alex, 'POST', `/api/shelves/${shelf}/books`, { editionId: two })
    expect(titlesOn(await shelves(alex), 'Study · Desk · Shelf 1')).toEqual(['One', 'Two'])
    expect((await api(alex, 'POST', `/api/shelves/${shelf}/books`, { editionId: await book('Not owned') })).status).toBe(404)
  })

  it('turns typed places into shelves, and typing a shelf label shelves a copy', async () => {
    const { alex } = await createWorld()
    await own(alex, await book('Hall one'), 'Hallway')
    await own(alex, await book('Hall two'), 'hallway')
    await own(alex, await book('Elsewhere'), 'Attic')
    let data = await shelves(alex)
    expect(data.places).toEqual([
      { name: 'Hallway', count: 2 },
      { name: 'Attic', count: 1 },
    ])
    const res = await api<{ shelfId: string; moved: number }>(alex, 'POST', '/api/shelves/convert', { place: 'Hallway' })
    expect(res.body.moved).toBe(2)
    data = await shelves(alex)
    expect(data.places).toEqual([{ name: 'Attic', count: 1 }])
    expect(titlesOn(data, 'Hallway · Bookcase 1 · Shelf 1')).toEqual(['Hall one', 'Hall two'])

    // Onto an existing shelf instead.
    await api(alex, 'POST', '/api/shelves/convert', { place: 'Attic', shelfId: res.body.shelfId })
    expect(titlesOn(await shelves(alex), 'Hallway · Bookcase 1 · Shelf 1')).toEqual(['Hall one', 'Hall two', 'Elsewhere'])

    // Adding a book with a shelf's label as its place puts it on that shelf; typing
    // a different place takes it off.
    const copy = await own(alex, await book('Typed'), 'hallway · bookcase 1 · shelf 1')
    expect(titlesOn(await shelves(alex), 'Hallway · Bookcase 1 · Shelf 1')).toEqual(['Hall one', 'Hall two', 'Elsewhere', 'Typed'])
    const moved = await api<BookDetail>(alex, 'PUT', `/api/library/copies/${copy}/location`, { location: 'Kitchen' })
    expect(moved.body.copies[0]!.shelfId).toBeNull()
    expect(titlesOn(await shelves(alex), 'Hallway · Bookcase 1 · Shelf 1')).toHaveLength(3)

    // Deleting the room takes the books off the shelves, keeping them in the library.
    await api(alex, 'DELETE', `/api/shelves/rooms/${(await shelves(alex)).rooms[0]!.id}`)
    data = await shelves(alex)
    expect(data.rooms).toEqual([])
    expect(data.unshelved).toBe(4)
    expect(data.places).toEqual([{ name: 'Kitchen', count: 1 }])
  })
})
