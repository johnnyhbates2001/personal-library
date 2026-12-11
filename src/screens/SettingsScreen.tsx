import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useCountries, useLoans, useShelves, useStats, useTags } from '../api/queries'
import { useAuth, useMe } from '../auth/AuthProvider'
import { ConfirmSheet, Spinner } from '../components/ui'
import { ChevronRightIcon, ShareIcon } from '../components/icons'
import { useToast } from '../components/Toast'
import { OFFLINE_MESSAGE } from '../api/client'
import { useTheme, type ThemePreference } from '../lib/theme'
import { isSoundEnabled, setSoundEnabled } from '../lib/feedback'
import { initials } from '../lib/format'

export function SettingsScreen() {
  const { me, household, others, appVersion } = useMe()
  const { logout } = useAuth()
  const toast = useToast()
  const [theme, setTheme] = useTheme()
  const [sound, setSound] = useState(isSoundEnabled)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [exporting, setExporting] = useState(false)
  const loans = useLoans()
  const lent = loans.data?.active.length ?? 0
  const tags = useTags()
  const tagCount = tags.data?.tags.length ?? null
  const shelves = useShelves()
  const bookcases = shelves.data ? shelves.data.rooms.reduce((n, r) => n + r.bookcases.length, 0) : null
  const world = useCountries('me', 'authors')
  const countries = world.data?.countries.length ?? null

  async function exportData() {
    setExporting(true)
    try {
      const response = await fetch('/api/export', { credentials: 'same-origin' })
      if (!response.ok) throw new Error(String(response.status))
      const blob = await response.blob()
      const name = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'folio-export.json'
      const file = new File([blob], name, { type: 'application/json' })
      // On iPhone the share sheet offers "Save to Files", AirDrop, Mail...
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Folio library export' }).catch((e: unknown) => {
          if (e instanceof DOMException && e.name === 'AbortError') return
          throw e
        })
      } else {
        const url = URL.createObjectURL(blob)
        const a = Object.assign(document.createElement('a'), { href: url, download: name })
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
      }
    } catch {
      toast.show(navigator.onLine ? 'The export didn’t work. Please try again.' : OFFLINE_MESSAGE, { tone: 'error' })
    } finally {
      setExporting(false)
    }
  }

  return (
    <main className="pb-tabbar">
      <header className="flex items-center gap-4 px-5" style={{ paddingTop: 'max(calc(var(--safe-top) + 0.75rem), 1.5rem)' }}>
        <span className="font-display flex size-16 shrink-0 items-center justify-center rounded-full bg-accent text-[30px] text-accent-ink">{initials(me.displayName)}</span>
        <div className="min-w-0">
          <h1 className="font-display truncate text-[34px] leading-none font-[350]">{me.displayName}</h1>
          <p className="mt-1 truncate text-[14px] text-ink-muted">
            @{me.username} · {household.name}
            {others.length ? `, shared with ${others.map((m) => m.displayName).join(' and ')}` : ''}
          </p>
        </div>
      </header>

      <YearCard />

      <Group title="Reading tools">
        <LinkRow to="/dna" label="Literary DNA" detail={others.length ? `Your tastes, and ${others.map((m) => m.displayName).join(' and ')}’s` : 'Your tastes'} />
        <LinkRow to="/world" label="Around the world" detail={countries === null ? null : plural(countries, 'country', 'countries')} />
        <LinkRow
          to="/shelves"
          label="Bookshelves"
          detail={bookcases === null ? null : bookcases ? plural(bookcases, 'bookcase') : shelves.data!.places.length ? 'Turn your places into shelves' : 'Build your rooms and shelves'}
        />
        <LinkRow to="/tags" label="Collections" detail={tagCount === null ? null : plural(tagCount, 'tag')} />
        <LinkRow
          to="/lent"
          label="Lent out"
          detail={lent ? null : 'Nothing right now'}
          badge={lent ? <span className="flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-accent px-[7px] text-[12px] font-semibold text-accent-ink">{lent}</span> : null}
        />
        <LinkRow to="/import" label="Import" detail="Goodreads or StoryGraph" />
        <LinkRow to="/tidy" label="Tidy up" detail="Missing covers, page counts and more" />
      </Group>

      <Group title="Settings">
        <div className="px-4 py-3.5">
          <p id="appearance" className="mb-2.5 text-[15px]">
            Appearance
          </p>
          <div role="radiogroup" aria-labelledby="appearance" className="grid grid-cols-3 gap-1 rounded-[14px] bg-paper p-1">
            {(
              [
                ['system', 'Automatic'],
                ['light', 'Light'],
                ['dark', 'Dark'],
              ] as [ThemePreference, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={theme === value}
                onClick={() => setTheme(value)}
                className={`h-10 rounded-[10px] text-[14px] transition-colors duration-200 ${theme === value ? 'bg-thumb font-semibold text-ink' : 'text-ink-muted'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={sound}
          onClick={() => {
            setSound(!sound)
            setSoundEnabled(!sound)
          }}
          className="flex min-h-[54px] w-full items-center gap-3.5 px-4 py-3 text-left"
        >
          <span className="flex-1">
            <span className="block text-[15px]">Sound when a book is found</span>
            <span className="block text-[12px] text-ink-muted">A soft chime. Visual confirmation always shows.</span>
          </span>
          <span aria-hidden="true" className={`relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors duration-300 ${sound ? 'bg-accent' : 'bg-line-strong'}`}>
            <span
              className={`absolute top-[3px] left-[3px] size-6 rounded-full bg-paper transition-transform duration-300 ease-[var(--ease-spring)] ${sound ? 'translate-x-5' : ''}`}
            />
          </span>
        </button>
        <button type="button" onClick={() => void exportData()} disabled={exporting} className="tap flex min-h-[54px] w-full items-center gap-3.5 px-4 py-3 text-left disabled:opacity-60">
          <span className="flex-1">
            <span className="block text-[15px]">Export library</span>
            <span className="block text-[12px] text-ink-muted">Your books, reading, lists and your shared copies, as a JSON file</span>
          </span>
          {exporting ? <Spinner className="size-[18px] text-ink-muted" /> : <ShareIcon className="size-[18px] shrink-0 text-ink-muted" strokeWidth={2} />}
        </button>
        <LinkRow to="/restore" label="Restore from an export" detail="Merges it in; nothing here is overwritten" />
      </Group>

      <button type="button" onClick={() => setConfirmSignOut(true)} className="tap mx-5 mt-[22px] h-[54px] w-[calc(100%-2.5rem)] rounded-[18px] bg-surface text-[15px] font-medium text-danger">
        Sign out
      </button>
      <p className="mx-5 mt-[18px] text-center text-[12px] leading-relaxed text-ink-faint">
        Folio {appVersion} · Book details: Open Library, with Google Books
      </p>

      <ConfirmSheet
        open={confirmSignOut}
        title="Sign out?"
        message="Books saved on this phone for offline use will be removed. Everything is still safe in your account."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={() => void logout()}
      />
    </main>
  )
}

/** This year's reading against the goal, as a ring: opens Year in Books. */
function YearCard() {
  const stats = useStats(null)
  const data = stats.data
  const goal = data?.goal ?? null
  const read = data?.booksRead ?? 0
  const share = goal ? Math.min(1, read / goal) : 0
  const R = 24
  const C = 2 * Math.PI * R
  const [today] = useState(() => Date.now())
  let line = 'Year in Books'
  if (goal && data) {
    const now = new Date(today)
    const start = new Date(now.getFullYear(), 0, 1).getTime()
    const end = new Date(now.getFullYear() + 1, 0, 1).getTime()
    const due = Math.floor((goal * (now.getTime() - start)) / (end - start))
    const ahead = read - due
    line += read >= goal ? ' · goal reached' : ahead > 0 ? ` · ${ahead} ahead of schedule` : ahead < 0 ? ` · ${-ahead} behind schedule` : ' · on schedule'
  } else {
    line += ' · stats and goals'
  }
  return (
    <Link to="/stats" className="tap mx-5 mt-[22px] flex items-center gap-4 rounded-[22px] bg-surface p-[18px]">
      <svg width="58" height="58" viewBox="0 0 58 58" role="img" aria-label={goal ? `${read} of ${goal} books, ${Math.round(share * 100)}%` : `${read} books this year`} className="shrink-0">
        <circle cx="29" cy="29" r={R} fill="none" stroke="var(--line)" strokeWidth="6" />
        <circle
          cx="29"
          cy="29"
          r={R}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - (goal ? share : read ? 1 : 0))}
          transform="rotate(-90 29 29)"
          className="transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <span className="min-w-0 flex-1">
        <span className="font-display block text-[22px]">{goal ? `${read} of ${goal} books` : plural(read, 'book') + ' this year'}</span>
        <span className="block text-[13px] text-ink-muted">{line}</span>
      </span>
      <ChevronRightIcon className="size-[18px] shrink-0 text-ink-muted" strokeWidth={2} />
    </Link>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-[26px]">
      <h2 className="eyebrow mx-9 mb-2">{title}</h2>
      <div className="mx-5 divide-y divide-line overflow-hidden rounded-[20px] bg-surface">{children}</div>
    </section>
  )
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function LinkRow({ to, label, detail, badge }: { to: string; label: string; detail: string | null; badge?: ReactNode }) {
  return (
    <Link to={to} className="tap flex min-h-[54px] items-center gap-3.5 px-4">
      <span className="flex-1 text-[15px]">{label}</span>
      {detail && <span className="truncate text-right text-[13px] text-ink-muted">{detail}</span>}
      {badge}
    </Link>
  )
}
