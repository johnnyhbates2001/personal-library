import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { MAX_TAG_LENGTH, type TagSummary, type TaggedBook } from '../../shared/api'
import { useEditTag, useTag, useTags } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { BookCover } from '../components/BookCover'
import { BookGrid } from '../components/BookGrid'
import { tagPath } from '../lib/tags'
import { Button, ConfirmSheet, EmptyState, ErrorNotice, IconButton, NavBar, PageSpinner, Sheet, TextField } from '../components/ui'
import { CheckIcon, LibraryIcon, PencilIcon, TagIcon, TrashIcon } from '../components/icons'
import { useToast } from '../components/Toast'

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** Every tag as a collection: a little stack of covers and how many books. */
export function TagsScreen() {
  const tags = useTags()
  return (
    <main className="pb-16">
      <NavBar />
      <header className="px-5 pb-1">
        <h1 className="page-title">Collections</h1>
      </header>
      {tags.isPending ? (
        <PageSpinner />
      ) : tags.isError ? (
        <ErrorNotice message={errorMessage(tags.error)} onRetry={() => void tags.refetch()} />
      ) : tags.data.tags.length === 0 ? (
        <EmptyState
          icon={<TagIcon />}
          title="No collections yet"
          message="Tag a book from its page, like Classics or Summer reads, and each tag becomes a shelf here."
        />
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-6 px-5 pt-4 sm:grid-cols-3">
          {tags.data.tags.map((tag) => (
            <CollectionCard key={tag.name} tag={tag} />
          ))}
        </ul>
      )}
    </main>
  )
}

/** Where each cover sits in the fan, front first, by how many there are. */
const FAN: Record<number, { left: number; turn: number }[]> = {
  1: [{ left: 28, turn: 0 }],
  2: [{ left: 40, turn: 5 }, { left: 16, turn: -5 }],
  3: [{ left: 28, turn: 0 }, { left: 47, turn: 8 }, { left: 9, turn: -8 }],
}

function CollectionCard({ tag }: { tag: TagSummary }) {
  // Up to three covers, fanned like books leaning on each other; the newest in front.
  const covers: (string | null)[] = tag.covers.length ? tag.covers.slice(0, 3) : [null]
  const fan = FAN[covers.length]!
  return (
    <li>
      <Link to={tagPath(tag.name)} className="tap block">
        <div className="relative aspect-[4/3.4] rounded-2xl bg-sunken" aria-hidden="true">
          {covers.map((url, i) => (
            <div
              key={i}
              className="absolute bottom-[10%] w-[44%] origin-bottom"
              style={{ left: `${fan[i]!.left}%`, transform: `rotate(${fan[i]!.turn}deg)`, zIndex: 3 - i }}
            >
              <BookCover title={tag.name} coverUrl={url} />
            </div>
          ))}
        </div>
        <p className="font-display mt-2 truncate text-[17px] leading-tight font-medium">{tag.name}</p>
        <p className="mt-0.5 text-[13px] text-ink-muted">{plural(tag.count, 'book')}</p>
      </Link>
    </li>
  )
}

/** One collection: every book with the tag, on the shelf or only read. */
export function TagScreen() {
  const { name = '' } = useParams()
  const tag = useTag(name)
  const [editing, setEditing] = useState(false)

  if (tag.isPending) return <PageSpinner />
  if (tag.isError) {
    const gone = tag.error instanceof ApiError && tag.error.status === 404
    return (
      <main className="pb-16">
        <NavBar />
        {gone ? (
          <EmptyState icon={<TagIcon />} title="No such tag" message="It may have been renamed or deleted." action={<Link to="/tags" className="min-h-11 content-center text-[15px] font-semibold text-accent">All collections</Link>} />
        ) : (
          <ErrorNotice message={errorMessage(tag.error)} onRetry={() => void tag.refetch()} />
        )}
      </main>
    )
  }

  const { books } = tag.data
  const owned = books.filter((b) => b.owned).length
  return (
    <main className="pb-16">
      <NavBar
        right={
          <IconButton label="Rename or delete this tag" onClick={() => setEditing(true)} className="text-accent">
            <PencilIcon />
          </IconButton>
        }
      />
      <header className="px-5 pb-1">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold tracking-wide text-ink-faint uppercase">
          <TagIcon className="size-4" />
          Collection
        </p>
        <h1 className="page-title">{tag.data.name}</h1>
        <p className="mt-1 text-[15px] text-ink-muted">
          {plural(books.length, 'book')}
          {owned < books.length && ` · ${owned} on the shelf`}
        </p>
      </header>
      {owned > 0 && (
        <div className="px-5 pt-1">
          <Link to={`/?tag=${encodeURIComponent(tag.data.name)}`} className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-accent">
            <LibraryIcon className="size-4.5" />
            Filter the Library by this tag
          </Link>
        </div>
      )}
      <div className="pt-4">
        <BookGrid>
          {books.map((book) => (
            <TaggedTile key={book.editionId} book={book} />
          ))}
        </BookGrid>
      </div>
      {editing && <EditTagSheet name={tag.data.name} count={books.length} onClose={() => setEditing(false)} />}
    </main>
  )
}

function TaggedTile({ book }: { book: TaggedBook }) {
  return (
    <li className="anim-fade">
      <Link to={`/book/${book.editionId}`} className="tap block" aria-label={`${book.title}${book.authors ? ` by ${book.authors}` : ''}`}>
        <div className={`relative ${book.owned ? '' : 'opacity-75'}`}>
          <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
          {book.myStatus === 'reading' && (
            <span className="absolute top-1.5 left-1.5 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-accent-ink uppercase shadow-card">Reading</span>
          )}
          {book.myStatus === 'read' && (
            <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-paper/90 text-accent shadow-card" title="Read">
              <CheckIcon className="size-3.5" strokeWidth={2.6} />
            </span>
          )}
        </div>
        <p className="font-display mt-2 line-clamp-2 text-[15px] leading-tight font-medium">{book.title}</p>
        {book.authors && <p className="mt-0.5 truncate text-[13px] text-ink-muted">{book.authors}</p>}
        {!book.owned && <p className="mt-0.5 truncate text-[13px] text-ink-faint">Not on the shelf</p>}
      </Link>
    </li>
  )
}

function EditTagSheet({ name, count, onClose }: { name: string; count: number; onClose: () => void }) {
  const navigate = useNavigate()
  const toast = useToast()
  const edit = useEditTag(name)
  const [draft, setDraft] = useState(name)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const next = draft.replace(/\s+/g, ' ').trim()

  return (
    <>
      <Sheet open={!confirming} onClose={onClose} title="Edit tag">
        <form
          className="space-y-4 pt-1 pb-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!next || next === name) return onClose()
            setError(null)
            edit.mutate(next, {
              onSuccess: (result) => {
                onClose()
                navigate(tagPath(result?.name ?? next), { replace: true })
              },
              onError: (err) => setError(errorMessage(err)),
            })
          }}
        >
          <TextField label="Name" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_TAG_LENGTH} hint="Renaming to a tag you already use merges the two." autoFocus />
          {error && (
            <p className="text-[15px] text-danger" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full" busy={edit.isPending} disabled={!next}>
            Save
          </Button>
          <Button variant="secondary" size="lg" className="w-full !text-danger" icon={<TrashIcon />} onClick={() => setConfirming(true)}>
            Delete tag
          </Button>
        </form>
      </Sheet>
      <ConfirmSheet
        open={confirming}
        title={`Delete “${name}”?`}
        message={`The tag comes off ${count === 1 ? 'its book' : `all ${count} books`}. The books themselves stay where they are.`}
        confirmLabel="Delete tag"
        busy={edit.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() =>
          edit.mutate(null, {
            onSuccess: () => {
              toast.show(`Deleted “${name}”`)
              navigate('/tags', { replace: true })
            },
            onError: (err) => {
              setConfirming(false)
              setError(errorMessage(err))
            },
          })
        }
      />
    </>
  )
}

export default TagsScreen
