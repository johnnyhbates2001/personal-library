import type { AddToLibraryResponse, OwnerChoice, WishlistEntry, WishlistResponse } from '../../shared/api'
import type { Env } from '../env'
import { listHouseholdMembers, type SessionUser } from '../db/users'
import { EDITION_SELECT, toEditionView, type EditionRow, type OverrideColumns } from '../db/editions'
import { isInHouseholdLibrary } from '../db/library'
import { forbidden, HttpError, notFound } from '../lib/http'
import { newId } from '../lib/ids'
import { addToLibrary } from './library'

async function entriesFor(db: D1Database, householdId: string, userId: string): Promise<WishlistEntry[]> {
  const { results } = await db
    .prepare(
      `${EDITION_SELECT.replace('SELECT e.*', 'SELECT w_item.id AS item_id, w_item.added_at AS item_added_at, e.*')}
       JOIN wishlist_items w_item ON w_item.edition_id = e.id
       WHERE w_item.user_id = ?2
       ORDER BY w_item.added_at DESC`,
    )
    .bind(householdId, userId)
    .all<EditionRow & OverrideColumns & { item_id: string; item_added_at: number }>()

  const owned = new Set<string>()
  if (results.length) {
    const { results: ownedRows } = await db
      .prepare('SELECT DISTINCT edition_id FROM library_items WHERE household_id = ?')
      .bind(householdId)
      .all<{ edition_id: string }>()
    for (const r of ownedRows) owned.add(r.edition_id)
  }

  return results.map((row) => ({
    id: row.item_id,
    addedAt: row.item_added_at,
    edition: toEditionView(row).edition,
    inLibrary: owned.has(row.id),
  }))
}

/** Your wishlist, plus the rest of the household's to browse (gift ideas). */
export async function getWishlist(env: Env, user: SessionUser): Promise<WishlistResponse> {
  const members = await listHouseholdMembers(env.DB, user.householdId)
  const all = await Promise.all(members.map(async (m) => ({ member: m, entries: await entriesFor(env.DB, user.householdId, m.id) })))
  return {
    mine: all.find((x) => x.member.id === user.id)?.entries ?? [],
    others: all.filter((x) => x.member.id !== user.id),
  }
}

export async function addToWishlist(env: Env, user: SessionUser, editionId: string): Promise<WishlistResponse> {
  const edition = await env.DB.prepare('SELECT id FROM editions WHERE id = ?').bind(editionId).first()
  if (!edition) throw notFound('We couldn’t find that book.')
  if (await isInHouseholdLibrary(env.DB, user.householdId, editionId)) {
    throw new HttpError(409, 'already_owned', 'This book is already in your library.', { editionId })
  }
  try {
    await env.DB.prepare('INSERT INTO wishlist_items (id, user_id, edition_id, added_at) VALUES (?, ?, ?, ?)')
      .bind(newId(), user.id, editionId, Date.now())
      .run()
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw new HttpError(409, 'already_on_wishlist', 'This book is already on your wishlist.', { editionId })
    }
    throw error
  }
  return getWishlist(env, user)
}

async function requireOwnItem(env: Env, user: SessionUser, itemId: string) {
  const item = await env.DB.prepare('SELECT id, user_id, edition_id FROM wishlist_items WHERE id = ?')
    .bind(itemId)
    .first<{ id: string; user_id: string; edition_id: string }>()
  if (!item) throw notFound('That book isn’t on your wishlist.')
  if (item.user_id !== user.id) {
    // Don't reveal other households' items; a housemate's can be seen but not changed.
    const sameHousehold = await env.DB.prepare('SELECT 1 FROM users WHERE id = ? AND household_id = ?').bind(item.user_id, user.householdId).first()
    throw sameHousehold ? forbidden('That’s on someone else’s wishlist.') : notFound('That book isn’t on your wishlist.')
  }
  return item
}

export async function removeFromWishlist(env: Env, user: SessionUser, itemId: string): Promise<WishlistResponse> {
  await requireOwnItem(env, user, itemId)
  await env.DB.prepare('DELETE FROM wishlist_items WHERE id = ? AND user_id = ?').bind(itemId, user.id).run()
  return getWishlist(env, user)
}

/** "I bought it": the book joins the library (unread) and leaves the wishlist, in
 *  one transaction. */
export async function moveWishlistItemToLibrary(
  env: Env,
  user: SessionUser,
  itemId: string,
  owner: OwnerChoice,
  allowAnotherCopy: boolean,
  location: string | null = null,
): Promise<AddToLibraryResponse> {
  const item = await requireOwnItem(env, user, itemId)
  const result = await addToLibrary(env, user, item.edition_id, owner, allowAnotherCopy, location)
  // If it went to someone else's shelf, addToLibrary removed *their* entry; the
  // purchase still satisfies this wish.
  await env.DB.prepare('DELETE FROM wishlist_items WHERE id = ? AND user_id = ?').bind(itemId, user.id).run()
  return result
}
