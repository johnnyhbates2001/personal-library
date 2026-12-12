import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { MAX_TAG_LENGTH, type TagSummary, type TaggedBook } from '../../shared/api'
import { useEditTag, useTag, useTags } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { BookCover } from '../components/BookCover'
import { BookGrid } from '../components/BookGrid'
import { tagPath } from '../lib/tags'
import { CLOTH, hash } from '../lib/cloth'
import { Button, ConfirmSheet, EmptyState, ErrorNotice, IconButton, NavBar, PageSpinner, Sheet, TextField } from '../components/ui'
import { CheckIcon, LibraryIcon, PencilIcon, TagIcon, TrashIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { shakeElement } from '../lib/motion'

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** Every tag as a collection: a little stack of covers and how many books. */
export function TagsScreen() {
  return (
    <main className="pb-16">
      <NavBar title="Collections" subtitle="Your tags as themed shelves" />
      <div className="pt-3">
        <CollectionsList />
      </div>
    </main>
  )
}

/**
 * The collections themselves, with no page around them: the Collections screen shows
 * them under its title, and the Library under its segmented control.
 */
export function CollectionsList() {
  const tags = useTags()
  if (tags.isPending) return <PageSpinner label="Loading collections" variant="cards" rows={4} />
  if (tags.isError) return <ErrorNotice message={errorMessage(tags.error)} onRetry={() => void tags.refetch()} />
  if (tags.data.tags.length === 0) {
    return <EmptyState icon={<TagIcon />} title="No collections yet" message="Tag a book from its page, like Classics or Summer reads, and each tag becomes a shelf here." />
  }
  return (
    <ul className="stagger grid grid-cols-2 gap-3 px-5 sm:grid-cols-3">
      {tags.data.tags.map((tag, i) => (
        <CollectionCard key={tag.name} tag={tag} index={i} />
      ))}
    </ul>
  )
}

/** Three spines per collection: a tall one, a slim one, and one leaning on them. */
const SPINES = [
  { width: 22, height: 70 },
  { width: 16, height: 62 },
  { width: 28, height: 80, lean: true },
]

function CollectionCard({ tag, index }: { tag: TagSummary; index: number }) {
  const seed = hash(tag.name)
  return (
    <li style={{ ['--i' as string]: index }}>
      <Link to={tagPath(tag.name)} className="tap block rounded-[20px] bg-surface pt-4 transition-transform duration-300 ease-[var(--ease-land)] hover:-translate-y-1">
        <span aria-hidden="true" className="flex h-[86px] items-end gap-0.5 px-3">
          {SPINES.slice(0, Math.min(3, Math.max(1, tag.count))).map((sp, k) => (
            <span
              key={k}
              // The spines stand up one after another as the card arrives.
              className="anim-spine block rounded-[2px] shadow-[inset_2px_0_0_rgb(255_255_255/0.08),inset_-2px_0_0_rgb(0_0_0/0.25)]"
              style={{
                width: sp.width,
                height: sp.height,
                background: CLOTH[(seed + k * 3) % CLOTH.length]![0],
                transform: sp.lean ? 'rotate(10deg)' : undefined,
                transformOrigin: 'bottom left',
                marginLeft: sp.lean ? 3 : undefined,
                animationDelay: `${Math.min(index, 10) * 38 + 120 + k * 60}ms`,
              }}
            />
          ))}
        </span>
        <span aria-hidden="true" className="mx-1.5 block h-1.5 rounded-[2px] bg-plank" />
        <span className="block px-3.5 pt-3 pb-3.5">
          <span className="font-display block truncate text-[17px] leading-[1.15]">{tag.name}</span>
          <span className="mt-0.5 block text-[12px] text-ink-muted">{plural(tag.count, 'book')}</span>
        </span>
      </Link>
    </li>
  )
}

/** One collection: every book with the tag, on the shelf or only read. */
export function TagScreen() {
  const { name = '' } = useParams()
  const tag = useTag(name)
  const [editing, setEditing] = useState(false)

  if (tag.isPending) {
    return (
      <main className="pb-16">
        <NavBar title={name} />
        <PageSpinner variant="cards" rows={4} />
      </main>
    )
  }
  if (tag.isError) {
    const gone = tag.error instanceof ApiError && tag.error.status === 404
    return (
      <main className="pb-16">
        <NavBar title={gone ? undefined : name} />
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
        title={tag.data.name}
        subtitle={
          <span className="flex items-center gap-1.5">
            <TagIcon className="size-4 shrink-0" />
            Collection · {plural(books.length, 'book')}
            {owned < books.length && ` · ${owned} on the shelf`}
          </span>
        }
        right={
          <IconButton label="Rename or delete this tag" onClick={() => setEditing(true)} className="text-accent">
            <PencilIcon />
          </IconButton>
        }
      />
      {owned > 0 && (
        <div className="px-5 pt-1">
          <Link to={`/?tag=${encodeURIComponent(tag.data.name)}`} className="tap inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-accent">
            <LibraryIcon className="size-4.5" />
            Filter the Library by this tag
          </Link>
        </div>
      )}
      <div className="pt-4">
        <BookGrid>
          {books.map((book, i) => (
            <TaggedTile key={book.editionId} book={book} index={i} />
          ))}
        </BookGrid>
      </div>
      {editing && <EditTagSheet name={tag.data.name} count={books.length} onClose={() => setEditing(false)} />}
    </main>
  )
}

function TaggedTile({ book, index }: { book: TaggedBook; index: number }) {
  return (
    // BookGrid's list can't take the stagger class, so each tile rises in turn by hand.
    <li className="anim-rise" style={{ animationDelay: `${Math.min(index, 10) * 38}ms` }}>
      <Link to={`/book/${book.editionId}`} className="tap block" aria-label={`${book.title}${book.authors ? ` by ${book.authors}` : ''}`}>
        <div className={`relative ${book.owned ? '' : 'opacity-75'}`}>
          <BookCover title={book.title} authors={book.authors} coverUrl={book.coverUrl} />
          {book.myStatus === 'reading' && (
            <span className="absolute top-1.5 left-1.5 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-accent-ink uppercase">Reading</span>
          )}
          {book.myStatus === 'read' && (
            <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-paper/90 text-accent" title="Read">
              <CheckIcon className="size-3.5" strokeWidth={2.6} />
            </span>
          )}
        </div>
        <p className="font-display mt-2 line-clamp-2 text-[15px] leading-tight">{book.title}</p>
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
  const field = useRef<HTMLDivElement>(null)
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
              onError: (err) => {
                setError(errorMessage(err))
                shakeElement(field.current)
              },
            })
          }}
        >
          <div ref={field}>
            <TextField label="Name" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_TAG_LENGTH} hint="Renaming to a tag you already use merges the two." autoFocus />
          </div>
          {error && (
            <p key={error} className="anim-fade text-[15px] text-danger" role="alert">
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
