import { Link, useParams } from 'react-router-dom'
import type { AuthorBook, AuthorWork } from '../../shared/api'
import { useAuthor, useWishlistWork } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { BookGrid } from '../components/BookGrid'
import { Button, EmptyState, ErrorNotice, NavBar, PageSpinner } from '../components/ui'
import { CheckIcon, PeopleIcon, PlusIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { STATUS_LABEL } from '../lib/format'

/** An author: what you both have by them, who's read what, and their other books. */
export default function AuthorScreen() {
  const { authorId = '' } = useParams()
  const author = useAuthor(authorId)
  const { me, others, nameOf } = useMe()

  if (author.isPending) return <PageSpinner />
  if (author.isError) {
    const gone = author.error instanceof ApiError && author.error.status === 404
    return (
      <main className="pb-16">
        <NavBar />
        {gone ? (
          <EmptyState icon={<PeopleIcon />} title="No such author" message="Nobody in your household has a book by them." />
        ) : (
          <ErrorNotice message={errorMessage(author.error)} onRetry={() => void author.refetch()} />
        )}
      </main>
    )
  }

  const { name, country, books, works } = author.data
  const readCount = (id: string) => books.filter((b) => b.readBy.includes(id)).length
  const readers = [me.id, ...others.map((m) => m.id)].map((id) => ({ id, count: readCount(id) }))
  const owned = books.filter((b) => b.owned).length

  return (
    <main className="pb-16">
      <NavBar />
      <header className="px-5 pb-1">
        <p className="eyebrow">Author</p>
        <h1 className="page-title">{name}</h1>
        <p className="mt-1.5 text-[15px] text-ink-muted">
          {[country && `From ${country.name}`, `${owned} on your shelf`].filter(Boolean).join(' · ')}
        </p>
        <p className="mt-1 text-[14px] text-ink-soft">
          {readers
            .map((r) => `${r.id === me.id ? 'You’ve' : `${nameOf(r.id)} has`} read ${r.count === 0 ? 'none' : r.count === books.length && books.length > 1 ? `all ${r.count}` : r.count}`)
            .join(' · ')}
        </p>
      </header>

      <h2 className="eyebrow mx-5 mt-6 mb-3">In your household</h2>
      <BookGrid>
        {books.map((book) => (
          <HouseholdTile key={book.editionId} book={book} />
        ))}
      </BookGrid>

      {works && works.length > 0 && (
        <section className="mt-8" aria-labelledby="more-by">
          <h2 id="more-by" className="eyebrow mx-5 mb-2.5">
            More by {name}
          </h2>
          <ul className="mx-3 overflow-hidden rounded-[20px] bg-surface">
            {works.map((work, i) => (
              <WorkRow key={work.workId} work={work} first={i === 0} />
            ))}
          </ul>
          <p className="mx-5 mt-2.5 text-[12px] text-ink-faint">From Open Library, most-published first.</p>
        </section>
      )}
    </main>
  )
}

function HouseholdTile({ book }: { book: AuthorBook }) {
  const mark = book.myStatus !== 'unread' ? STATUS_LABEL[book.myStatus] : book.owned ? 'On your shelf' : book.onMyWishlist ? 'On your wishlist' : book.readBy.length ? 'Read in your household' : null
  return (
    <li className="anim-fade">
      <Link to={`/book/${book.editionId}`} className="tap block" aria-label={book.title}>
        <div className={`relative ${book.owned ? '' : 'opacity-75'}`}>
          <BookCover title={book.title} authors={null} coverUrl={book.coverUrl} />
          {book.myStatus === 'read' && (
            <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-paper/90 text-accent" title="Read">
              <CheckIcon className="size-3.5" strokeWidth={2.6} />
            </span>
          )}
        </div>
        <p className="font-display mt-2 line-clamp-2 text-[15px] leading-tight">{book.title}</p>
        <p className="mt-0.5 truncate text-[13px] text-ink-muted">{[book.year, mark].filter(Boolean).join(' · ')}</p>
      </Link>
    </li>
  )
}

function WorkRow({ work, first }: { work: AuthorWork; first: boolean }) {
  const toast = useToast()
  const wish = useWishlistWork()
  return (
    <li className={`flex items-center gap-3 py-2.5 pr-3 pl-3 ${first ? '' : 'border-t border-line'}`}>
      <Link to={`/add/work/${work.workId}`} className="flex min-w-0 flex-1 items-center gap-3">
        <span className="w-10 shrink-0">
          <BookCover title={work.title} authors={null} coverUrl={work.coverUrl} />
        </span>
        <span className="min-w-0">
          <span className="font-display block truncate text-[16px] leading-tight">{work.title}</span>
          {work.year && <span className="block text-[13px] text-ink-muted">{work.year}</span>}
        </span>
      </Link>
      {work.onMyWishlist ? (
        <span className="flex shrink-0 items-center gap-1 text-[13px] text-ink-muted">
          <CheckIcon className="size-3.5" /> Wishlist
        </span>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          icon={<PlusIcon />}
          busy={wish.isPending}
          onClick={() => wish.mutate(work.workId, { onSuccess: () => toast.show(`${work.title} is on your wishlist`), onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })}
        >
          Wishlist
        </Button>
      )}
    </li>
  )
}
