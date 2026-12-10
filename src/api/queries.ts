import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type {
  AddToLibraryResponse,
  BookDetail,
  EditableEditionFields,
  EditionCandidate,
  LibraryPage,
  LibrarySort,
  LookupResponse,
  ManualBookRequest,
  OwnerChoice,
  OwnerFilter,
  ReadingStatus,
  StatusFilter,
  UpNextResponse,
  WishlistResponse,
  WorkSearchResult,
} from '../../shared/api'
import { api } from './client'

export const keys = {
  me: ['me'] as const,
  library: ['library'] as const,
  libraryList: (filters: LibraryFilters) => ['library', 'list', filters] as const,
  book: (editionId: string) => ['book', editionId] as const,
  upNext: ['upNext'] as const,
  wishlist: ['wishlist'] as const,
  search: (by: string, q: string) => ['search', by, q] as const,
  workEditions: (workId: string) => ['workEditions', workId] as const,
}

// ─── Library ─────────────────────────────────────────────────────────────────────

export interface LibraryFilters {
  q: string
  owner: OwnerFilter
  status: StatusFilter
  sort: LibrarySort
}

const PAGE_SIZE = 60

export function useLibrary(filters: LibraryFilters) {
  return useInfiniteQuery({
    queryKey: keys.libraryList(filters),
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ offset: String(pageParam), limit: String(PAGE_SIZE), sort: filters.sort, owner: filters.owner, status: filters.status })
      if (filters.q.trim()) params.set('q', filters.q.trim())
      return api.get<LibraryPage>(`/library?${params}`)
    },
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset,
    placeholderData: keepPreviousData,
  })
}

export function useBook(editionId: string) {
  return useQuery({ queryKey: keys.book(editionId), queryFn: () => api.get<BookDetail>(`/library/books/${editionId}`) })
}

/** Everything that might show a book after it changes. */
function invalidateBooks(qc: QueryClient, editionId?: string) {
  void qc.invalidateQueries({ queryKey: keys.library })
  void qc.invalidateQueries({ queryKey: keys.upNext })
  void qc.invalidateQueries({ queryKey: keys.wishlist })
  if (editionId) void qc.invalidateQueries({ queryKey: keys.book(editionId) })
}

export function useSetStatus(editionId: string, myId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (status: ReadingStatus) => api.put<BookDetail>(`/library/books/${editionId}/status`, { status }),
    // Change the screen immediately; roll back if the server says no.
    onMutate: async (status) => {
      await qc.cancelQueries({ queryKey: keys.book(editionId) })
      const previous = qc.getQueryData<BookDetail>(keys.book(editionId))
      if (previous) {
        const others = previous.readers.filter((r) => r.userId !== myId)
        const mine = previous.readers.find((r) => r.userId === myId)
        qc.setQueryData<BookDetail>(keys.book(editionId), {
          ...previous,
          readers: [...others, { userId: myId, status, startedAt: mine?.startedAt ?? null, finishedAt: mine?.finishedAt ?? null, rating: mine?.rating ?? null }],
          upNextUserIds: status === 'read' ? previous.upNextUserIds.filter((id) => id !== myId) : previous.upNextUserIds,
        })
      }
      return { previous }
    },
    onError: (_error, _status, context) => {
      if (context?.previous) qc.setQueryData(keys.book(editionId), context.previous)
    },
    onSuccess: (book) => qc.setQueryData(keys.book(editionId), book),
    onSettled: () => invalidateBooks(qc),
  })
}

export function useSetRating(editionId: string, myId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (rating: number | null) => api.put<BookDetail>(`/library/books/${editionId}/rating`, { rating }),
    onMutate: async (rating) => {
      await qc.cancelQueries({ queryKey: keys.book(editionId) })
      const previous = qc.getQueryData<BookDetail>(keys.book(editionId))
      if (previous) {
        const mine = previous.readers.find((r) => r.userId === myId)
        qc.setQueryData<BookDetail>(keys.book(editionId), {
          ...previous,
          readers: [
            ...previous.readers.filter((r) => r.userId !== myId),
            { userId: myId, status: mine?.status ?? 'unread', startedAt: mine?.startedAt ?? null, finishedAt: mine?.finishedAt ?? null, rating },
          ],
        })
      }
      return { previous }
    },
    onError: (_error, _rating, context) => {
      if (context?.previous) qc.setQueryData(keys.book(editionId), context.previous)
    },
    onSuccess: (book) => qc.setQueryData(keys.book(editionId), book),
  })
}

export function useUpdateBook(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (changes: Partial<EditableEditionFields>) => api.patch<BookDetail>(`/library/books/${editionId}`, changes),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      invalidateBooks(qc)
    },
  })
}

export function useAddToLibrary() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { editionId: string; owner: OwnerChoice; allowAnotherCopy?: boolean }) => api.post<AddToLibraryResponse>('/library', input),
    onSuccess: (result) => {
      qc.setQueryData(keys.book(result.book.edition.id), result.book)
      invalidateBooks(qc)
    },
  })
}

export function useRemoveCopy(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (copyId: string) => api.delete<{ ok: true }>(`/library/copies/${copyId}`),
    onSuccess: () => invalidateBooks(qc, editionId),
  })
}

export function useChangeOwner(editionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ copyId, owner }: { copyId: string; owner: OwnerChoice }) => api.patch<BookDetail>(`/library/copies/${copyId}`, { owner }),
    onSuccess: (book) => {
      qc.setQueryData(keys.book(editionId), book)
      invalidateBooks(qc)
    },
  })
}

// ─── Up Next ─────────────────────────────────────────────────────────────────────

export function useUpNext() {
  return useQuery({ queryKey: keys.upNext, queryFn: () => api.get<UpNextResponse>('/up-next') })
}

export function useToggleUpNext() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ editionId, add }: { editionId: string; add: boolean }) =>
      add ? api.post<UpNextResponse>('/up-next', { editionId }) : api.delete<UpNextResponse>(`/up-next/${editionId}`),
    onSuccess: (data, { editionId }) => {
      qc.setQueryData(keys.upNext, data)
      void qc.invalidateQueries({ queryKey: keys.book(editionId) })
      void qc.invalidateQueries({ queryKey: keys.library })
    },
  })
}

export function useReorderUpNext() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (editionIds: string[]) => api.put<UpNextResponse>('/up-next/order', { editionIds }),
    onMutate: async (editionIds) => {
      await qc.cancelQueries({ queryKey: keys.upNext })
      const previous = qc.getQueryData<UpNextResponse>(keys.upNext)
      if (previous) {
        const byId = new Map(previous.mine.map((e) => [e.editionId, e]))
        qc.setQueryData<UpNextResponse>(keys.upNext, {
          ...previous,
          mine: editionIds.map((id, i) => ({ ...byId.get(id)!, position: i + 1 })),
        })
      }
      return { previous }
    },
    onError: (_e, _ids, context) => {
      if (context?.previous) qc.setQueryData(keys.upNext, context.previous)
      void qc.invalidateQueries({ queryKey: keys.upNext })
    },
    onSuccess: (data) => qc.setQueryData(keys.upNext, data),
  })
}

// ─── Wishlist ────────────────────────────────────────────────────────────────────

export function useWishlist() {
  return useQuery({ queryKey: keys.wishlist, queryFn: () => api.get<WishlistResponse>('/wishlist') })
}

export function useAddToWishlist() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (editionId: string) => api.post<WishlistResponse>('/wishlist', { editionId }),
    onSuccess: (data) => qc.setQueryData(keys.wishlist, data),
  })
}

export function useRemoveFromWishlist() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (itemId: string) => api.delete<WishlistResponse>(`/wishlist/${itemId}`),
    onSuccess: (data) => qc.setQueryData(keys.wishlist, data),
  })
}

export function useMoveToLibrary() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ itemId, owner, allowAnotherCopy }: { itemId: string; owner: OwnerChoice; allowAnotherCopy?: boolean }) =>
      api.post<AddToLibraryResponse>(`/wishlist/${itemId}/move-to-library`, { owner, allowAnotherCopy }),
    onSuccess: (result) => {
      qc.setQueryData(keys.book(result.book.edition.id), result.book)
      invalidateBooks(qc)
    },
  })
}

// ─── Discovery ───────────────────────────────────────────────────────────────────

export function lookupIsbn(isbn: string) {
  return api.get<LookupResponse>(`/books/isbn/${encodeURIComponent(isbn)}`)
}

export function importOpenLibraryEdition(olEditionId: string) {
  return api.post<LookupResponse>(`/books/openlibrary/${olEditionId}`)
}

export function createManualBook(input: ManualBookRequest) {
  return api.post<LookupResponse>('/books/manual', input)
}

export type SearchBy = 'any' | 'title' | 'author'

export function useSearch(q: string, by: SearchBy) {
  const query = q.trim()
  return useQuery({
    queryKey: keys.search(by, query.toLowerCase()),
    queryFn: () => api.get<{ results: WorkSearchResult[] }>(`/books/search?${new URLSearchParams({ q: query, by })}`).then((r) => r.results),
    enabled: query.length >= 2,
    staleTime: 10 * 60 * 1000,
    meta: { persist: false },
    placeholderData: keepPreviousData,
  })
}

export function useWorkEditions(workId: string) {
  return useQuery({
    queryKey: keys.workEditions(workId),
    queryFn: () => api.get<{ editions: EditionCandidate[] }>(`/books/works/${workId}/editions`).then((r) => r.editions),
    staleTime: 30 * 60 * 1000,
    meta: { persist: false },
  })
}
