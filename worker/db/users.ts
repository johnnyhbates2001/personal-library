import type { Member } from '../../shared/api'

export interface UserRow {
  id: string
  household_id: string
  username: string
  display_name: string
  password_hash: string
  password_salt: string
  password_iterations: number
}

/** The signed-in person, as every authenticated route sees them. */
export interface SessionUser {
  id: string
  householdId: string
  username: string
  displayName: string
}

export function findUserByUsername(db: D1Database, username: string) {
  return db.prepare('SELECT * FROM users WHERE username = ?').bind(username).first<UserRow>()
}

export async function findUserBySessionId(db: D1Database, sessionId: string, now: number): Promise<SessionUser | null> {
  const row = await db
    .prepare(
      `SELECT u.id, u.household_id, u.username, u.display_name
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ?`,
    )
    .bind(sessionId, now)
    .first<Pick<UserRow, 'id' | 'household_id' | 'username' | 'display_name'>>()
  return row ? { id: row.id, householdId: row.household_id, username: row.username, displayName: row.display_name } : null
}

export async function listHouseholdMembers(db: D1Database, householdId: string): Promise<Member[]> {
  const { results } = await db
    .prepare('SELECT id, username, display_name FROM users WHERE household_id = ? ORDER BY created_at')
    .bind(householdId)
    .all<{ id: string; username: string; display_name: string }>()
  return results.map((r) => ({ id: r.id, username: r.username, displayName: r.display_name }))
}

export function getHousehold(db: D1Database, householdId: string) {
  return db.prepare('SELECT id, name FROM households WHERE id = ?').bind(householdId).first<{ id: string; name: string }>()
}
