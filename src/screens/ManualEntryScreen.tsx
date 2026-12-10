import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { LookupResponse } from '../../shared/api'
import { parseIsbn } from '../../shared/isbn'
import { createManualBook } from '../api/queries'
import { errorMessage } from '../api/client'
import { BookResult } from '../components/BookResult'
import { Button, NavBar, Sheet, TextField } from '../components/ui'
import { useResultHandler } from '../lib/useResultHandler'

/** For books no database knows: only the title is required. */
export default function ManualEntryScreen() {
  const [params] = useSearchParams()
  const forWishlist = params.get('for') === 'wishlist'
  const handleResult = useResultHandler()
  const [form, setForm] = useState({ title: '', authors: '', isbn: params.get('isbn') ?? '', publisher: '', publishedDate: '', pageCount: '', description: '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<LookupResponse | null>(null)
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!form.title.trim()) return setError('Give the book a title.')
    if (form.isbn.trim() && !parseIsbn(form.isbn).ok) return setError('That ISBN doesn’t look right. Check it, or leave it blank.')
    if (form.pageCount.trim() && !/^\d+$/.test(form.pageCount.trim())) return setError('Pages should be a number.')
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
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="pb-16">
      <NavBar title="Enter details" />
      <form onSubmit={submit} className="space-y-4 px-5 pt-3" noValidate>
        <TextField label="Title" required value={form.title} onChange={set('title')} autoCapitalize="words" />
        <TextField label="Author" hint="Separate several authors with commas." value={form.authors} onChange={set('authors')} autoCapitalize="words" />
        <TextField label="ISBN (optional)" inputMode="numeric" value={form.isbn} onChange={set('isbn')} />
        <TextField label="Publisher" value={form.publisher} onChange={set('publisher')} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Published" placeholder="e.g. 2004" value={form.publishedDate} onChange={set('publishedDate')} />
          <TextField label="Pages" inputMode="numeric" value={form.pageCount} onChange={set('pageCount')} />
        </div>
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-semibold tracking-wide text-ink-muted uppercase">Description</span>
          <textarea
            rows={4}
            value={form.description}
            onChange={set('description')}
            className="w-full rounded-xl bg-surface px-4 py-3 text-[16px] ring-1 ring-line outline-none focus:ring-2 focus:ring-accent"
          />
        </label>
        {error && (
          <p className="text-[15px] text-danger" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" busy={busy}>
          Continue
        </Button>
      </form>
      <Sheet open={!!result} onClose={() => setResult(null)} title="Add this book">
        {result && <BookResult result={result} prefer={forWishlist ? 'wishlist' : 'library'} onDone={handleResult} />}
      </Sheet>
    </main>
  )
}
