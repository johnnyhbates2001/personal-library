import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MAX_TAG_LENGTH, MAX_TAGS_PER_BOOK, type BookDetail } from '../../shared/api'
import { useSetBookTags, useTags } from '../api/queries'
import { errorMessage } from '../api/client'
import { tagPath } from '../lib/tags'
import { Button, Sheet } from './ui'
import { CloseIcon, TagIcon } from './icons'

/** The household's tags on a book, each opening its collection, and a way to change them. */
export function BookTags({ book }: { book: BookDetail }) {
  const [editing, setEditing] = useState(false)
  return (
    <section aria-label="Tags" className="mx-5 mt-6">
      <div className="flex flex-wrap items-center gap-2">
        {book.tags.map((tag) => (
          <Link key={tag} to={tagPath(tag)} className="tap flex min-h-[34px] items-center rounded-full bg-raised px-3.5 text-[13px] text-ink">
            <span className="mr-1 text-ink-faint" aria-hidden="true">
              #
            </span>
            {tag}
          </Link>
        ))}
        <button type="button" onClick={() => setEditing(true)} className="tap flex min-h-[34px] items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3.5 text-[13px] text-ink-muted">
          {book.tags.length ? (
            'Edit tags'
          ) : (
            <>
              <TagIcon className="-ml-0.5 size-4" />
              Add a tag
            </>
          )}
        </button>
      </div>
      {editing && <TagsSheet book={book} onClose={() => setEditing(false)} />}
    </section>
  )
}

function TagsSheet({ book, onClose }: { book: BookDetail; onClose: () => void }) {
  const all = useTags()
  const save = useSetBookTags(book.edition.id)
  const [chosen, setChosen] = useState(book.tags)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)

  const has = (name: string) => chosen.some((t) => t.toLowerCase() === name.toLowerCase())
  const full = chosen.length >= MAX_TAGS_PER_BOOK
  const add = (raw: string) => {
    const name = raw.replace(/\s+/g, ' ').trim()
    if (!name || has(name) || full) return
    // A name the household already uses keeps its spelling.
    setChosen([...chosen, all.data?.tags.find((t) => t.name.toLowerCase() === name.toLowerCase())?.name ?? name])
    setDraft('')
  }
  const typed = draft.trim().toLowerCase()
  const suggestions = (all.data?.tags ?? []).filter((t) => !has(t.name) && (!typed || t.name.toLowerCase().includes(typed)))

  return (
    <Sheet open onClose={onClose} title="Tags">
      <div className="space-y-5 pt-1 pb-4">
        <p className="text-[15px] text-ink-muted">Your own labels, shared with your household. Each tag is also a collection you can browse.</p>

        {chosen.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Tags on this book">
            {chosen.map((tag) => (
              <li key={tag}>
                <button
                  type="button"
                  onClick={() => setChosen(chosen.filter((t) => t !== tag))}
                  aria-label={`Remove ${tag}`}
                  className="tap flex min-h-10 items-center gap-1 rounded-full bg-accent pr-2.5 pl-3.5 text-[14px] font-medium text-accent-ink"
                >
                  {tag}
                  <CloseIcon className="size-4 opacity-70" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            add(draft)
          }}
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={MAX_TAG_LENGTH}
            placeholder={full ? `${MAX_TAGS_PER_BOOK} tags is the most` : 'New tag, e.g. Summer reads'}
            disabled={full}
            aria-label="New tag"
            enterKeyHint="done"
            autoCapitalize="sentences"
            className="min-h-[52px] min-w-0 flex-1 rounded-[14px] border border-line bg-raised px-4 py-3 text-[16px] outline-none placeholder:text-ink-faint focus:border-accent disabled:opacity-60"
          />
          <Button type="submit" variant="solid" disabled={!draft.trim() || full}>
            Add
          </Button>
        </form>

        {suggestions.length > 0 && (
          <div>
            <h3 className="mb-2 eyebrow">{typed ? 'Matching tags' : 'Your tags'}</h3>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => add(t.name)}
                  disabled={full}
                  className="tap flex min-h-10 items-center rounded-full border border-line-strong px-3.5 text-[14px] text-ink disabled:opacity-50"
                >
                  {t.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {error && (
          <p className="text-[15px] text-danger" role="alert">
            {error}
          </p>
        )}
        <Button
          size="lg"
          className="w-full"
          busy={save.isPending}
          onClick={() => {
            setError(null)
            // A typed name not yet added counts too.
            const tags = draft.trim() && !has(draft) && !full ? [...chosen, draft] : chosen
            save.mutate(tags, { onSuccess: onClose, onError: (e) => setError(errorMessage(e)) })
          }}
        >
          Save
        </Button>
      </div>
    </Sheet>
  )
}
