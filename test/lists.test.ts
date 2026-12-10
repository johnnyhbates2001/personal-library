import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { UpNextResponse, WishlistResponse } from '../shared/api'
import { api, createWorld, seedEdition, type TestUser } from './helpers'

async function own(user: TestUser, owner = 'me') {
  const editionId = await seedEdition()
  await api(user, 'POST', '/api/library', { editionId, owner, allowAnotherCopy: true })
  return editionId
}

const upNext = async (user: TestUser) => (await api<UpNextResponse>(user, 'GET', '/api/up-next')).body
const wishlist = async (user: TestUser) => (await api<WishlistResponse>(user, 'GET', '/api/wishlist')).body

describe('Up Next', () => {
  it('only accepts books on the household shelf', async () => {
    const { alex, sam } = await createWorld()
    const notOwned = await seedEdition()
    const res = await api(alex, 'POST', '/api/up-next', { editionId: notOwned })
    expect(res.status).toBe(404)

    // A housemate's book is on the shelf, so it's fine.
    const samsBook = await own(sam)
    expect((await api(alex, 'POST', '/api/up-next', { editionId: samsBook })).status).toBe(201)
  })

  it('keeps books in the order they were added, without duplicates', async () => {
    const { alex } = await createWorld()
    const [a, b, c] = [await own(alex), await own(alex), await own(alex)]
    for (const id of [a, b, c]) await api(alex, 'POST', '/api/up-next', { editionId: id })
    expect((await upNext(alex)).mine.map((e) => e.editionId)).toEqual([a, b, c])
    const dupe = await api(alex, 'POST', '/api/up-next', { editionId: b })
    expect(dupe.status).toBe(409)
  })

  it('saves a new order', async () => {
    const { alex } = await createWorld()
    const [a, b, c] = [await own(alex), await own(alex), await own(alex)]
    for (const id of [a, b, c]) await api(alex, 'POST', '/api/up-next', { editionId: id })
    const res = await api<UpNextResponse>(alex, 'PUT', '/api/up-next/order', { editionIds: [c, a, b] })
    expect(res.status).toBe(200)
    expect(res.body.mine.map((e) => e.editionId)).toEqual([c, a, b])
    expect((await upNext(alex)).mine.map((e) => e.position)).toEqual([1, 2, 3])
  })

  it('rejects a reorder that doesn’t match the current list', async () => {
    const { alex } = await createWorld()
    const [a, b] = [await own(alex), await own(alex)]
    await api(alex, 'POST', '/api/up-next', { editionId: a })
    await api(alex, 'POST', '/api/up-next', { editionId: b })
    expect((await api(alex, 'PUT', '/api/up-next/order', { editionIds: [a] })).status).toBe(409)
    expect((await api(alex, 'PUT', '/api/up-next/order', { editionIds: [a, a] })).status).toBe(409)
    expect((await api(alex, 'PUT', '/api/up-next/order', { editionIds: [a, b, crypto.randomUUID()] })).status).toBe(409)
  })

  it('appends after a removal without reusing positions', async () => {
    const { alex } = await createWorld()
    const [a, b, c] = [await own(alex), await own(alex), await own(alex)]
    await api(alex, 'POST', '/api/up-next', { editionId: a })
    await api(alex, 'POST', '/api/up-next', { editionId: b })
    await api(alex, 'DELETE', `/api/up-next/${a}`)
    await api(alex, 'POST', '/api/up-next', { editionId: c })
    expect((await upNext(alex)).mine.map((e) => e.editionId)).toEqual([b, c])
  })

  it('shows a housemate’s list read-only, and nothing from other households', async () => {
    const { alex, sam, eve } = await createWorld()
    const book = await own(alex)
    await api(sam, 'POST', '/api/up-next', { editionId: book })

    const view = await upNext(alex)
    expect(view.mine).toEqual([])
    expect(view.others).toHaveLength(1)
    expect(view.others[0].member.id).toBe(sam.id)
    expect(view.others[0].entries.map((e) => e.editionId)).toEqual([book])

    // Alex's DELETE only ever touches Alex's own list.
    await api(alex, 'DELETE', `/api/up-next/${book}`)
    expect((await upNext(sam)).mine).toHaveLength(1)

    const eveView = await upNext(eve)
    expect(eveView.others).toEqual([])
    expect((await api(eve, 'POST', '/api/up-next', { editionId: book })).status).toBe(404)
  })
})

describe('Wishlist', () => {
  it('adds and removes books, refusing duplicates', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    expect((await api(alex, 'POST', '/api/wishlist', { editionId })).status).toBe(201)
    const dupe = await api(alex, 'POST', '/api/wishlist', { editionId })
    expect(dupe.status).toBe(409)
    expect(dupe.body.error.code).toBe('already_on_wishlist')

    const itemId = (await wishlist(alex)).mine[0].id
    expect((await api(alex, 'DELETE', `/api/wishlist/${itemId}`)).status).toBe(200)
    expect((await wishlist(alex)).mine).toEqual([])
  })

  it('won’t wish for a book the household already owns', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await own(sam)
    const res = await api(alex, 'POST', '/api/wishlist', { editionId })
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('already_owned')
  })

  it('moves a purchased book into the library as unread', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    await api(alex, 'POST', '/api/wishlist', { editionId })
    const itemId = (await wishlist(alex)).mine[0].id

    const res = await api(alex, 'POST', `/api/wishlist/${itemId}/move-to-library`, { owner: 'me' })
    expect(res.status).toBe(201)
    expect(res.body.copy.ownerUserId).toBe(alex.id)
    expect(res.body.book.readers).toEqual([])
    expect((await wishlist(alex)).mine).toEqual([])
    expect((await api(alex, 'GET', '/api/library')).body.total).toBe(1)
  })

  it('reports a duplicate when moving a book someone already owns', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await seedEdition()
    await api(alex, 'POST', '/api/wishlist', { editionId })
    const itemId = (await wishlist(alex)).mine[0].id
    await api(sam, 'POST', '/api/library', { editionId, owner: 'me' })

    const res = await api(alex, 'POST', `/api/wishlist/${itemId}/move-to-library`, { owner: 'me' })
    expect(res.status).toBe(409)
    // Nothing changed: still wished for, one copy.
    expect((await wishlist(alex)).mine).toHaveLength(1)
    const copies = await env.DB.prepare('SELECT COUNT(*) AS n FROM library_items').first<{ n: number }>()
    expect(copies!.n).toBe(1)
  })

  it('buying a shared copy clears everyone’s wish for it', async () => {
    const { alex, sam } = await createWorld()
    const editionId = await seedEdition()
    await api(alex, 'POST', '/api/wishlist', { editionId })
    await api(sam, 'POST', '/api/wishlist', { editionId })
    await api(alex, 'POST', '/api/library', { editionId, owner: 'ours' })
    expect((await wishlist(alex)).mine).toEqual([])
    expect((await wishlist(sam)).mine).toEqual([])
  })

  it('shows a housemate’s wishlist but won’t let you change it', async () => {
    const { alex, sam, eve } = await createWorld()
    const editionId = await seedEdition()
    await api(sam, 'POST', '/api/wishlist', { editionId })
    const samItem = (await wishlist(sam)).mine[0].id

    const view = await wishlist(alex)
    expect(view.others[0].entries.map((e) => e.edition.id)).toEqual([editionId])
    expect((await api(alex, 'DELETE', `/api/wishlist/${samItem}`)).status).toBe(403)
    expect((await api(alex, 'POST', `/api/wishlist/${samItem}/move-to-library`, { owner: 'me' })).status).toBe(403)
    // A stranger can't even tell it exists.
    expect((await api(eve, 'DELETE', `/api/wishlist/${samItem}`)).status).toBe(404)
    expect((await wishlist(eve)).others).toEqual([])
  })
})
