import { useDeferredValue, useState } from 'react'
import type { BookDetail } from '../../shared/api'
import { useLinkBook, useSearch } from '../api/queries'
import { errorMessage } from '../api/client'
import { BookCover } from './BookCover'
import { Button, Sheet, Spinner } from './ui'
import { SearchIcon } from './icons'
import { useToast } from './Toast'
import { shakeElement } from '../lib/motion'

/**
 * For a book typed in by hand: find it on Open Library and link it, so it gets
 * its series, subjects, "More like this" and author pages. What you typed stays.
 */
export function LinkBookCard({ book, startOpen = false }: { book: BookDetail; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const { edition } = book
  if (edition.source !== 'manual' || edition.openLibraryWorkId) return null
  return (
    <section className="mx-5 mt-[30px] rounded-[20px] border border-line p-[18px]">
      <p className="text-[15px] font-semibold">Typed in by hand</p>
      <p className="mt-1 text-[14px] text-ink-soft">Find it on Open Library to add its series, subjects, similar books and author pages. Nothing you typed is changed.</p>
      <Button variant="secondary" size="sm" className="mt-3" icon={<SearchIcon />} onClick={() => setOpen(true)}>
        Find it on Open Library
      </Button>
      {open && <LinkSheet book={book} onClose={() => setOpen(false)} />}
    </section>
  )
}

function LinkSheet({ book, onClose }: { book: BookDetail; onClose: () => void }) {
  const toast = useToast()
  const { edition } = book
  const firstAuthor = edition.authors?.split(',')[0]?.trim()
  const [q, setQ] = useState(`${edition.title}${firstAuthor ? ` ${firstAuthor}` : ''}`)
  const search = useSearch(useDeferredValue(q), 'any')
  const link = useLinkBook(edition.id)
  const results = search.data ?? []
  return (
    <Sheet open onClose={onClose} title="Which book is it?">
      <div className="pt-1 pb-4">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-ink-muted" strokeWidth={1.8} />
          <input
            type="search"
            aria-label="Search Open Library"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="min-h-11 w-full rounded-[14px] border border-line bg-surface py-2.5 pr-3 pl-10 text-[15px] outline-none focus:border-accent"
          />
        </div>
        {search.isPending && q.trim().length >= 2 ? (
          // Shimmering rows shaped like the results on their way.
          <ul className="mt-3 divide-y divide-line" aria-busy="true" aria-label="Searching">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="flex items-center gap-3 py-2.5">
                <div className="skeleton aspect-[2/3] w-10 shrink-0 rounded-[3px_5px_5px_3px]" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="skeleton h-4 w-3/5 rounded" />
                  <div className="skeleton h-3 w-2/5 rounded" />
                </div>
              </li>
            ))}
          </ul>
        ) : search.isError ? (
          <p className="py-6 text-center text-[14px] text-danger">{errorMessage(search.error)}</p>
        ) : results.length === 0 ? (
          <p className="py-6 text-center text-[14px] text-ink-muted">No matches. Try fewer words, or just the title.</p>
        ) : (
          <ul className="stagger mt-3 divide-y divide-line">
            {results.slice(0, 12).map((r, i) => (
              <li key={r.openLibraryWorkId} style={{ ['--i' as string]: i }}>
                <button
                  type="button"
                  disabled={link.isPending}
                  onClick={(e) => {
                    const row = e.currentTarget
                    link.mutate(r.openLibraryWorkId, {
                      onSuccess: () => {
                        toast.show('Linked to Open Library')
                        onClose()
                      },
                      onError: (err) => {
                        shakeElement(row)
                        toast.show(errorMessage(err), { tone: 'error' })
                      },
                    })
                  }}

                  className="tap flex w-full items-center gap-3 py-2.5 text-left disabled:opacity-60"
                >
                  <div className="w-10 shrink-0">
                    <BookCover title={r.title} authors={r.authors} coverUrl={r.coverUrl} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-display truncate text-[16px]">{r.title}</p>
                    <p className="truncate text-[13px] text-ink-muted">
                      {[r.authors, r.firstPublishYear].filter(Boolean).join(' · ')}
                      {r.editionCount > 1 ? ` · ${r.editionCount} editions` : ''}
                    </p>
                  </div>
                  {link.isPending && link.variables === r.openLibraryWorkId && <Spinner />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  )
}
