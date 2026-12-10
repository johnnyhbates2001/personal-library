import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLoans } from '../api/queries'
import { useAuth, useMe } from '../auth/AuthProvider'
import { Button, ConfirmSheet, PageHeader, Segmented } from '../components/ui'
import { ChartIcon, ChevronRightIcon, GlobeIcon, HandoffIcon, ShareIcon, TagIcon, UploadIcon } from '../components/icons'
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
      <PageHeader title="You" />

      <div className="space-y-7 px-5">
        <section className="flex items-center gap-4 rounded-2xl bg-surface p-4 shadow-card">
          <span className="flex size-14 items-center justify-center rounded-full bg-accent text-[22px] font-bold text-accent-ink">{initials(me.displayName)}</span>
          <div className="min-w-0">
            <p className="font-display truncate text-[22px] leading-tight font-medium">{me.displayName}</p>
            <p className="truncate text-[15px] text-ink-muted">@{me.username}</p>
          </div>
        </section>

        <Group title="Reading">
          <LinkRow to="/stats" icon={<ChartIcon />} label="Year in Books" detail="Stats and goals" />
          <LinkRow to="/world" icon={<GlobeIcon />} label="Around the world" detail="Where your authors are from" />
          <LinkRow to="/tags" icon={<TagIcon />} label="Collections" detail="Your tags as themed shelves" />
          <LinkRow to="/?owner=lent" icon={<HandoffIcon />} label="Lent out" detail={lent ? plural(lent, 'book') : 'Nothing right now'} />
          <LinkRow to="/import" icon={<UploadIcon />} label="Import" detail="Goodreads or StoryGraph" />
        </Group>

        <Group title="Household">
          <Row label={household.name} detail={others.length ? `Shared with ${others.map((m) => m.displayName).join(', ')}` : 'Just you for now'} />
        </Group>

        <Group title="Appearance">
          <div className="p-3">
            <Segmented<ThemePreference>
              label="Appearance"
              value={theme}
              onChange={setTheme}
              options={[
                { value: 'system', label: 'Automatic' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
            />
          </div>
        </Group>

        <Group title="Scanning">
          <label className="flex min-h-13 items-center justify-between gap-4 px-4 py-3">
            <span>
              <span className="block text-[16px]">Sound when a book is found</span>
              <span className="block text-[13px] text-ink-faint">A soft chime. Visual confirmation always shows.</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={sound}
              onChange={(e) => {
                setSound(e.target.checked)
                setSoundEnabled(e.target.checked)
              }}
              className="peer relative h-[31px] w-[51px] shrink-0 cursor-pointer appearance-none rounded-full bg-sunken ring-1 ring-line transition-colors checked:bg-accent before:absolute before:top-[2px] before:left-[2px] before:size-[27px] before:rounded-full before:bg-white before:shadow before:transition-transform checked:before:translate-x-[20px]"
            />
          </label>
        </Group>

        <Group title="Your data">
          <div className="space-y-3 p-4">
            <p className="text-[14px] text-ink-muted">
              Download your books, reading history, ratings, Up Next, wishlist and loans as a JSON file. It includes your own and shared books, but not your housemate’s.
            </p>
            <Button variant="secondary" className="w-full" icon={<ShareIcon />} busy={exporting} onClick={() => void exportData()}>
              Export library
            </Button>
          </div>
        </Group>

        <Group title="About">
          <Row label="Version" detail={appVersion} />
          <Row label="Book details" detail="Open Library, with Google Books" />
        </Group>

        <Button variant="secondary" size="lg" className="w-full !text-danger" onClick={() => setConfirmSignOut(true)}>
          Sign out
        </Button>
        <p className="font-display pb-2 text-center text-[15px] text-ink-faint italic">Folio · Your books. Your stories.</p>
      </div>

      <ConfirmSheet
        open={confirmSignOut}
        title="Sign out?"
        message="Books saved on this phone for offline use will be removed. Everything is still safe in your account."
        confirmLabel="Sign out"
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={() => void logout()}
      />
    </main>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-[13px] font-semibold tracking-wide text-ink-faint uppercase">{title}</h2>
      <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface shadow-card">{children}</div>
    </section>
  )
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

function LinkRow({ to, icon, label, detail }: { to: string; icon: ReactNode; label: string; detail: string }) {
  return (
    <Link to={to} className="tap flex min-h-13 items-center gap-3 px-4 py-3">
      <span className="text-accent [&_svg]:size-5.5">{icon}</span>
      <span className="flex-1 text-[16px]">{label}</span>
      <span className="truncate text-right text-[15px] text-ink-muted">{detail}</span>
      <ChevronRightIcon className="size-5 shrink-0 text-ink-faint" />
    </Link>
  )
}

function Row({ label, detail }: { label: string; detail: string }) {
  return (
    <div className="flex min-h-13 items-center justify-between gap-4 px-4 py-3">
      <span className="text-[16px]">{label}</span>
      <span className="truncate text-right text-[15px] text-ink-muted">{detail}</span>
    </div>
  )
}
