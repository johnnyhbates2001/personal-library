import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { OwnerChoice, WishlistEntry } from '../../shared/api'
import { useMoveToLibrary, useRecommendations, useRemoveFromWishlist, useSuggestions, useWishlist } from '../api/queries'
import { ApiError, errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { OwnerPicker } from '../components/OwnerPicker'
import { Button, Collapse, EmptyState, ErrorNotice, IconButton, PageHeader, PageSpinner, Sheet } from '../components/ui'
import { OwnerDot } from '../components/BookGrid'
import { surname } from '../lib/spine'
import { BagIcon, ChevronRightIcon, PlusIcon, SparkleIcon, WishlistIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { editionLine } from '../lib/format'
import { BuyLinks } from '../components/BuyLinks'
import { useNewPicks } from '../lib/badges'
import { flyToTab } from '../lib/motion'
import { useFlipOnChange } from '../lib/useFlip'

/**
 * Wishlist: books you'd like, and what you might like. "You might want" at the top is a
 * taste of Discover (with a dot when there are new picks), then your wishes, then your
 * housemates' (gift ideas).
 */
export function WishlistScreen() {
  const wishlist = useWishlist()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [buying, setBuying] = useState<WishlistEntry | null>(null)
  const mine = wishlist.data?.mine ?? []
  const list = useRef<HTMLUListElement>(null)
  useFlipOnChange(list, mine.map((e) => e.id).join(','))

  return (
    <main className="pb-tabbar">
      <PageHeader
        title="Wishlist"
        lamp={false}
        subtitle={mine.length ? (mine.length === 1 ? '1 book to look out for' : `${mine.length} books to look out for`) : undefined}
        actions={
          <IconButton raised label="Add to your wishlist" onClick={() => navigate('/add?for=wishlist')}>
            <PlusIcon strokeWidth={1.6} />
          </IconButton>
        }
      />
      {wishlist.isPending ? (
        <PageSpinner />
      ) : wishlist.isError && !wishlist.data ? (
        <ErrorNotice message={errorMessage(wishlist.error)} onRetry={() => void wishlist.refetch()} />
      ) : (
        <div className="anim-content">
          <YouMightWant />

          <div className="mx-5 mt-8 mb-2.5 flex items-center justify-between gap-3">
            <h2 className="font-display text-[22px]">Your wishes</h2>
            {mine.length > 0 && (
              <button type="button" className="tap -my-2 min-h-11 rounded-full px-3 text-[15px] font-semibold text-accent" onClick={() => setEditing((v) => !v)}>
                {editing ? 'Done' : 'Edit'}
              </button>
            )}
          </div>
          {mine.length === 0 ? (
            <EmptyState
              icon={<WishlistIcon />}
              title="Found something interesting?"
              message="Save it here for later."
              action={<Button onClick={() => navigate('/add?for=wishlist')}>Find a book</Button>}
            />
          ) : (
            <ul ref={list} className="stagger space-y-2.5 px-5">
              {mine.map((entry, i) => (
                <WishlistRow key={entry.id} entry={entry} index={i} editing={editing} onBuy={() => setBuying(entry)} />
              ))}
            </ul>
          )}

          {wishlist.data?.others.map(({ member, entries }) => (
            <section key={member.id} aria-labelledby={`wl-${member.id}`} className="mx-5 mt-[30px]">
              <div className="flex items-center gap-2.5">
                <OwnerDot userId={member.id} size="md" />
                <div>
                  <h2 id={`wl-${member.id}`} className="font-display text-[20px] leading-tight">
                    {member.displayName}’s wishlist
                  </h2>
                  <p className="text-[13px] text-ink-muted">{entries.length ? 'Gift ideas, perhaps.' : 'Nothing on it yet.'}</p>
                </div>
              </div>
              {entries.length > 0 && (
                <ul className="stagger mt-3 border-t border-line">
                  {entries.map((entry, i) => (
                    <li key={entry.id} className="border-b border-line" style={{ ['--i' as string]: i }}>
                      <Link to={`/book/${entry.edition.id}`} className="tap flex min-h-12 items-center justify-between gap-2.5 py-3 text-[15px]">
                        <span className="min-w-0 truncate">
                          {entry.edition.title}
                          {entry.edition.authors && <span className="text-ink-muted"> · {surname(entry.edition.authors) ?? entry.edition.authors}</span>}
                        </span>
                        <span className={`shrink-0 text-[12px] ${entry.inLibrary ? 'text-good' : 'text-ink-muted'}`}>
                          {entry.inLibrary ? 'On the shelf' : entry.anyEdition ? 'Any edition' : 'This edition'}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
      {buying && <BuySheet entry={buying} onClose={() => setBuying(null)} />}
    </main>
  )
}

/**
 * A taste of Discover: books a housemate suggested, then the top picks, with a way
 * through to all of them. Says so when there's something new.
 */
function YouMightWant() {
  const recs = useRecommendations()
  const suggestions = useSuggestions()
  const picks = useNewPicks()
  const items = [
    ...(suggestions.data?.received ?? []).map((s) => ({ key: `s-${s.id}`, to: `/book/${s.editionId}`, title: s.title, authors: s.authors, coverUrl: s.coverUrl, why: 'Suggested to you' })),
    ...(recs.data?.picks ?? []).map((p) => ({ key: p.workId, to: `/add/work/${p.workId}`, title: p.title, authors: p.authors, coverUrl: p.coverUrl, why: p.reason })),
  ].slice(0, 10)
  const fresh = picks.releases + picks.suggested
  return (
    <section aria-labelledby="ymw-h" className="mx-5 mt-2 rounded-[22px] bg-surface pt-4 pb-[18px]">
      <div className="flex items-center justify-between gap-3 px-[18px]">
        <h2 id="ymw-h" className="font-display flex items-center gap-2 text-[20px]">
          You might want
          {picks.unseen && <span className="anim-badge rounded-full bg-accent px-2 py-0.5 font-sans text-[11px] font-semibold text-accent-ink">{fresh} new</span>}
        </h2>
        <Link to="/discover" className="tap -my-2 flex min-h-11 items-center gap-0.5 text-[14px] font-semibold text-accent">
          Discover
          <ChevronRightIcon className="size-4" />
        </Link>
      </div>
      {recs.isPending ? (
        <ul className="flex gap-3 overflow-hidden px-[18px] pt-3" aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="w-[84px] shrink-0">
              <div className="skeleton aspect-[2/3] rounded-[4px_8px_8px_4px]" />
              <div className="skeleton mt-2 h-3 w-4/5 rounded" />
            </li>
          ))}
        </ul>
      ) : items.length ? (
        <ul className="scroll-x stagger flex gap-3 px-[18px] pt-3">
          {items.map((item, i) => (
            <li key={item.key} className="w-[84px] shrink-0" style={{ ['--i' as string]: i }}>
              <Link to={item.to} className="tap block" aria-label={`${item.title}. ${item.why}`}>
                <BookCover title={item.title} authors={item.authors} coverUrl={item.coverUrl} />
                <p className="mt-1.5 line-clamp-2 text-[11px] leading-[1.3] text-ink-muted">{item.why}</p>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Link to="/discover" className="tap mx-[18px] mt-3 flex items-center gap-3 text-[14px] text-ink-muted">
          <SparkleIcon className="size-5 shrink-0 text-accent" />
          Rate a few books and Folio will find more you’d like.
        </Link>
      )}
    </section>
  )
}

function WishlistRow({ entry, index, editing, onBuy }: { entry: WishlistEntry; index: number; editing: boolean; onBuy: () => void }) {
  const remove = useRemoveFromWishlist()
  const toast = useToast()
  const [shops, setShops] = useState(false)
  const { edition } = entry
  const details = entry.anyEdition ? 'Any edition' : editionLine(edition)
  return (
    <li data-flip={entry.id} data-wish={entry.id} className="rounded-[20px] bg-surface p-3.5" style={{ ['--i' as string]: index }}>
      <div className="flex gap-3.5">
        <Link to={`/book/${edition.id}`} className="w-[58px] shrink-0" aria-label={edition.title}>
          <BookCover title={edition.title} authors={edition.authors} coverUrl={edition.coverUrl} />
        </Link>
        <div className="min-w-0 flex-1">
          <Link to={`/book/${edition.id}`} className="font-display line-clamp-2 block text-[18px] leading-[1.15]">
            {edition.title}
          </Link>
          <p className="mt-[3px] truncate text-[13px] text-ink-muted">{[edition.authors, details].filter(Boolean).join(' · ')}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {editing ? (
              <Button
                key="remove"
                size="sm"
                variant="ghost"
                className="anim-fade bg-danger-tint !font-normal !text-danger"
                onClick={() => remove.mutate(entry.id, { onSuccess: () => toast.show('Removed from wishlist'), onError: (e) => toast.show(errorMessage(e), { tone: 'error' }) })}
              >
                Remove
              </Button>
            ) : (
              <>
                <Button size="sm" onClick={onBuy}>
                  Bought it
                </Button>
                {!entry.inLibrary && (
                  <Button size="sm" variant="secondary" className="!font-normal" aria-expanded={shops} aria-controls={`shops-${entry.id}`} onClick={() => setShops((v) => !v)}>
                    Where to buy
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <Collapse open={shops && !editing} id={`shops-${entry.id}`}>
        <BuyLinks compact book={{ title: edition.title, authors: edition.authors, isbn13: entry.anyEdition ? null : edition.isbn13 }} />
      </Collapse>
    </li>
  )
}

function BuySheet({ entry, onClose }: { entry: WishlistEntry; onClose: () => void }) {
  const move = useMoveToLibrary()
  const toast = useToast()
  const navigate = useNavigate()
  const { others } = useMe()
  const [owner, setOwner] = useState<OwnerChoice>('me')
  const [duplicate, setDuplicate] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const buy = (allowAnotherCopy = false) =>
    move.mutate(
      { itemId: entry.id, owner, allowAnotherCopy },
      {
        onSuccess: (result) => {
          // The cover flies from its row to the Library tab.
          flyToTab(document.querySelector(`[data-wish="${CSS.escape(entry.id)}"] [data-cover]`), 'library')
          onClose()
          toast.show(`${entry.edition.title} is in your library`, { action: { label: 'View', onClick: () => navigate(`/book/${result.book.edition.id}`) } })
        },
        onError: (e) => {
          if (e instanceof ApiError && e.code === 'already_owned' && !allowAnotherCopy) setDuplicate(true)
          else setError(errorMessage(e))
        },
      },
    )

  return (
    <Sheet open onClose={onClose} title="Bought it">
      <div className="space-y-4 pt-1 pb-3">
        <div className="flex items-center gap-3.5">
          <div className="w-14 shrink-0">
            <BookCover title={entry.edition.title} authors={entry.edition.authors} coverUrl={entry.edition.coverUrl} />
          </div>
          <p className="text-[14px] leading-[1.45] text-ink-soft">
            <em className="font-display text-ink">{entry.edition.title}</em> will join your library as unread and leave your wishlist.
          </p>
        </div>
        {entry.anyEdition && (
          <div className="rounded-2xl bg-raised px-4 py-3 text-[15px]">
            <p>Which edition did you get?</p>
            <div className="mt-2 flex flex-wrap gap-x-4">
              <Link to="/scan" onClick={onClose} className="min-h-11 content-center font-semibold text-accent">
                Scan its barcode
              </Link>
              {entry.edition.openLibraryWorkId && (
                <Link to={`/add/work/${entry.edition.openLibraryWorkId}`} onClick={onClose} className="min-h-11 content-center font-semibold text-accent">
                  Choose from the list
                </Link>
              )}
            </div>
            <p className="mt-1 text-[13px] text-ink-muted">It leaves your wishlist when you add it. Or just add the edition shown:</p>
          </div>
        )}
        {others.length > 0 && <OwnerPicker value={owner} onChange={setOwner} />}
        {duplicate ? (
          <>
            <p className="rounded-2xl bg-raised px-4 py-3 text-[15px]">Someone in your household already owns this book. Add a second copy?</p>
            <Button size="lg" className="w-full" busy={move.isPending} onClick={() => buy(true)}>
              Yes, add another copy
            </Button>
          </>
        ) : (
          <Button size="lg" className="w-full" icon={<BagIcon />} busy={move.isPending} onClick={() => buy()}>
            Add to library
          </Button>
        )}
        {error && (
          <p className="text-center text-[15px] text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  )
}
