import type { Env } from './env'
import { Router } from './lib/router'
import { errorResponse, HttpError, json } from './lib/http'
import { handleLogin, handleLogout, handleMe } from './routes/auth'
import {
  handleAddToLibrary,
  handleChangeCopyOwner,
  handleGetBook,
  handleListLibrary,
  handleRemoveCopy,
  handleSetRating,
  handleSetStatus,
  handleUpdateBook,
  handleGetSeries,
  handleGetRelated,
  handleSetProgress,
  handleSetReadingDates,
  handleSetCopyLocation,
  handleSetCopySpecial,
  handleListLocations,
  handlePickNextRead,
  handleLogSession,
  handleDeleteSession,
  handleGetTidyList,
  handleBulkEdit,
} from './routes/library'
import { handleAddUpNext, handleGetUpNext, handleRemoveUpNext, handleReorderUpNext } from './routes/upNext'
import { handleAddWishlist, handleAddWorkToWishlist, handleGetWishlist, handleMoveWishlistToLibrary, handleRemoveWishlist } from './routes/wishlist'
import { handleGetAuthor,
  handleLinkBook, handleGetWork, handleImportOpenLibraryEdition, handleImportTypicalEdition, handleLookupIsbn, handleManualBook, handleSearch, handleWorkEditions } from './routes/books'
import { handleExport } from './routes/export'
import { handleImport } from './routes/import'
import { handleRestore } from './routes/restore'
import {
  handleBorrowBook,
  handleDeleteBorrowing,
  handleDismissSuggestion,
  handleListLenders,
  handleListSuggestions,
  handleReturnBorrowing,
  handleSuggestBook,
  handleUpdateBorrowing,
} from './routes/borrowings'
import { handleGetCountries, handleGetDna, handleGetStats, handleSetChallenge, handleSetGoal } from './routes/stats'
import { handleLendCopy, handleListLoans, handleReturnLoan } from './routes/loans'
import { handleDeleteTag, handleGetTag, handleListTags, handleRenameTag, handleSetBookTags } from './routes/tags'
import {
  handleAddShelf,
  handleAppendToShelf,
  handleConvertPlace,
  handleCreateBookcase,
  handleCreateRoom,
  handleDeleteBookcase,
  handleDeleteRoom,
  handleDeleteShelf,
  handleListShelves,
  handleSetShelfBooks,
  handleShelveCopy,
  handleUpdateBookcase,
  handleUpdateRoom,
} from './routes/bookshelves'
import { handleAddNote, handleDeleteNote, handleUpdateNote } from './routes/notes'
import { handleAddPastRead, handleCancelReread, handleDeletePastRead, handleStartReread } from './routes/rereads'
import { handleCountNewReleases, handleDismissRecommendation, handleGetRecommendations, handleRefreshRecommendations } from './routes/recommendations'

const router = new Router()

router.get('/api/health', () => json({ ok: true }))

router.post('/api/auth/login', handleLogin)
router.post('/api/auth/logout', handleLogout)
router.get('/api/me', handleMe)

router.get('/api/library', handleListLibrary)
router.post('/api/library', handleAddToLibrary)
router.post('/api/library/bulk', handleBulkEdit)
router.get('/api/library/books/:editionId', handleGetBook)
router.patch('/api/library/books/:editionId', handleUpdateBook)
router.put('/api/library/books/:editionId/status', handleSetStatus)
router.put('/api/library/books/:editionId/rating', handleSetRating)
router.put('/api/library/books/:editionId/progress', handleSetProgress)
router.put('/api/library/books/:editionId/dates', handleSetReadingDates)
router.post('/api/library/books/:editionId/sessions', handleLogSession)
router.delete('/api/sessions/:sessionId', handleDeleteSession)
router.post('/api/library/books/:editionId/notes', handleAddNote)
router.patch('/api/notes/:noteId', handleUpdateNote)
router.delete('/api/notes/:noteId', handleDeleteNote)
router.post('/api/library/books/:editionId/reread', handleStartReread)
router.post('/api/library/books/:editionId/link', handleLinkBook)
router.delete('/api/library/books/:editionId/reread', handleCancelReread)
router.post('/api/library/books/:editionId/past-reads', handleAddPastRead)
router.delete('/api/past-reads/:readId', handleDeletePastRead)
router.get('/api/library/books/:editionId/series', handleGetSeries)
router.get('/api/library/books/:editionId/related', handleGetRelated)
router.put('/api/library/books/:editionId/tags', handleSetBookTags)
router.patch('/api/library/copies/:copyId', handleChangeCopyOwner)
router.put('/api/library/copies/:copyId/location', handleSetCopyLocation)
router.put('/api/library/copies/:copyId/special', handleSetCopySpecial)
router.get('/api/library/pick', handlePickNextRead)
router.get('/api/locations', handleListLocations)
router.get('/api/tidy', handleGetTidyList)
router.get('/api/shelves', handleListShelves)
router.post('/api/shelves/rooms', handleCreateRoom)
router.patch('/api/shelves/rooms/:roomId', handleUpdateRoom)
router.delete('/api/shelves/rooms/:roomId', handleDeleteRoom)
router.post('/api/shelves/bookcases', handleCreateBookcase)
router.patch('/api/shelves/bookcases/:bookcaseId', handleUpdateBookcase)
router.delete('/api/shelves/bookcases/:bookcaseId', handleDeleteBookcase)
router.post('/api/shelves/bookcases/:bookcaseId/shelves', handleAddShelf)
router.delete('/api/shelves/:shelfId', handleDeleteShelf)
router.put('/api/shelves/:shelfId/books', handleSetShelfBooks)
router.post('/api/shelves/:shelfId/books', handleAppendToShelf)
router.post('/api/shelves/convert', handleConvertPlace)
router.put('/api/library/copies/:copyId/shelf', handleShelveCopy)
router.get('/api/tags', handleListTags)
router.get('/api/tags/:name', handleGetTag)
router.patch('/api/tags/:name', handleRenameTag)
router.delete('/api/tags/:name', handleDeleteTag)
router.delete('/api/library/copies/:copyId', handleRemoveCopy)

router.get('/api/up-next', handleGetUpNext)
router.post('/api/up-next', handleAddUpNext)
router.put('/api/up-next/order', handleReorderUpNext)
router.delete('/api/up-next/:editionId', handleRemoveUpNext)

router.get('/api/wishlist', handleGetWishlist)
router.post('/api/wishlist', handleAddWishlist)
router.post('/api/wishlist/works', handleAddWorkToWishlist)
router.delete('/api/wishlist/:itemId', handleRemoveWishlist)
router.post('/api/wishlist/:itemId/move-to-library', handleMoveWishlistToLibrary)

router.get('/api/books/isbn/:isbn', handleLookupIsbn)
router.get('/api/books/search', handleSearch)
router.get('/api/books/works/:workId', handleGetWork)
router.get('/api/authors/:authorId', handleGetAuthor)
router.get('/api/books/works/:workId/editions', handleWorkEditions)
router.post('/api/books/works/:workId/typical', handleImportTypicalEdition)
router.post('/api/books/openlibrary/:editionId', handleImportOpenLibraryEdition)
router.post('/api/books/manual', handleManualBook)

router.get('/api/export', handleExport)

router.post('/api/import', handleImport)
router.post('/api/restore', handleRestore)
router.post('/api/library/books/:editionId/borrowings', handleBorrowBook)
router.get('/api/borrowings/lenders', handleListLenders)
router.patch('/api/borrowings/:borrowingId', handleUpdateBorrowing)
router.post('/api/borrowings/:borrowingId/return', handleReturnBorrowing)
router.delete('/api/borrowings/:borrowingId', handleDeleteBorrowing)
router.post('/api/library/books/:editionId/suggestions', handleSuggestBook)
router.get('/api/suggestions', handleListSuggestions)
router.delete('/api/suggestions/:suggestionId', handleDismissSuggestion)
router.get('/api/stats', handleGetStats)
router.put('/api/stats/goal', handleSetGoal)
router.put('/api/stats/challenges', handleSetChallenge)
router.get('/api/countries', handleGetCountries)
router.get('/api/dna', handleGetDna)
router.get('/api/loans', handleListLoans)
router.post('/api/library/copies/:copyId/loans', handleLendCopy)
router.post('/api/loans/:loanId/return', handleReturnLoan)

router.get('/api/recommendations', handleGetRecommendations)
router.post('/api/recommendations/refresh', handleRefreshRecommendations)
router.get('/api/recommendations/new-count', handleCountNewReleases)
router.post('/api/recommendations/:workId/dismiss', handleDismissRecommendation)

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * CSRF protection. The session cookie is SameSite=Lax, which already stops other
 * sites sending it with POST/PUT/PATCH/DELETE; as a second layer, any request that
 * changes data must come from Folio's own origin. Browsers always send Origin (or
 * Sec-Fetch-Site) with those methods, so a missing header means a non-browser
 * client, which has no ambient cookie to abuse anyway.
 */
export function isCrossSiteWrite(request: Request, url: URL): boolean {
  if (SAFE_METHODS.has(request.method)) return false
  const origin = request.headers.get('Origin')
  if (origin) return origin !== url.origin
  const site = request.headers.get('Sec-Fetch-Site')
  return site !== null && site !== 'same-origin' && site !== 'none'
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers)
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Referrer-Policy', 'same-origin')
  headers.set('X-Frame-Options', 'DENY')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) {
      // Static assets are served before the Worker runs; this is only reached if the
      // asset binding passes a request through.
      return new Response('Not found', { status: 404 })
    }

    let response: Response
    try {
      if (isCrossSiteWrite(request, url)) throw new HttpError(403, 'forbidden', 'This request was blocked.')
      const match = router.match(request.method, url.pathname)
      if ('allowed' in match) {
        throw match.allowed.length
          ? new HttpError(405, 'invalid_request', 'That isn’t supported here.')
          : new HttpError(404, 'not_found', 'Not found.')
      }
      response = await match.handler({ request, env, ctx, url, params: match.params })
    } catch (error) {
      if (error instanceof HttpError) {
        response = errorResponse(error)
      } else {
        // Log the detail for `wrangler tail`; the user only ever sees a generic message.
        console.error('Unhandled error', request.method, url.pathname, error)
        response = errorResponse(new HttpError(500, 'internal', 'Something went wrong on our side. Please try again.'))
      }
    }
    return withSecurityHeaders(response)
  },
} satisfies ExportedHandler<Env>
