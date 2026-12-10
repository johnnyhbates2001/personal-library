import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { CountriesResponse, CountryBooks } from '../../shared/api'
import { useCountries } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { EmptyState, ErrorNotice, NavBar, PageSpinner, Segmented } from '../components/ui'
import { ChevronDownIcon, GlobeIcon } from '../components/icons'
import { MapLegend, WorldMap } from '../components/WorldMap'
import { fillFor } from '../lib/mapScale'

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/**
 * Around the world: where the authors of your books come from. No targets, just
 * the map: what you've read, what your housemate has read, or the whole shelf.
 */
export function WorldScreen() {
  const { others } = useMe()
  const [scope, setScope] = useState('me')
  const countries = useCountries(scope)

  const scopes = [
    { value: 'me', label: others.length ? 'I’ve read' : 'Read' },
    ...others.map((m) => ({ value: `member:${m.id}`, label: `${m.displayName}’s read` })),
    { value: 'shelf', label: others.length ? 'Our shelf' : 'My shelf' },
  ]

  return (
    <main className="pb-16">
      <NavBar />
      <header className="px-5 pb-1">
        <h1 className="page-title">Around the world</h1>
      </header>
      <div className="px-5 pt-2">
        <Segmented label="Whose books" value={scope} onChange={setScope} options={scopes} />
      </div>
      {countries.isPending ? (
        <PageSpinner />
      ) : countries.isError && !countries.data ? (
        <ErrorNotice message={errorMessage(countries.error)} onRetry={() => void countries.refetch()} />
      ) : (
        <WorldView key={scope} data={countries.data!} scope={scope} loading={countries.isPlaceholderData} />
      )}
    </main>
  )
}

function WorldView({ data, scope, loading }: { data: CountriesResponse; scope: string; loading: boolean }) {
  const { others } = useMe()
  const [selected, setSelected] = useState<string | null>(null)
  const [zoom, setZoom] = useState<'world' | 'europe'>('world')
  const listRef = useRef<HTMLOListElement>(null)
  const who = scope === 'me' ? 'you’ve read' : scope === 'shelf' ? 'on your shelf' : `${others.find((m) => `member:${m.id}` === scope)?.displayName ?? 'they'} has read`

  // Tapping a country on the map opens it in the list below.
  useEffect(() => {
    if (!selected) return
    listRef.current?.querySelector(`[data-code="${selected}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [selected])

  if (data.total === 0) {
    return (
      <EmptyState
        icon={<GlobeIcon />}
        title={scope === 'shelf' ? 'No books yet' : 'Nothing read yet'}
        message={scope === 'shelf' ? 'Add books and the map fills in with where their authors are from.' : 'Mark books as read and the map fills in with where their authors are from.'}
      />
    )
  }

  const mapped = data.countries.map((c) => ({ code: c.code, name: c.name, count: c.books.length }))
  const max = Math.max(1, ...mapped.map((c) => c.count))

  return (
    <div className={`transition-opacity ${loading ? 'opacity-60' : ''}`}>
      <section className="px-5 pt-5">
        <p className="font-display text-[44px] leading-none font-medium tabular-nums">{data.countries.length}</p>
        <p className="mt-1.5 text-[15px] text-ink-muted">
          {data.countries.length === 1 ? 'country' : 'countries'} in the {plural(data.total, 'book')} {who}
        </p>
      </section>

      <section className="mt-5">
        <div className="bg-paper px-2">
          <WorldMap
            data={mapped}
            selected={selected}
            onSelect={setSelected}
            zoom={zoom}
            label={`Map of ${plural(data.countries.length, 'country', 'countries')} the authors of the books ${who} come from`}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-5">
          <MapLegend />
          <button type="button" onClick={() => setZoom(zoom === 'world' ? 'europe' : 'world')} className="tap min-h-9 rounded-full px-2 text-[14px] font-semibold text-accent">
            {zoom === 'world' ? 'Zoom to Europe' : 'Whole world'}
          </button>
        </div>
      </section>

      {data.countries.length > 0 && (
        <section className="mt-8 px-5">
          <h2 className="font-display text-[22px] font-medium">By country</h2>
          <ol ref={listRef} className="mt-2">
            {data.countries.map((c) => (
              <CountryRow key={c.code} country={c} max={max} open={selected === c.code} onToggle={() => setSelected(selected === c.code ? null : c.code)} />
            ))}
          </ol>
        </section>
      )}

      <p className="mt-8 px-8 text-center text-[13px] text-ink-faint">
        {data.unknown > 0 && `${plural(data.unknown, 'book')} by authors we couldn’t place yet. `}
        Countries come from Wikidata: an author’s citizenship, or where they were born. New authors are looked up within a few minutes.
      </p>
    </div>
  )
}

function CountryRow({ country, max, open, onToggle }: { country: CountryBooks; max: number; open: boolean; onToggle: () => void }) {
  const n = country.books.length
  return (
    <li data-code={country.code} className="border-b border-line last:border-0">
      <button type="button" onClick={onToggle} aria-expanded={open} className="tap flex min-h-13 w-full items-center gap-3 py-2.5 text-left">
        <span className="size-3 shrink-0 rounded-[3px]" style={{ background: fillFor(n) }} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-medium">{country.name}</span>
          <span className="mt-1 block h-1 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${(n / max) * 100}%` }} />
          </span>
        </span>
        <span className="w-14 shrink-0 text-right text-[15px] text-ink-muted tabular-nums">{plural(n, 'book')}</span>
        <ChevronDownIcon className={`size-4.5 shrink-0 text-ink-faint transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul className="scroll-x -mx-5 flex gap-3 px-5 pb-4">
          {country.books.map((b) => (
            <li key={b.editionId} className="w-[76px] shrink-0">
              <Link to={`/book/${b.editionId}`} className="tap block">
                <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
                <p className="mt-1.5 line-clamp-2 text-[12px] leading-tight">{b.title}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

export default WorldScreen
