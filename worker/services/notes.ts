/**
 * Private notes and favourite quotes on a book. Yours to write and change; anyone
 * in your household can read them. Nobody outside the household ever sees them.
 */
import type { BookDetail, BookNote, NoteKind } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { notFound } from '../lib/http'
import { newId } from '../lib/ids'
import { getBookDetail } from './library'

export async function listNotes(db: D1Database, householdId: string, editionId: string): Promise<BookNote[]> {
  const { results } = await db
    .prepare(
      `SELECT n.id, n.user_id, n.kind, n.body, n.page, n.created_at, n.updated_at
       FROM book_notes n JOIN users u ON u.id = n.user_id AND u.household_id = ?
       WHERE n.edition_id = ? ORDER BY n.created_at`,
    )
    .bind(householdId, editionId)
    .all<{ id: string; user_id: string; kind: NoteKind; body: string; page: number | null; created_at: number; updated_at: number }>()
  return results.map((r) => ({ id: r.id, userId: r.user_id, kind: r.kind, body: r.body, page: r.page, createdAt: r.created_at, updatedAt: r.updated_at }))
}

/** A note on a book the household can see (owns, wishes for or has read). */
export async function addNote(env: Env, user: SessionUser, editionId: string, note: { kind: NoteKind; body: string; page: number | null }): Promise<BookDetail> {
  await getBookDetail(env, user, editionId)
  const now = Date.now()
  await env.DB.prepare('INSERT INTO book_notes (id, user_id, edition_id, kind, body, page, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(newId(), user.id, editionId, note.kind, note.body, note.page, now, now)
    .run()
  return getBookDetail(env, user, editionId, { force: true })
}

async function requireMyNote(env: Env, user: SessionUser, noteId: string) {
  const row = await env.DB.prepare('SELECT edition_id FROM book_notes WHERE id = ? AND user_id = ?').bind(noteId, user.id).first<{ edition_id: string }>()
  // Someone else's note reads as missing: only the writer can change it.
  if (!row) throw notFound('That note isn’t yours to change, or it’s gone.')
  return row
}

export async function updateNote(env: Env, user: SessionUser, noteId: string, change: { body: string; page: number | null }): Promise<BookDetail> {
  const note = await requireMyNote(env, user, noteId)
  await env.DB.prepare('UPDATE book_notes SET body = ?, page = ?, updated_at = ? WHERE id = ?').bind(change.body, change.page, Date.now(), noteId).run()
  return getBookDetail(env, user, note.edition_id, { force: true })
}

export async function deleteNote(env: Env, user: SessionUser, noteId: string): Promise<BookDetail> {
  const note = await requireMyNote(env, user, noteId)
  await env.DB.prepare('DELETE FROM book_notes WHERE id = ?').bind(noteId).run()
  return getBookDetail(env, user, note.edition_id, { force: true })
}
