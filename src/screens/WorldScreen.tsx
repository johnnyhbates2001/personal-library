import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { CountriesResponse, CountryBasis, CountryBooks, CountryToRead, CountryToReadBook } from '../../shared/api'
import { useCountries } from '../api/queries'
import { errorMessage } from '../api/client'
import { useMe } from '../auth/AuthProvider'
import { BookCover } from '../components/BookCover'
import { Collapse, EmptyState, ErrorNotice, NavBar, PageSpinner, Segmented, usePresence } from '../components/ui'
import { ChevronDownIcon, GlobeIcon } from '../components/icons'
import { MapLegend, WorldMap } from '../components/WorldMap'
import { fillFor } from '../lib/mapScale'
import { countTo, DUR, reducedMotion } from '../lib/motion'

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/**
 * Around the world: where the authors of your books come from, or where the stories
 * are set. No targets, just the map: what you've read, what your housemate has read,
 * or the whole shelf. On your own map, each country also offers books you could read
 * from there next.
 */
export function WorldScreen() {
  const { others } = useMe()
  const [scope, setScope] = useState('me')
  const [basis, setBasis] = useState<CountryBasis>('authors')
  const countries = useCountries(scope, basis)
  // While another map loads, the old one stays (dimmed); the new one fades up in its place when it lands.
  const [shown, setShown] = useState({ scope, basis })
  if (countries.data && !countries.isPlaceholderData && (shown.scope !== scope || shown.basis !== basis)) setShown({ scope, basis })

  const scopes = [
    { value: 'me', label: others.length ? 'I’ve read' : 'Read' },
    ...others.map((m) => ({ value: `member:${m.id}`, label: `${m.displayName}’s read` })),
    { value: 'shelf', label: others.length ? 'Our shelf' : 'My shelf' },
  ]

  return (
    <main className="pb-16">
      <NavBar title="Around the world" />
      <div className="space-y-2 px-5 pt-2">
        <Segmented label="Whose books" value={scope} onChange={setScope} options={scopes} />
        <Segmented<CountryBasis>
          label="What the map shows"
          value={basis}
          onChange={setBasis}
          options={[
            { value: 'authors', label: 'Authors from' },
            { value: 'settings', label: 'Stories set in' },
          ]}
        />
      </div>
      {countries.isPending ? (
        <PageSpinner variant="cards" rows={2} />
      ) : countries.isError && !countries.data ? (
        <ErrorNotice message={errorMessage(countries.error)} onRetry={() => void countries.refetch()} />
      ) : (
        <WorldView key={`${shown.scope}-${shown.basis}`} data={countries.data!} scope={shown.scope} loading={countries.isPlaceholderData} />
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
  const settings = data.basis === 'settings'
  const toRead = new Map(data.toRead.map((c) => [c.code, c]))
  const mappedCodes = new Set(data.countries.map((c) => c.code))
  const somewhereNew = data.toRead.filter((c) => !mappedCodes.has(c.code))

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
        message={`${scope === 'shelf' ? 'Add books' : 'Mark books as read'} and the map fills in with ${settings ? 'where their stories are set' : 'where their authors are from'}.`}
      />
    )
  }

  const mapped = data.countries.map((c) => ({ code: c.code, name: c.name, count: c.books.length }))
  const max = Math.max(1, ...mapped.map((c) => c.count))

  return (
    <div className={`anim-content transition-opacity duration-[var(--dur-short)] ${loading ? 'opacity-60' : ''}`}>
      <section className="px-5 pt-5">
        <p className="font-display text-[44px] leading-none tabular-nums">
          <CountUp value={data.countries.length} />
        </p>
        <p className="mt-1.5 text-[15px] text-ink-muted">
          {data.countries.length === 1 ? 'country' : 'countries'} {settings ? 'where' : 'in'} the {plural(data.total, 'book')} {who}
          {settings ? ' are set' : ''}
        </p>
      </section>

      <section className="mt-5">
        <div className="bg-paper px-2">
          <WorldMap
            data={mapped}
            selected={selected}
            onSelect={setSelected}
            zoom={zoom}
            label={
              settings
                ? `Map of ${plural(data.countries.length, 'country', 'countries')} where the books ${who} are set`
                : `Map of ${plural(data.countries.length, 'country', 'countries')} the authors of the books ${who} come from`
            }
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
          <h2 className="font-display text-[22px]">By country</h2>
          <ol ref={listRef} className="stagger mt-2">
            {data.countries.map((c, i) => (
              <CountryRow
                key={c.code}
                i={i}
                country={c}
                toRead={toRead.get(c.code) ?? null}
                max={max}
                open={selected === c.code}
                onToggle={() => setSelected(selected === c.code ? null : c.code)}
              />
            ))}
          </ol>
        </section>
      )}

      {somewhereNew.length > 0 && (
        <section className="mt-8 px-5">
          <h2 className="font-display text-[22px]">Somewhere new</h2>
          <p className="mt-1 text-[14px] text-ink-muted">
            {settings ? 'Stories set in countries you haven’t read about yet' : 'Authors from countries you haven’t read yet'}, from your shelf{settings ? ' and wishlist' : ', wishlist and Discover'}.
          </p>
          <ol className="stagger mt-2">
            {somewhereNew.map((c, i) => (
              <NewCountryRow key={c.code} i={i} country={c} open={selected === c.code} onToggle={() => setSelected(selected === c.code ? null : c.code)} />
            ))}
          </ol>
        </section>
      )}

      <p className="mt-8 px-8 text-center text-[13px] text-ink-faint">
        {settings ? (
          <>
            {data.unknown > 0 && `${plural(data.unknown, 'book')} with no setting on Wikidata. `}
            Settings come from Wikidata’s “narrative location”, which only some books have, mostly well-known ones. Imaginary places aren’t on the map.
          </>
        ) : (
          <>
            {data.unknown > 0 && `${plural(data.unknown, 'book')} by authors we couldn’t place yet. `}
            Countries come from Wikidata: an author’s citizenship, or where they were born. New authors are looked up within a few minutes.
          </>
        )}
      </p>
    </div>
  )
}

function CountryRow({ country, toRead, max, open, onToggle, i }: { country: CountryBooks; toRead: CountryToRead | null; max: number; open: boolean; onToggle: () => void; i: number }) {
  const n = country.books.length
  // Covers are only put in while the row is open (or closing), so a long list doesn't fetch them all.
  const { shown } = usePresence(open, DUR.base)
  const panel = `country-${country.code}`
  return (
    <li data-code={country.code} className="border-b border-line last:border-0" style={{ ['--i' as string]: i }}>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={panel} className="tap flex min-h-13 w-full items-center gap-3 py-2.5 text-left">
        <span className="size-3 shrink-0 rounded-[3px]" style={{ background: fillFor(n) }} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-medium">{country.name}</span>
          <span className="mt-1 block h-1 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
            <span className="anim-grow-x block h-full rounded-full bg-accent" style={{ width: `${(n / max) * 100}%`, animationDelay: `${120 + Math.min(i, 10) * 35}ms` }} />
          </span>
        </span>
        <span className="min-w-14 shrink-0 text-right text-[15px] whitespace-nowrap text-ink-muted tabular-nums">{plural(n, 'book')}</span>
        <ChevronDownIcon className={`size-4.5 shrink-0 text-ink-faint transition-transform duration-[var(--dur-base)] ease-[var(--ease-nav)] ${open ? 'rotate-180' : ''}`} />
      </button>
      <Collapse open={open} id={panel}>
        {shown && (
          <div className="pb-4">
            <CoverStrip
              books={country.books.map((b) => ({ key: b.editionId, to: `/book/${b.editionId}`, title: b.title, authors: b.authors, coverUrl: b.coverUrl, note: b.place && b.place !== country.name ? b.place : null }))}
            />
            {toRead && toRead.books.length > 0 && (
              <>
                <h3 className="eyebrow mt-3">To read from here</h3>
                <CoverStrip books={toRead.books.map(toReadTile)} />
              </>
            )}
          </div>
        )}
      </Collapse>
    </li>
  )
}

function NewCountryRow({ country, open, onToggle, i }: { country: CountryToRead; open: boolean; onToggle: () => void; i: number }) {
  const { shown } = usePresence(open, DUR.base)
  const panel = `new-country-${country.code}`
  return (
    <li data-code={country.code} className="border-b border-line last:border-0" style={{ ['--i' as string]: i }}>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={panel} className="tap flex min-h-13 w-full items-center gap-3 py-2.5 text-left">
        <span className="size-3 shrink-0 rounded-[3px] border border-dashed border-ink-faint" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-[16px] font-medium">{country.name}</span>
        <span className="shrink-0 text-right text-[14px] text-ink-muted">{plural(country.books.length, 'book')} to try</span>
        <ChevronDownIcon className={`size-4.5 shrink-0 text-ink-faint transition-transform duration-[var(--dur-base)] ease-[var(--ease-nav)] ${open ? 'rotate-180' : ''}`} />
      </button>
      <Collapse open={open} id={panel}>
        {shown && (
          <div className="pb-4">
            <CoverStrip books={country.books.map(toReadTile)} />
          </div>
        )}
      </Collapse>
    </li>
  )
}

const SOURCE_LABEL: Record<CountryToReadBook['source'], string> = { shelf: 'On the shelf', wishlist: 'Wishlist', discover: 'Discover pick' }

const toReadTile = (b: CountryToReadBook) => ({
  key: b.editionId ?? `w${b.workId}`,
  to: b.editionId ? `/book/${b.editionId}` : `/add/work/${b.workId}`,
  title: b.title,
  authors: b.authors,
  coverUrl: b.coverUrl,
  note: SOURCE_LABEL[b.source],
})

function CoverStrip({ books }: { books: { key: string; to: string; title: string; authors: string | null; coverUrl: string | null; note: string | null }[] }) {
  return (
    <ul className="stagger scroll-x -mx-5 mt-2 flex gap-3 px-5">
      {books.map((b, i) => (
        <li key={b.key} className="w-[76px] shrink-0" style={{ ['--i' as string]: i }}>
          <Link to={b.to} className="tap block">
            <BookCover title={b.title} authors={b.authors} coverUrl={b.coverUrl} />
            <p className="mt-1.5 line-clamp-2 text-[12px] leading-tight">{b.title}</p>
            {b.note && <p className="mt-0.5 line-clamp-2 text-[11px] leading-tight text-ink-faint">{b.note}</p>}
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** A number that counts up from 0 when it first shows. */
function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (!reducedMotion()) el.textContent = '0'
    return countTo(el, 0, value)
  }, [value])
  return <span ref={ref}>{value.toLocaleString()}</span>
}

export default WorldScreen
