/**
 * Bulk edit in the Library: one change to many books at once, e.g. after
 * cataloguing a whole bookcase. Each action follows the same rules as changing one
 * book: anyone in the household can place, shelve and tag any copy, but only a
 * copy's owner (or anyone, for a shared copy) can give it away or change its owner.
 * Books the change doesn't apply to are counted as skipped, never an error.
 */
import { MAX_TAGS_PER_BOOK, type BulkAction, type BulkEditResponse } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { householdPlace } from '../db/library'
import { badRequest } from '../lib/http'
import { appendCopyStatement, requireShelf, shelfLabelled } from './bookshelves'
import { resolveOwner } from './library'
import { cleanTag } from './tags'

interface CopyRow {
  id: string
  edition_id: string
  owner_user_id: string | null
}

/** D1 runs a batch as one transaction; keep each one a sensible size. */
async function runBatches(db: D1Database, statements: D1PreparedStatement[]): Promise<D1Result[]> {
  const results: D1Result[] = []
  for (let i = 0; i < statements.length; i += 50) results.push(...(await db.batch(statements.slice(i, i + 50))))
  return results
}

/** Books whose statements changed something, out of the ones selected. */
function tally(selected: number, editionIds: string[], results: D1Result[]): BulkEditResponse {
  const changed = new Set(editionIds.filter((_, i) => (results[i]?.meta.changes ?? 0) > 0)).size
  return { changed, skipped: selected - changed }
}

export async function bulkEdit(env: Env, user: SessionUser, editionIds: string[], action: BulkAction): Promise<BulkEditResponse> {
  const db = env.DB
  const ids = JSON.stringify(editionIds)
  // The household's copies of the selected books, in the order they were selected.
  const { results: copies } = await db
    .prepare(
      `SELECT li.id, li.edition_id, li.owner_user_id FROM library_items li
       JOIN json_each(?2) j ON j.value = li.edition_id
       WHERE li.household_id = ?1 ORDER BY j.key, li.added_at`,
    )
    .bind(user.householdId, ids)
    .all<CopyRow>()
  const books = [...new Set(copies.map((c) => c.edition_id))]
  const selected = editionIds.length
  const now = Date.now()
  const mine = copies.filter((c) => c.owner_user_id === null || c.owner_user_id === user.id)

  switch (action.kind) {
    case 'place': {
      const place = await householdPlace(db, user.householdId, action.location)
      // A shelf's exact label puts the books on that shelf, as for one book.
      const shelfId = place ? await shelfLabelled(env, user, place) : null
      if (shelfId) return bulkEdit(env, user, editionIds, { kind: 'shelf', shelfId })
      const results = await runBatches(
        db,
        copies.map((c) => db.prepare('UPDATE library_items SET location = ?, shelf_id = NULL, shelf_position = NULL, updated_at = ? WHERE id = ?').bind(place, now, c.id)),
      )
      return tally(selected, copies.map((c) => c.edition_id), results)
    }
    case 'shelf': {
      const shelf = await requireShelf(env, user, action.shelfId)
      // Left to right in the order you picked them, after what's already there.
      const results = await runBatches(db, copies.map((c) => appendCopyStatement(db, shelf.id, c.id)))
      return tally(selected, copies.map((c) => c.edition_id), results)
    }
    case 'addTag': {
      const tag = cleanTag(action.tag)
      if (!tag) throw badRequest('Which tag?')
      const known = await db.prepare('SELECT tag FROM book_tags WHERE household_id = ? AND tag = ? COLLATE NOCASE LIMIT 1').bind(user.householdId, tag).first<{ tag: string }>()
      const spelled = known?.tag ?? tag
      const results = await runBatches(
        db,
        books.map((editionId) =>
          db
            .prepare(
              `INSERT INTO book_tags (household_id, edition_id, tag, added_at)
               SELECT ?1, ?2, ?3, ?4
               WHERE NOT EXISTS (SELECT 1 FROM book_tags WHERE household_id = ?1 AND edition_id = ?2 AND tag = ?3 COLLATE NOCASE)
                 AND (SELECT COUNT(*) FROM book_tags WHERE household_id = ?1 AND edition_id = ?2) < ?5`,
            )
            .bind(user.householdId, editionId, spelled, now, MAX_TAGS_PER_BOOK),
        ),
      )
      return tally(selected, books, results)
    }
    case 'removeTag': {
      const tag = cleanTag(action.tag)
      if (!tag) throw badRequest('Which tag?')
      const results = await runBatches(
        db,
        books.map((editionId) => db.prepare('DELETE FROM book_tags WHERE household_id = ? AND edition_id = ? AND tag = ? COLLATE NOCASE').bind(user.householdId, editionId, tag)),
      )
      return tally(selected, books, results)
    }
    case 'owner': {
      const ownerId = await resolveOwner(db, user, action.owner)
      // OR IGNORE: a book they already have their own copy of stays as it is.
      const results = await runBatches(
        db,
        mine.map((c) => db.prepare('UPDATE OR IGNORE library_items SET owner_user_id = ?, updated_at = ? WHERE id = ? AND owner_user_id IS NOT ?').bind(ownerId, now, c.id, ownerId)),
      )
      return tally(selected, mine.map((c) => c.edition_id), results)
    }
    case 'markRead': {
      // Read some time ago, so no dates. Books you've started, paused or abandoned keep their status.
      const results = await runBatches(
        db,
        books.map((editionId) =>
          db
            .prepare(
              `INSERT INTO reading_states (user_id, edition_id, status, updated_at) VALUES (?1, ?2, 'read', ?3)
               ON CONFLICT (user_id, edition_id) DO UPDATE SET status = 'read', started_at = NULL, finished_at = NULL, progress_page = NULL, updated_at = ?3
               WHERE reading_states.status = 'unread'`,
            )
            .bind(user.id, editionId, now),
        ),
      )
      return tally(selected, books, results)
    }
    case 'upNext': {
      const results = await runBatches(
        db,
        books.map((editionId) =>
          db
            .prepare(
              `INSERT OR IGNORE INTO up_next_entries (user_id, edition_id, position, added_at)
               SELECT ?1, ?2, COALESCE((SELECT MAX(position) FROM up_next_entries WHERE user_id = ?1), 0) + 1, ?3
               WHERE NOT EXISTS (SELECT 1 FROM reading_states WHERE user_id = ?1 AND edition_id = ?2 AND status IN ('read', 'did_not_finish'))`,
            )
            .bind(user.id, editionId, now),
        ),
      )
      return tally(selected, books, results)
    }
    case 'remove': {
      // Triggers tidy Up Next, reading states and corrections when a book's last copy goes.
      const results = await runBatches(
        db,
        mine.map((c) => db.prepare('DELETE FROM library_items WHERE id = ? AND household_id = ?').bind(c.id, user.householdId)),
      )
      return tally(selected, mine.map((c) => c.edition_id), results)
    }
  }
}
