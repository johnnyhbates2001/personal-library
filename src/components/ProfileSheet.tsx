import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth, useMe } from '../auth/AuthProvider'
import { ConfirmSheet, Segmented, Sheet, Spinner } from './ui'
import { ChevronRightIcon, RefreshIcon, ShareIcon, SparkleIcon, UploadIcon } from './icons'
import { useToast } from './Toast'
import { OFFLINE_MESSAGE } from '../api/client'
import { useTheme, type ThemePreference } from '../lib/theme'
import { isSoundEnabled, setSoundEnabled } from '../lib/feedback'
import { initials } from '../lib/format'
import { ProfileContext } from '../lib/profile'
import { withTransition } from '../lib/motion'

/**
 * Your profile, from the avatar on every tab: who you are, the settings, and the library
 * tools you need now and then (import, tidy up, export, restore), then sign out. The
 * screen behind it sinks back a little while it's open.
 */
export function ProfileProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const show = useCallback(() => setOpen(true), [])
  const value = useMemo(() => ({ open: show }), [show])
  return (
    <ProfileContext.Provider value={value}>
      {children}
      <ProfileSheet open={open} onClose={() => setOpen(false)} />
    </ProfileContext.Provider>
  )
}

function ProfileSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { me, household, others, appVersion } = useMe()
  const { logout } = useAuth()
  const toast = useToast()
  const [theme, setTheme] = useTheme()
  const [sound, setSound] = useState(isSoundEnabled)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null)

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

  // The new look spreads out from where you tapped.
  const changeTheme = (value: ThemePreference) => withTransition('theme', () => setTheme(value), origin ?? undefined)

  return (
    <>
      <Sheet open={open && !confirmSignOut} onClose={onClose} label="Your profile" pushBack>
        <div className="flex items-center gap-4 pb-2">
          <span className="font-display flex size-16 shrink-0 items-center justify-center rounded-full bg-accent text-[30px] text-accent-ink">{initials(me.displayName)}</span>
          <div className="min-w-0">
            <p className="font-display truncate text-[28px] leading-none font-[350]">{me.displayName}</p>
            <p className="mt-1.5 truncate text-[14px] text-ink-muted">
              @{me.username} · {household.name}
              {others.length ? `, shared with ${others.map((m) => m.displayName).join(' and ')}` : ''}
            </p>
          </div>
        </div>

        <Group title="Settings">
          <div className="px-4 py-3.5" onPointerDownCapture={(e) => setOrigin({ x: e.clientX, y: e.clientY })}>
            <p className="mb-2.5 text-[15px]">Appearance</p>
            <Segmented<ThemePreference>
              label="Appearance"
              value={theme}
              onChange={changeTheme}
              options={[
                { value: 'system', label: 'Automatic' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
            />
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
            <Switch on={sound} />
          </button>
        </Group>

        <Group title="Library tools">
          <ToolRow to="/import" icon={<UploadIcon className="rotate-180" />} label="Import" detail="Goodreads, StoryGraph" onGo={onClose} />
          <ToolRow to="/tidy" icon={<SparkleIcon />} label="Tidy up" detail="Covers, page counts" onGo={onClose} />
          <button type="button" onClick={() => void exportData()} disabled={exporting} className="tap flex min-h-[54px] w-full items-center gap-3.5 px-4 py-3 text-left disabled:opacity-60">
            <span className="text-ink-muted [&_svg]:size-[19px]">
              <ShareIcon />
            </span>
            <span className="flex-1 text-[15px]">Export library</span>
            {exporting && <Spinner className="size-[18px] text-ink-muted" />}
          </button>
          <ToolRow to="/restore" icon={<RefreshIcon />} label="Restore from an export" detail={null} onGo={onClose} />
        </Group>

        <button type="button" onClick={() => setConfirmSignOut(true)} className="tap mt-[22px] h-[54px] w-full rounded-[18px] bg-paper text-[15px] font-medium text-danger">
          Sign out
        </button>
        <p className="mt-4 text-center text-[12px] leading-relaxed text-ink-faint">Folio {appVersion} · Book details: Open Library, with Google Books</p>
      </Sheet>

      <ConfirmSheet
        open={open && confirmSignOut}
        title="Sign out?"
        message="Books saved on this phone for offline use will be removed. Everything is still safe in your account."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={() => void logout()}
      />
    </>
  )
}

/** An on/off switch's track and thumb. */
export function Switch({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={`relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors duration-300 ${on ? 'bg-accent' : 'bg-line-strong'}`}>
      <span className={`absolute top-[3px] left-[3px] size-6 rounded-full bg-paper shadow-sm transition-transform duration-[380ms] ease-[var(--ease-land)] ${on ? 'translate-x-5' : ''}`} />
    </span>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="eyebrow mx-4 mb-2">{title}</h2>
      <div className="divide-y divide-line overflow-hidden rounded-[20px] bg-paper">{children}</div>
    </section>
  )
}

function ToolRow({ to, icon, label, detail, onGo }: { to: string; icon: ReactNode; label: string; detail: string | null; onGo: () => void }) {
  return (
    <Link to={to} onClick={onGo} className="tap flex min-h-[54px] items-center gap-3.5 px-4">
      <span className="text-ink-muted [&_svg]:size-[19px]">{icon}</span>
      <span className="flex-1 text-[15px]">{label}</span>
      {detail && <span className="truncate text-right text-[13px] text-ink-muted">{detail}</span>}
      <ChevronRightIcon className="size-4 shrink-0 text-ink-faint" />
    </Link>
  )
}
