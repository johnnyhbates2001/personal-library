import { useState } from 'react'
import type { BulkAction, BulkEditResponse, OwnerChoice } from '../../shared/api'
import { useBulkEdit, useTags } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { Button, ConfirmSheet, Sheet, TextField } from './ui'
import { CheckIcon, ChevronRightIcon, PeopleIcon, PinIcon, PlusIcon, ShelfIcon, TagIcon, TrashIcon, UpNextIcon } from './icons'
import { LocationField } from './LocationField'
import { OwnerPicker } from './OwnerPicker'
import { ShelfPicker } from './ShelfPicker'
import { useToast } from './Toast'

type Step = 'menu' | 'place' | 'shelf' | 'addTag' | 'removeTag' | 'owner' | 'markRead' | 'remove' | null

const books = (n: number) => (n === 1 ? '1 book' : `${n} books`)

/**
 * The bar shown while selecting books in the Library: how many are ticked, select
 * all, and the changes you can make to all of them at once.
 */
export function BulkBar({ editionIds, loaded, onSelectAll, onDone, leaving = false }: { editionIds: string[]; loaded: number; onSelectAll: () => void; onDone: () => void; /** Going: it sinks away. */ leaving?: boolean }) {
  const toast = useToast()
  const { others } = useMe()
  const bulk = useBulkEdit()
  const tags = useTags()
  const [step, setStep] = useState<Step>(null)
  const [place, setPlace] = useState('')
  const [tag, setTag] = useState('')
  const [owner, setOwner] = useState<OwnerChoice>('ours')
  const count = editionIds.length

  const run = (action: BulkAction, done: (r: BulkEditResponse) => string) =>
    bulk.mutate(
      { editionIds, action },
      {
        onSuccess: (r) => {
          toast.show(done(r))
          setStep(null)
          onDone()
        },
        onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
      },
    )
  const skipped = (r: BulkEditResponse, why: string) => (r.skipped ? ` ${books(r.skipped)} left as ${r.skipped === 1 ? 'it was' : 'they were'} (${why}).` : '')

  const options: { step: Step; label: string; icon: React.ReactNode; show?: boolean }[] = [
    { step: 'shelf', label: 'Put on a shelf', icon: <ShelfIcon /> },
    { step: 'place', label: 'Set where they’re kept', icon: <PinIcon /> },
    { step: 'addTag', label: 'Add a tag', icon: <TagIcon /> },
    { step: 'removeTag', label: 'Remove a tag', icon: <TagIcon />, show: !!tags.data?.tags.length },
    { step: 'owner', label: 'Change whose they are', icon: <PeopleIcon />, show: others.length > 0 },
    { step: 'markRead', label: 'Mark as read', icon: <CheckIcon /> },
    { step: null, label: 'Add to Up Next', icon: <UpNextIcon /> },
    { step: 'remove', label: 'Remove from the library', icon: <TrashIcon /> },
  ]

  return (
    <>
      <div className={`fixed inset-x-0 z-40 flex justify-center px-4 ${leaving ? 'anim-sink-out pointer-events-none' : 'anim-rise'}`} style={{ bottom: 'calc(var(--tabbar-space) + 0.5rem)' }}>
        <div className="glass-raised flex w-full max-w-md items-center gap-2 rounded-full py-1.5 pr-1.5 pl-4 shadow-float">
          <p className="min-w-0 flex-1 truncate text-[15px] font-semibold" aria-live="polite">
            {count ? `${books(count)} selected` : 'Tap books to select'}
          </p>
          {count < loaded && (
            <button type="button" onClick={onSelectAll} className="tap min-h-11 px-2 text-[14px] text-accent">
              All {loaded}
            </button>
          )}
          <Button size="sm" disabled={!count} onClick={() => setStep('menu')}>
            Change
          </Button>
        </div>
      </div>

      <Sheet open={step === 'menu'} onClose={() => setStep(null)} title={`Change ${books(count)}`}>
        <ul className="pb-3">
          {options
            .filter((o) => o.show !== false)
            .map((o) => (
              <li key={o.label}>
                <button
                  type="button"
                  disabled={bulk.isPending}
                  className={`tap flex min-h-13 w-full items-center gap-3 border-b border-line py-3 text-left text-[16px] disabled:opacity-60 [&>svg]:size-5 ${o.step === 'remove' ? 'text-danger' : ''}`}
                  onClick={() =>
                    o.step
                      ? setStep(o.step)
                      : run({ kind: 'upNext' }, (r) => `Added ${books(r.changed)} to Up Next.${skipped(r, 'already there or read')}`)
                  }
                >
                  {o.icon}
                  <span className="flex-1">{o.label}</span>
                  {o.step && <ChevronRightIcon className="size-4 text-ink-faint" />}
                </button>
              </li>
            ))}
        </ul>
      </Sheet>

      <ShelfPicker
        open={step === 'shelf'}
        title={`Put ${books(count)} on…`}
        onClose={() => setStep('menu')}
        onPick={(shelf) => run({ kind: 'shelf', shelfId: shelf.id }, () => `Put ${books(count)} on ${shelf.label}, in the order you picked them.`)}
      />

      <Sheet open={step === 'place'} onClose={() => setStep('menu')} title="Where they’re kept">
        <form
          className="space-y-4 pt-1 pb-4"
          onSubmit={(e) => {
            e.preventDefault()
            run({ kind: 'place', location: place.trim() || null }, (r) => (place.trim() ? `Moved ${books(r.changed)} to ${place.trim()}.` : `Cleared the place for ${books(r.changed)}.`))
          }}
        >
          <LocationField value={place} onChange={setPlace} autoFocus />
          <Button type="submit" size="lg" className="w-full" busy={bulk.isPending}>
            {place.trim() ? 'Save' : 'Clear the place'}
          </Button>
        </form>
      </Sheet>

      <Sheet open={step === 'addTag'} onClose={() => setStep('menu')} title="Add a tag">
        <form
          className="space-y-4 pt-1 pb-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!tag.trim()) return
            run({ kind: 'addTag', tag }, (r) => `Tagged ${books(r.changed)} “${tag.trim()}”.${skipped(r, 'already tagged, or full')}`)
          }}
        >
          <TextField label="Tag" value={tag} maxLength={40} autoFocus onChange={(e) => setTag(e.target.value)} placeholder="e.g. Classics" />
          {!!tags.data?.tags.length && (
            <div className="flex flex-wrap gap-2">
              {tags.data.tags.slice(0, 12).map((t) => (
                <button key={t.name} type="button" onClick={() => setTag(t.name)} className="tap rounded-full border border-line px-3 py-1.5 text-[14px]">
                  {t.name}
                </button>
              ))}
            </div>
          )}
          <Button type="submit" size="lg" className="w-full" icon={<PlusIcon />} disabled={!tag.trim()} busy={bulk.isPending}>
            Add tag
          </Button>
        </form>
      </Sheet>

      <Sheet open={step === 'removeTag'} onClose={() => setStep('menu')} title="Remove a tag">
        <ul className="pb-3">
          {(tags.data?.tags ?? []).map((t) => (
            <li key={t.name}>
              <button
                type="button"
                disabled={bulk.isPending}
                className="tap flex min-h-13 w-full items-center border-b border-line py-3 text-left text-[16px] disabled:opacity-60"
                onClick={() => run({ kind: 'removeTag', tag: t.name }, (r) => `Took “${t.name}” off ${books(r.changed)}.`)}
              >
                {t.name}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>

      <Sheet open={step === 'owner'} onClose={() => setStep('menu')} title="Whose are they?">
        <div className="space-y-4 pt-1 pb-4">
          <OwnerPicker value={owner} onChange={setOwner} label={null} />
          <p className="text-[13px] text-ink-muted">Only your own and shared copies change. Your housemate’s own copies stay theirs.</p>
          <Button size="lg" className="w-full" busy={bulk.isPending} onClick={() => run({ kind: 'owner', owner }, (r) => `Changed ${books(r.changed)}.${skipped(r, 'not yours to change')}`)}>
            Save
          </Button>
        </div>
      </Sheet>

      <Sheet open={step === 'markRead'} onClose={() => setStep('menu')} title={`Mark ${books(count)} as read?`}>
        <p className="pt-1 pb-6 text-[15px] leading-relaxed text-ink-soft">
          For books you read before Folio: they’re marked read with no dates (add dates on a book’s page if you remember them). Books you’re reading, paused or didn’t finish stay as they are.
        </p>
        <Button size="lg" className="mb-2 w-full" busy={bulk.isPending} onClick={() => run({ kind: 'markRead' }, (r) => `Marked ${books(r.changed)} as read.${skipped(r, 'already read or started')}`)}>
          Mark as read
        </Button>
      </Sheet>

      <ConfirmSheet
        open={step === 'remove'}
        title={`Remove ${books(count)}?`}
        message="Your own and shared copies of these books leave the library. Your reading history stays. Your housemate’s own copies aren’t touched."
        confirmLabel="Remove from library"
        busy={bulk.isPending}
        onCancel={() => setStep('menu')}
        onConfirm={() => run({ kind: 'remove' }, (r) => `Removed ${books(r.changed)}.${skipped(r, 'not yours to remove')}`)}
      />
    </>
  )
}
