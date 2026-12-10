/**
 * Lending: recording that a household copy is with someone outside the household.
 * Anyone in the household can record or end a loan, whoever owns the copy: it's a
 * fact about where the book is, not a change of ownership.
 */
import type { BookDetail, LoanEntry, LoansResponse } from '../../shared/api'
import type { Env } from '../env'
import type { SessionUser } from '../db/users'
import { effective } from '../db/editions'
import { getCopy } from '../db/library'
import { HttpError, notFound } from '../lib/http'
import { newId } from '../lib/ids'
import { getBookDetail } from './library'

export async function lendCopy(
  env: Env,
  user: SessionUser,
  copyId: string,
  input: { borrower: string; lentAt: number; note: string | null },
): Promise<BookDetail> {
  const copy = await getCopy(env.DB, user.householdId, copyId)
  if (!copy) throw notFound('That copy isn’t in your library.')
  try {
    await env.DB.prepare(
      `INSERT INTO loans (id, household_id, copy_id, borrower, lent_at, lent_by_user_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(newId(), user.householdId, copyId, input.borrower, input.lentAt, user.id, input.note, Date.now())
      .run()
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw new HttpError(409, 'conflict', 'That copy is already lent out. Mark it returned first.')
    }
    throw error
  }
  return getBookDetail(env, user, copy.edition_id)
}

export async function returnLoan(env: Env, user: SessionUser, loanId: string): Promise<BookDetail> {
  const loan = await env.DB.prepare(
    `SELECT l.id, li.edition_id FROM loans l JOIN library_items li ON li.id = l.copy_id
     WHERE l.id = ? AND l.household_id = ? AND l.returned_at IS NULL`,
  )
    .bind(loanId, user.householdId)
    .first<{ id: string; edition_id: string }>()
  if (!loan) throw notFound('That loan isn’t open.')
  await env.DB.prepare('UPDATE loans SET returned_at = ? WHERE id = ?').bind(Date.now(), loanId).run()
  return getBookDetail(env, user, loan.edition_id)
}

export async function listLoans(env: Env, user: SessionUser): Promise<LoansResponse> {
  const [active, borrowers] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare(
      `SELECT l.id, l.copy_id, l.borrower, l.lent_at, l.lent_by_user_id, l.note,
         li.edition_id, li.owner_user_id,
         ${effective('title')} AS title, ${effective('authors_text')} AS authors, ${effective('cover_url')} AS cover_url
       FROM loans l
       JOIN library_items li ON li.id = l.copy_id
       JOIN editions e ON e.id = li.edition_id
       LEFT JOIN household_edition_overrides o ON o.household_id = l.household_id AND o.edition_id = e.id
       WHERE l.household_id = ? AND l.returned_at IS NULL
       ORDER BY l.lent_at`,
    ).bind(user.householdId),
    env.DB.prepare(
      `SELECT borrower FROM loans WHERE household_id = ? GROUP BY borrower COLLATE NOCASE ORDER BY MAX(lent_at) DESC LIMIT 12`,
    ).bind(user.householdId),
  ])
  return {
    active: active.results.map(
      (r): LoanEntry => ({
        id: r.id as string,
        copyId: r.copy_id as string,
        editionId: r.edition_id as string,
        title: r.title as string,
        authors: (r.authors as string | null) ?? null,
        coverUrl: (r.cover_url as string | null) ?? null,
        ownerUserId: (r.owner_user_id as string | null) ?? null,
        borrower: r.borrower as string,
        lentAt: r.lent_at as number,
        lentByUserId: (r.lent_by_user_id as string | null) ?? null,
        note: (r.note as string | null) ?? null,
      }),
    ),
    borrowers: borrowers.results.map((r) => r.borrower as string),
  }
}
