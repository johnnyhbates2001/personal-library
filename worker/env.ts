export interface Env {
  DB: D1Database
  APP_VERSION: string
  /** Optional. Raises the Google Books quota; without it the anonymous quota is used. */
  GOOGLE_BOOKS_API_KEY?: string
  /** Optional. A URL or email included in the User-Agent sent to Open Library. */
  OPENLIBRARY_CONTACT?: string
  /** Optional: adds the current NYT bestseller lists to recommendations. */
  NYT_API_KEY?: string
}
