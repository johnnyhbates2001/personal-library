/**
 * Tags and collections: the household's own labels for books. Everyone in the
 * household shares them; a tag with its books is a themed shelf.
 */
import { MAX_TAG_LENGTH, MAX_TAGS_PER_BOOK, type BookDetail, type ReadingStatus, type TagResponse, type TagsResponse } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { effective } from '../db/editions'
import { householdSeesBook } from '../db/library'
import { badRequest, notFound } from '../lib/http'
import { getBookDetail } from './library'

/** One space between words, at most 40 characters; empty = none. */
export function cleanTag(value: string): string | null {
  const text = value.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH).trim()
  return text || null
}

/** The household's existing spellings, by lower case, so "classics" files with "Classics". */
async function knownSpellings(env: Env, user: SessionUser): Promise<Map<string, string>> {
  const { results } = await env.DB.prepare('SELECT DISTINCT tag FROM book_tags WHERE household_id = ?').bind(user.householdId).all<{ tag: string }>()
  return new Map(results.map((r) => [r.tag.toLowerCase(), r.tag]))
}

/** Replaces a book's tags. Anyone in the household can, on any book they can see. */
export async function setBookTags(env: Env, user: SessionUser, editionId: string, wanted: string[]): Promise<BookDetail> {
  await getBookDetail(env, user, editionId) // 404 unless the household can see the book
  const known = await knownSpellings(env, user)
  const tags = new Map<string, string>()
  for (const raw of wanted) {
    const tag = cleanTag(raw)
    if (tag && !tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), known.get(tag.toLowerCase()) ?? tag)
  }
  if (tags.size > MAX_TAGS_PER_BOOK) throw badRequest(`A book can have at most ${MAX_TAGS_PER_BOOK} tags.`)

  const db = env.DB
  const now = Date.now()
  const keep = [...tags.values()]
  await db.batch([
    // Tags no longer wanted go; ones already there keep when they were added.
    db
      .prepare(`DELETE FROM book_tags WHERE household_id = ? AND edition_id = ?${keep.length ? ` AND tag NOT IN (${keep.map(() => '?').join(', ')})` : ''}`)
      .bind(user.householdId, editionId, ...keep),
    ...keep.map((tag) => db.prepare('INSERT OR IGNORE INTO book_tags (household_id, edition_id, tag, added_at) VALUES (?, ?, ?, ?)').bind(user.householdId, editionId, tag, now)),
  ])
  return getBookDetail(env, user, editionId)
}

export async function listTags(env: Env, user: SessionUser): Promise<TagsResponse> {
  const { results } = await env.DB.prepare(
    `SELECT t.tag, t.added_at, ${effective('cover_url')} AS cover_url
     FROM book_tags t
     JOIN editions e ON e.id = t.edition_id
     LEFT JOIN household_edition_overrides o ON o.household_id = t.household_id AND o.edition_id = t.edition_id
     WHERE t.household_id = ?1 AND ${householdSeesBook('t', '?1')}
     ORDER BY t.added_at DESC`,
  )
    .bind(user.householdId)
    .all<{ tag: string; cover_url: string | null }>()
  const byTag = new Map<string, { name: string; count: number; covers: string[] }>()
  for (const r of results) {
    const key = r.tag.toLowerCase()
    const entry = byTag.get(key) ?? { name: r.tag, count: 0, covers: [] }
    entry.count++
    if (r.cover_url && entry.covers.length < 3) entry.covers.push(r.cover_url)
    byTag.set(key, entry)
  }
  return { tags: [...byTag.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })) }
}

/** A collection: every book with the tag that the household can still see. */
export async function getTag(env: Env, user: SessionUser, name: string): Promise<TagResponse> {
  const tag = cleanTag(name)
  if (!tag) throw notFound('There’s no tag with that name.')
  const { results } = await env.DB.prepare(
    `SELECT t.edition_id, t.tag, t.added_at, ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url,
       EXISTS (SELECT 1 FROM library_items li WHERE li.household_id = ?1 AND li.edition_id = t.edition_id) AS owned,
       (SELECT r.status FROM reading_states r WHERE r.user_id = ?2 AND r.edition_id = t.edition_id) AS my_status
     FROM book_tags t
     JOIN editions e ON e.id = t.edition_id
     LEFT JOIN household_edition_overrides o ON o.household_id = t.household_id AND o.edition_id = t.edition_id
     WHERE t.household_id = ?1 AND t.tag = ?3 AND ${householdSeesBook('t', '?1')}
     ORDER BY t.added_at DESC, title COLLATE NOCASE`,
  )
    .bind(user.householdId, user.id, tag)
    .all<{ edition_id: string; tag: string; added_at: number; title: string; authors: string | null; cover_url: string | null; owned: number; my_status: ReadingStatus | null }>()
  if (results.length === 0) throw notFound('There’s no tag with that name.')
  return {
    name: results[0]!.tag,
    books: results.map((r) => ({
      editionId: r.edition_id,
      title: r.title,
      authors: r.authors,
      coverUrl: r.cover_url,
      owned: r.owned === 1,
      myStatus: r.my_status ?? 'unread',
      taggedAt: r.added_at,
    })),
  }
}

/** Renames a tag on every book. Renaming to a tag that already exists merges the two. */
export async function renameTag(env: Env, user: SessionUser, from: string, to: string): Promise<TagResponse> {
  const old = cleanTag(from)
  const next = cleanTag(to)
  if (!next) throw badRequest('A tag needs a name.')
  if (!old) throw notFound('There’s no tag with that name.')
  const db = env.DB
  const exists = await db.prepare('SELECT 1 AS yes FROM book_tags WHERE household_id = ? AND tag = ? LIMIT 1').bind(user.householdId, old).first()
  if (!exists) throw notFound('There’s no tag with that name.')

  if (old.toLowerCase() === next.toLowerCase()) {
    // Just a change of case.
    await db.prepare('UPDATE book_tags SET tag = ? WHERE household_id = ? AND tag = ?').bind(next, user.householdId, old).run()
  } else {
    const spelling = (await knownSpellings(env, user)).get(next.toLowerCase()) ?? next
    await db.batch([
      db
        .prepare('INSERT OR IGNORE INTO book_tags (household_id, edition_id, tag, added_at) SELECT household_id, edition_id, ?, added_at FROM book_tags WHERE household_id = ? AND tag = ?')
        .bind(spelling, user.householdId, old),
      db.prepare('DELETE FROM book_tags WHERE household_id = ? AND tag = ?').bind(user.householdId, old),
    ])
  }
  return getTag(env, user, next)
}

/** Takes a tag off every book. The books themselves are untouched. */
export async function deleteTag(env: Env, user: SessionUser, name: string): Promise<void> {
  const tag = cleanTag(name)
  if (!tag) throw notFound('There’s no tag with that name.')
  const { meta } = await env.DB.prepare('DELETE FROM book_tags WHERE household_id = ? AND tag = ?').bind(user.householdId, tag).run()
  if (!meta.changes) throw notFound('There’s no tag with that name.')
}
