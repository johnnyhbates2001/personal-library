import { useQuery } from '@tanstack/react-query'
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { TidyBook, TidyResponse } from '../../shared/api'
import { api, errorMessage } from '../api/client'
import { BookCover } from '../components/BookCover'
import { EmptyState, ErrorNotice, NavBar, PageSpinner } from '../components/ui'
import { CheckIcon, ChevronRightIcon } from '../components/icons'

/** Gaps on the shelf, each with a way to fix it. */
export default function TidyScreen() {
  const tidy = useQuery({ queryKey: ['tidy'], queryFn: () => api.get<TidyResponse>('/tidy') })
  if (tidy.isPending) return <PageSpinner />
  if (tidy.isError) {
    return (
      <main className="pb-16">
        <NavBar />
        <ErrorNotice message={errorMessage(tidy.error)} onRetry={() => void tidy.refetch()} />
      </main>
    )
  }
  const { notLinked, noCover, noPages, noCountry, twoEditions } = tidy.data
  const all = notLinked.total + noCover.total + noPages.total + noCountry.total + twoEditions.length
  return (
    <main className="pb-16">
      <NavBar title="Tidy up" subtitle={all ? 'Small gaps on your shelf. Fixing them makes stats, the map and Discover better.' : undefined} />
      {all === 0 ? (
        <EmptyState icon={<CheckIcon />} title="All tidy" message="Every book on your shelf has a cover, a page count and an author with a country, and nothing is here twice." />
      ) : (
        <>
          <Group title="Not linked to Open Library" total={notLinked.total} hint="Typed in by hand. Find each on Open Library to get its series, subjects and author pages.">
            {notLinked.books.map((b) => (
              <Row key={b.editionId} book={b} to={`/book/${b.editionId}?link=1`} />
            ))}
          </Group>
          <Group title="No cover" total={noCover.total} hint="Open the book, then Edit details to paste a cover link.">
            {noCover.books.map((b) => (
              <Row key={b.editionId} book={b} to={`/book/${b.editionId}?edit=1`} />
            ))}
          </Group>
          <Group title="No page count" total={noPages.total} hint="Page counts drive reading pace, lengths and Year in Books. Add one in Edit details.">
            {noPages.books.map((b) => (
              <Row key={b.editionId} book={b} to={`/book/${b.editionId}?edit=1`} />
            ))}
          </Group>
          <Group
            title="Author with no country"
            total={noCountry.total}
            hint="Folio finds where authors are from on Wikidata. These authors aren’t there yet, or aren’t linked to Open Library."
          >
            {noCountry.books.map((b) => (
              <Row key={b.editionId} book={b} to={`/author/${b.authorsWithoutCountry[0]?.id ?? ''}`} note={b.authorsWithoutCountry.map((a) => a.name).join(', ')} />
            ))}
          </Group>
          <Group title="Here in two editions" total={twoEditions.length} hint="You own the same book in more than one edition. Keep both, or remove a copy from its page.">
            {twoEditions.map((g) => (
              <Fragment key={g.workTitle}>
                {g.books.map((b, i) => (
                  <Row key={b.editionId} book={b} to={`/book/${b.editionId}`} note={i === 0 ? `${g.books.length} editions of ${g.workTitle}` : null} />
                ))}
              </Fragment>
            ))}
          </Group>
        </>
      )}
    </main>
  )
}

function Group({ title, total, hint, children }: { title: string; total: number; hint: string; children: ReactNode }) {
  if (!total) return null
  return (
    <section className="mt-6">
      <h2 className="eyebrow mx-5">
        {title} · {total}
      </h2>
      <p className="mx-5 mt-1 mb-2.5 text-[13px] text-ink-muted">{hint}</p>
      <ul className="mx-3 overflow-hidden rounded-[20px] bg-surface [&>li+li]:border-t [&>li+li]:border-line">{children}</ul>
    </section>
  )
}

function Row({ book, to, note }: { book: TidyBook; to: string; note?: string | null }) {
  return (
    <li>
      <Link to={to} className="tap flex items-center gap-3 px-3 py-2.5">
        <span className="w-9 shrink-0">
          <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="font-display block truncate text-[16px] leading-tight">{book.title}</span>
          <span className="block truncate text-[13px] text-ink-muted">{note ?? book.authors ?? 'Unknown author'}</span>
        </span>
        <ChevronRightIcon className="size-4 shrink-0 text-ink-faint" />
      </Link>
    </li>
  )
}
