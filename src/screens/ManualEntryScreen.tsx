import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { LookupResponse } from '../../shared/api'
import { parseIsbn } from '../../shared/isbn'
import { createManualBook } from '../api/queries'
import { errorMessage } from '../api/client'
import { BookResult } from '../components/BookResult'
import { BookCover } from '../components/BookCover'
import { Button, NavBar, Sheet } from '../components/ui'
import { useResultHandler } from '../lib/useResultHandler'
import { markBack, shakeElement } from '../lib/motion'

/** For books no database knows: only the title is required. */
export default function ManualEntryScreen() {
  const [params] = useSearchParams()
  const forWishlist = params.get('for') === 'wishlist'
  const handleResult = useResultHandler()
  const [form, setForm] = useState({ title: '', authors: '', isbn: params.get('isbn') ?? '', publisher: '', publishedDate: '', pageCount: '', description: '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const titleRef = useRef<HTMLInputElement>(null)
  const isbnRef = useRef<HTMLInputElement>(null)
  const pagesRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const navigate = useNavigate()
  const [result, setResult] = useState<LookupResponse | null>(null)
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!form.title.trim()) {
      shakeElement(titleRef.current)
      return setError(TITLE_MISSING)
    }
    if (form.isbn.trim() && !parseIsbn(form.isbn).ok) {
      shakeElement(isbnRef.current)
      return setError('That ISBN doesn’t look right. Check it, or leave it blank.')
    }
    if (form.pageCount.trim() && !/^\d+$/.test(form.pageCount.trim())) {
      shakeElement(pagesRef.current)
      return setError('Pages should be a number.')
    }
    setError(null)
    setBusy(true)
    try {
      const opt = (v: string) => v.trim() || null
      setResult(
        await createManualBook({
          title: form.title.trim(),
          authors: opt(form.authors),
          isbn: opt(form.isbn),
          publisher: opt(form.publisher),
          publishedDate: opt(form.publishedDate),
          pageCount: form.pageCount.trim() ? Number(form.pageCount) : null,
          description: opt(form.description),
        }),
      )
    } catch (err) {
      setError(errorMessage(err))
      shakeElement(formRef.current)
    } finally {
      setBusy(false)
    }
  }

  const fromScan = !!params.get('isbn')
  const titleMissing = error === TITLE_MISSING

  return (
    <main className="pb-36">
      <NavBar
        title="Enter details by hand"
        back="Cancel"
        onBack={() => {
          markBack()
          if (window.history.state?.idx > 0) navigate(-1)
          else navigate('/add')
        }}
      />
      {/* The cover Folio will make, drawn live from what's typed. */}
      <div className="flex items-center gap-4 px-5 pt-2">
        <div className="w-[74px] shrink-0" aria-hidden="true">
          <BookCover title={form.title.trim() || 'Your title'} authors={form.authors.trim() || null} coverUrl={null} />
        </div>
        <p className="min-w-0 text-[13px] leading-[1.45] text-ink-muted">No cover? Folio makes one from the title. You can add a real one later.</p>
      </div>

      <form ref={formRef} id="manual" onSubmit={submit} className="px-5 pt-1.5" noValidate>
        <Field
          label={
            <>
              Title <b className="font-medium text-accent">· required</b>
            </>
          }
        >
          <input
            ref={titleRef}
            value={form.title}
            onChange={(e) => {
              set('title')(e)
              if (titleMissing) setError(null)
            }}
            autoCapitalize="words"
            aria-invalid={titleMissing}
            aria-describedby={titleMissing ? 'title-error' : undefined}
            className={INPUT}
          />
        </Field>
        {titleMissing && (
          <p id="title-error" role="alert" className="anim-fade mx-1 mt-1.5 text-[13px] text-danger">
            {TITLE_MISSING}
          </p>
        )}
        <Field label="Author">
          <input value={form.authors} onChange={set('authors')} autoCapitalize="words" placeholder="Separate several authors with commas" className={INPUT} />
        </Field>
        <Field
          label={
            <>
              ISBN {fromScan ? <span className="text-good">· filled in from your scan</span> : <span className="text-ink-faint">· optional</span>}
            </>
          }
        >
          <input ref={isbnRef} value={form.isbn} onChange={set('isbn')} inputMode="numeric" className={`${INPUT} tabular-nums`} />
        </Field>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Publisher">
            <input value={form.publisher} onChange={set('publisher')} className={INPUT} />
          </Field>
          <Field label="Published">
            <input value={form.publishedDate} onChange={set('publishedDate')} placeholder="e.g. 2004" inputMode="numeric" className={INPUT} />
          </Field>
        </div>
        <Field label="Pages">
          <input ref={pagesRef} value={form.pageCount} onChange={set('pageCount')} inputMode="numeric" placeholder="Number of pages" className={INPUT} />
        </Field>
        <Field label="Description">
          <textarea value={form.description} onChange={set('description')} placeholder="Optional" rows={4} className={`${INPUT} h-24 resize-none py-3`} />
        </Field>
        {error && !titleMissing && (
          <p className="anim-fade mt-4 text-[14px] text-danger" role="alert">
            {error}
          </p>
        )}
      </form>

      {/* Rises in a moment after the page arrives, so it doesn't ride along with the slide. */}
      <div
        className="anim-rise fixed inset-x-0 bottom-0 z-20 mx-auto max-w-lg bg-[linear-gradient(transparent,var(--paper)_35%)] px-5 pt-3.5"
        style={{ paddingBottom: 'max(var(--safe-bottom), 1.25rem)', animationDelay: '160ms' }}
      >
        <Button type="submit" form="manual" size="lg" className="w-full" busy={busy}>
          Continue
        </Button>
      </div>
      <Sheet open={!!result} onClose={() => setResult(null)} label="Add this book">
        {result && <BookResult result={result} prefer={forWishlist ? 'wishlist' : 'library'} onDone={handleResult} />}
      </Sheet>
    </main>
  )
}

const TITLE_MISSING = 'Give the book a title.'
const INPUT =
  'block w-full rounded-[14px] border border-line bg-surface px-3.5 text-[16px] text-ink transition-colors outline-none placeholder:text-ink-faint focus:border-accent min-h-[50px]'

function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="mt-3.5 block">
      <span className="mx-1 mb-1.5 block text-[13px] text-ink-muted">{label}</span>
      {children}
    </label>
  )
}
