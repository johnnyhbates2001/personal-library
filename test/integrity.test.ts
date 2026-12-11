import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { BookDetail } from '../shared/api'
import type { FolioExportV1 } from '../shared/export'
import { api, createWorld, seedEdition } from './helpers'
import { newId } from '../worker/lib/ids'

/** These go straight at the database: the constraints must hold even if a code
 *  path forgets a check. */
describe('database constraints', () => {
  const now = Date.now()

  it('allows one edition per ISBN-13', async () => {
    await seedEdition({ isbn13: '9780261102217' })
    await expect(
      env.DB.prepare("INSERT INTO editions (id, isbn_13, title, source, created_at, updated_at) VALUES (?, '9780261102217', 'Dup', 'manual', ?, ?)")
        .bind(newId(), now, now)
        .run(),
    ).rejects.toThrow(/UNIQUE/)
  })

  it('allows any number of editions without an ISBN', async () => {
    await seedEdition({ title: 'Same Title' })
    await seedEdition({ title: 'Same Title' })
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM editions WHERE title = 'Same Title'").first<{ n: number }>()
    expect(n!.n).toBe(2)
  })

  it('rejects malformed values', async () => {
    const insert = (isbn: string | null, pages: number | null, source = 'manual') =>
      env.DB.prepare('INSERT INTO editions (id, isbn_13, page_count, title, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(newId(), isbn, pages, 'T', source, now, now)
        .run()
    await expect(insert('123', null)).rejects.toThrow(/CHECK/)
    await expect(insert(null, 0)).rejects.toThrow(/CHECK/)
    await expect(insert(null, null, 'amazon')).rejects.toThrow(/CHECK/)
  })

  it('prevents duplicate copies per owner, and a second shared copy', async () => {
    const { home, alex } = await createWorld()
    const editionId = await seedEdition()
    const copy = (owner: string | null) =>
      env.DB.prepare('INSERT INTO library_items (id, household_id, edition_id, owner_user_id, added_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(newId(), home, editionId, owner, now, now)
        .run()
    await copy(alex.id)
    await expect(copy(alex.id)).rejects.toThrow(/UNIQUE/)
    await copy(null)
    await expect(copy(null)).rejects.toThrow(/UNIQUE/)
  })

  it('refuses Up Next entries for books not on the household shelf', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    await expect(
      env.DB.prepare('INSERT INTO up_next_entries (user_id, edition_id, position, added_at) VALUES (?, ?, 1, ?)').bind(alex.id, editionId, now).run(),
    ).rejects.toThrow(/up_next_requires_library/)
  })

  it('won’t delete an edition someone still owns', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    await api(alex, 'POST', '/api/library', { editionId, owner: 'me' })
    await expect(env.DB.prepare('DELETE FROM editions WHERE id = ?').bind(editionId).run()).rejects.toThrow(/FOREIGN KEY/)
  })

  it('limits ratings to 1–5 stars', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    for (const rating of [0, 6]) {
      await expect(
        env.DB.prepare("INSERT OR REPLACE INTO reading_states (user_id, edition_id, status, rating, updated_at) VALUES (?, ?, 'read', ?, ?)").bind(alex.id, editionId, rating, now).run(),
      ).rejects.toThrow(/CHECK/)
    }
  })

  it('limits reading statuses to the three known values', async () => {
    const { alex } = await createWorld()
    const editionId = await seedEdition()
    await expect(
      env.DB.prepare("INSERT INTO reading_states (user_id, edition_id, status, updated_at) VALUES (?, ?, 'skimmed', ?)").bind(alex.id, editionId, now).run(),
    ).rejects.toThrow(/CHECK/)
  })
})

describe('export', () => {
  it('contains your own data and shared books, never a housemate’s or a stranger’s', async () => {
    const { alex, sam, eve } = await createWorld()
    const mine = await seedEdition({ title: 'Mine', isbn13: '9780261102217' })
    const ours = await seedEdition({ title: 'Ours' })
    const samsBook = await seedEdition({ title: 'Sams' })
    const wished = await seedEdition({ title: 'Wished' })
    const samsWish = await seedEdition({ title: 'Sams Wish' })
    const evesBook = await seedEdition({ title: 'Eves' })

    await api(alex, 'POST', '/api/library', { editionId: mine, owner: 'me' })
    await api(alex, 'POST', '/api/library', { editionId: ours, owner: 'ours' })
    await api(sam, 'POST', '/api/library', { editionId: samsBook, owner: 'me' })
    await api(eve, 'POST', '/api/library', { editionId: evesBook, owner: 'me' })
    await api(alex, 'PUT', `/api/library/books/${mine}/status`, { status: 'read' })
    await api(alex, 'PUT', `/api/library/books/${samsBook}/status`, { status: 'reading' })
    await api(sam, 'PUT', `/api/library/books/${ours}/status`, { status: 'read' })
    await api(alex, 'PUT', `/api/library/books/${mine}/rating`, { rating: 5 })
    await api(sam, 'PUT', `/api/library/books/${ours}/rating`, { rating: 2 })
    await api(alex, 'POST', '/api/up-next', { editionId: ours })
    await api(sam, 'POST', '/api/up-next', { editionId: samsBook })
    await api(alex, 'POST', '/api/wishlist', { editionId: wished })
    await api(sam, 'POST', '/api/wishlist', { editionId: samsWish })
    await api(alex, 'PATCH', `/api/library/books/${ours}`, { title: 'Ours (corrected)' })
    const oursCopy = (await api<BookDetail>(alex, 'GET', `/api/library/books/${ours}`)).body.copies[0]
    await api(sam, 'POST', `/api/library/copies/${oursCopy.id}/loans`, { borrower: 'Kasia', note: 'Back by June' })

    const res = await api<FolioExportV1>(alex, 'GET', '/api/export')
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Disposition')).toMatch(/attachment; filename="folio-alex-\d{4}-\d{2}-\d{2}\.json"/)
    expect(res.headers.get('Cache-Control')).toBe('no-store')

    const data = res.body
    expect(data).toMatchObject({ format: 'folio-export', version: 1, user: { username: 'alex' }, household: { name: 'Home' } })
    const title = (ref: string) => data.books.find((b) => b.ref === ref)?.title
    expect(data.library.map((c) => [title(c.book), c.ownership])).toEqual([
      ['Mine', 'mine'],
      ['Ours (corrected)', 'ours'],
    ])
    // Alex is reading Sam's book: that status is Alex's own data.
    // Only Alex's own ratings: Sam's rating of the shared book stays out.
    expect(data.reading.map((r) => [title(r.book), r.status, r.rating]).sort()).toEqual([
      ['Mine', 'read', 5],
      ['Sams', 'reading', null],
    ])
    expect(data.upNext.map((u) => title(u.book))).toEqual(['Ours (corrected)'])
    expect(data.loans.map((l) => [title(l.book), l.borrower, l.note])).toEqual([['Ours (corrected)', 'Kasia', 'Back by June']])
    expect(data.wishlist.map((w) => title(w.book))).toEqual(['Wished'])
    expect(data.books.map((b) => b.title)).not.toContain('Eves')
    expect(data.books.map((b) => b.title)).not.toContain('Sams Wish')
    expect(data.books.find((b) => b.title === 'Mine')?.isbn13).toBe('9780261102217')
    // Nothing about sign-in: no passwords, salts or login sessions ("readingSessions" are your reading days).
    expect(JSON.stringify(data).replaceAll('"readingSessions"', '')).not.toMatch(/password|salt|session|token/i)
  })
})
