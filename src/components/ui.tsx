import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BackIcon, CloseIcon } from './icons'
import { useNavigate } from 'react-router-dom'
import { backName } from '../lib/backLabel'
import { DUR, EASE, markBack, reducedMotion } from '../lib/motion'
import { useProfile } from '../lib/profile'
import { useMe } from '../auth/AuthProvider'
import { initials } from '../lib/format'

// ─── Buttons ─────────────────────────────────────────────────────────────────────

type Variant = 'primary' | 'solid' | 'secondary' | 'ghost' | 'danger' | 'quiet-danger'

const VARIANTS: Record<Variant, string> = {
  // The lamp: one amber action per screen.
  primary: 'bg-accent text-accent-ink',
  // Cream on the dark room: strong, but second to the lamp.
  solid: 'bg-ink text-paper',
  secondary: 'border border-line-strong text-ink',
  ghost: 'text-accent',
  danger: 'bg-danger text-paper',
  'quiet-danger': 'text-danger',
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'sm' | 'md' | 'lg'
  busy?: boolean
  icon?: ReactNode
}

const SIZES = {
  sm: 'min-h-[38px] rounded-full px-3.5 text-[14px]',
  md: 'min-h-11 rounded-[14px] px-4 py-2 text-[15px]',
  lg: 'min-h-[54px] rounded-[18px] px-6 py-3 text-[16px]',
}

export function Button({ variant = 'primary', size = 'md', busy, icon, className = '', children, disabled, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      className={`tap inline-flex items-center justify-center gap-2 font-semibold disabled:opacity-50 ${variant === 'secondary' ? 'font-medium' : ''} ${SIZES[size]} ${VARIANTS[variant]} ${className}`}
      {...props}
    >
      {busy ? (
        <span key="busy" className="anim-fade inline-flex">
          <Spinner className="size-5" />
        </span>
      ) : (
        icon
      )}
      {children}
    </button>
  )
}

/** Round 44×44 icon button for headers and toolbars. `raised` sits on a dark disc. */
export function IconButton({ label, className = '', raised = false, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; raised?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`tap flex size-11 shrink-0 items-center justify-center rounded-full [&_svg]:size-5 ${raised ? 'bg-raised text-ink' : ''} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}

export function Spinner({ className = 'size-6' }: { className?: string }) {
  return (
    <svg className={`spinner ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}

/**
 * What a screen shows while it loads: the shape of a page (a heading and a few rows),
 * shimmering, after a short pause so quick loads never flash it.
 */
export function PageSpinner({ label = 'Loading', rows = 5, variant = 'rows' }: { label?: string; rows?: number; variant?: 'rows' | 'cards' | 'centre' }) {
  if (variant === 'centre') {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-ink-faint" role="status" aria-label={label}>
        <span className="anim-fade inline-flex [animation-delay:200ms]">
          <Spinner />
        </span>
      </div>
    )
  }
  return (
    <div className="anim-fade px-5 pt-3 [animation-delay:120ms]" role="status" aria-label={label}>
      {variant === 'cards' ? (
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="skeleton h-32 rounded-[20px]" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="skeleton h-4 w-1/3 rounded" />
          <div className="divide-y divide-line rounded-[20px] bg-surface">
            {Array.from({ length: rows }, (_, i) => (
              <div key={i} className="flex items-center gap-3 p-3.5">
                <div className="skeleton h-[60px] w-10 shrink-0 rounded-[3px]" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="skeleton h-3.5 rounded" style={{ width: `${72 - ((i * 13) % 30)}%` }} />
                  <div className="skeleton h-3 w-2/5 rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** Same thing, by the name it should have had. */
export const PageSkeleton = PageSpinner

/** True once the window has scrolled past `px`: the large title has gone under the bar. */
export function useScrolledPast(px: number) {
  const [past, setPast] = useState(() => typeof window !== 'undefined' && window.scrollY > px)
  useEffect(() => {
    let frame = 0
    const check = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setPast(window.scrollY > px))
    }
    check()
    window.addEventListener('scroll', check, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', check)
    }
  }, [px])
  return past
}

/**
 * Keeps something on screen a moment after it's gone, so it can animate out:
 * `shown` is what to render, `leaving` is true during the exit.
 */
export function usePresence<T>(value: T | null | false | undefined, exitMs: number = DUR.short): { shown: T | null; leaving: boolean } {
  const [state, setState] = useState<{ shown: T | null; leaving: boolean }>({ shown: value || null, leaving: false })
  // Adjusted while rendering (not in an effect), so there's no frame with the old state.
  if (value && (state.shown !== value || state.leaving)) setState({ shown: value, leaving: false })
  if (!value && state.shown !== null && !state.leaving) setState({ shown: state.shown, leaving: true })
  useEffect(() => {
    if (!state.leaving) return
    const t = setTimeout(() => setState({ shown: null, leaving: false }), reducedMotion() ? 0 : exitMs)
    return () => clearTimeout(t)
  }, [state.leaving, exitMs])
  return { shown: value || state.shown, leaving: !value && state.leaving }
}

/** A disclosure that opens to its content's height and closes again, smoothly. */
export function Collapse({ open, children, className = '', id }: { open: boolean; children: ReactNode; className?: string; id?: string }) {
  return (
    <div id={id} className={`collapse ${className}`} data-open={open} inert={!open}>
      <div>{children}</div>
    </div>
  )
}

// ─── Page structure ──────────────────────────────────────────────────────────────

/** The soft amber pool of light behind the top of a screen. Decorative. */
export function Lamp({ side = 'left' }: { side?: 'left' | 'right' | 'center' }) {
  const pos = side === 'left' ? 'left-[-80px] top-[-160px]' : side === 'right' ? 'right-[-120px] top-[-140px]' : 'left-1/2 top-[-120px] -translate-x-1/2'
  return <div className={`lamp ${pos}`} aria-hidden="true" />
}

/** Large-title header for top-level screens: an optional eyebrow, the title, actions on the right. */
export function PageHeader({
  title,
  eyebrow,
  subtitle,
  actions,
  lamp = 'left',
  avatar = true,
}: {
  title: string
  eyebrow?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  lamp?: 'left' | 'right' | false
  /** Your initials, opening your profile (settings, tools, sign out). On every tab. */
  avatar?: boolean
}) {
  const compact = useScrolledPast(64)
  return (
    <>
      <header className="relative isolate overflow-x-clip px-5 pb-3" style={{ paddingTop: 'max(calc(var(--safe-top) + 0.75rem), 1.5rem)' }}>
        {lamp && <Lamp side={lamp} />}
        <div className={`flex justify-between gap-3 ${eyebrow ? 'items-start' : 'items-end'}`}>
          <div className="min-w-0">
            {eyebrow && <p className="mb-1 truncate text-[12px] tracking-[0.14em] text-ink-muted uppercase">{eyebrow}</p>}
            <h1 className="page-title">{title}</h1>
            {subtitle && <p className="mt-1.5 text-[14px] text-ink-muted">{subtitle}</p>}
          </div>
          {(actions || avatar) && (
            <div className={`flex shrink-0 items-center gap-2 ${eyebrow ? 'mt-1.5' : ''}`}>
              {actions}
              {avatar && <AvatarButton />}
            </div>
          )}
        </div>
      </header>
      <CompactBar title={title} shown={compact} />
    </>
  )
}

/** Your initials in a disc: opens your profile. */
export function AvatarButton({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const { me } = useMe()
  const profile = useProfile()
  return (
    <button
      type="button"
      onClick={profile.open}
      aria-label="Your profile and settings"
      aria-haspopup="dialog"
      className={`tap flex shrink-0 items-center justify-center rounded-full bg-accent-tint font-semibold text-accent ring-1 ring-accent/25 ${size === 'md' ? 'size-11 text-[15px]' : 'size-8 text-[12px]'}`}
    >
      {initials(me.displayName)}
    </button>
  )
}

/** The small title bar that slides in at the top once the large title has scrolled away. */
function CompactBar({ title, shown }: { title: string; shown: boolean }) {
  return createPortal(
    <div
      aria-hidden="true"
      className={`glass pointer-events-none fixed inset-x-0 top-0 z-[44] border-b transition-[opacity,transform,border-color] duration-[var(--dur-short)] ease-[var(--ease-out-soft)] ${
        shown ? 'border-line opacity-100' : '-translate-y-1.5 border-transparent opacity-0'
      }`}
      style={{ paddingTop: 'var(--safe-top)' }}
    >
      <p className="flex h-11 items-center justify-center px-16 text-[16px] font-semibold">
        <span className="truncate">{title}</span>
      </p>
    </div>,
    document.body,
  )
}

/**
 * Top bar for pushed screens: a back pill naming where it goes ("‹ Library") and
 * room for actions on the right, floating over the content. A title, if given, is
 * set large beneath it and scrolls with the page.
 */
export function NavBar({
  title,
  back,
  onBack,
  right,
  subtitle,
  compactTitle,
}: {
  title?: string
  /** For a screen with its own large title (a book's page): shown small in the bar once scrolled past it. */
  compactTitle?: string
  /** What the back pill says. By default, the name of the screen it returns to. */
  back?: string
  onBack?: () => void
  right?: ReactNode
  subtitle?: ReactNode
}) {
  const navigate = useNavigate()
  const goBack =
    onBack ??
    (() => {
      markBack()
      if (window.history.state?.idx > 0) navigate(-1)
      else navigate('/')
    })
  // Once the large title has gone under the bar, the bar takes on glass and a small title.
  const small = title ?? compactTitle
  const compact = useScrolledPast(title ? 70 : compactTitle ? 380 : 8)
  return (
    <>
      <div className="sticky top-0 z-30" style={{ paddingTop: 'max(calc(var(--safe-top) + 0.25rem), 0.75rem)' }}>
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-paper from-55% to-transparent transition-opacity duration-[var(--dur-short)]"
          style={{ opacity: compact && small ? 0 : 1 }}
        />
        <div
          aria-hidden="true"
          className={`glass absolute inset-0 border-b border-line transition-opacity duration-[var(--dur-short)] ${compact && small ? 'opacity-100' : 'opacity-0'}`}
        />
        <div className="relative flex h-14 items-center justify-between gap-2 px-3">
          <button
            type="button"
            onClick={goBack}
            className="tap flex h-11 min-w-11 shrink-0 items-center gap-0.5 rounded-full bg-raised/85 pr-3.5 pl-2 text-[15px] text-ink backdrop-blur-xl"
          >
            <BackIcon className="size-[22px]" strokeWidth={2} />
            {back ?? backName()}
          </button>
          {small && (
            <p
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-28 truncate text-center text-[16px] font-semibold transition-[opacity,transform] duration-[var(--dur-short)] ease-[var(--ease-out-soft)] ${
                compact ? 'opacity-100' : 'translate-y-1.5 opacity-0'
              }`}
            >
              {small}
            </p>
          )}
          <div className="flex items-center gap-2">{right}</div>
        </div>
      </div>
      {title && (
        <header className="px-5 pt-2 pb-2">
          <h1 className="screen-title">{title}</h1>
          {subtitle && <p className="mt-2 text-[14px] text-ink-muted">{subtitle}</p>}
        </header>
      )}
    </>
  )
}

export function EmptyState({ icon, title, message, action }: { icon: ReactNode; title: string; message: string; action?: ReactNode }) {
  return (
    <div className="anim-rise mx-auto flex max-w-xs flex-col items-center px-6 py-14 text-center">
      <div className="mb-5 flex size-16 items-center justify-center rounded-[20px] bg-raised text-accent [&_svg]:size-8">{icon}</div>
      <h2 className="font-display text-[24px] leading-tight font-normal">{title}</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{message}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="mx-5 my-6 rounded-[20px] bg-surface p-5 text-center" role="alert">
      <p className="text-[15px] text-ink-soft">{message}</p>
      {onRetry && (
        <Button variant="secondary" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}

/** A rounded group of rows, as in the profile sheet. */
export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-[20px] bg-surface ${className}`}>{children}</div>
}

/** Small spaced capitals over a section. */
export function SectionLabel({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <h2 id={id} className={`eyebrow ${className}`}>
      {children}
    </h2>
  )
}

// ─── Controls ────────────────────────────────────────────────────────────────────

export interface SegmentOption<T extends string> {
  value: T
  label: ReactNode
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className = '',
  tone = 'quiet',
}: {
  options: SegmentOption<T>[]
  value: T
  onChange: (value: T) => void
  label: string
  className?: string
  /** `accent`: the chosen segment glows amber (a book's reading status). */
  tone?: 'quiet' | 'accent'
}) {
  // A value none of the options match (a paused book) lights none of them.
  const found = options.findIndex((o) => o.value === value)
  const index = Math.max(0, found)
  const accent = tone === 'accent'
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`relative grid bg-surface p-1 ${accent ? 'rounded-2xl border border-line' : 'rounded-[14px]'} ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className={`absolute top-1 bottom-1 left-1 transition-transform duration-[450ms] ease-[var(--ease-spring)] ${accent ? 'rounded-xl bg-accent' : 'rounded-[10px] bg-thumb'}`}
        style={{ width: `calc((100% - 8px) / ${options.length})`, transform: `translateX(${index * 100}%)`, opacity: found < 0 ? 0 : 1 }}
      />
      {options.map((option) => {
        const on = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(option.value)}
            className={`relative z-10 truncate px-2 transition-colors duration-300 ${accent ? 'min-h-11 text-[15px]' : 'min-h-[38px] text-[14px]'} ${
              on ? `font-semibold ${accent ? 'text-accent-ink' : 'text-ink'}` : accent ? 'text-ink-soft' : 'text-ink-muted'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`tap min-h-[34px] shrink-0 rounded-full border px-3.5 text-[13px] whitespace-nowrap transition-colors ${
        active ? 'border-ink bg-ink font-medium text-paper' : 'border-line-strong text-ink'
      }`}
    >
      {children}
    </button>
  )
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  hint?: string
}

export function TextField({ label, hint, className = '', id, ...props }: FieldProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  return (
    <label htmlFor={inputId} className={`block ${className}`}>
      <span className="eyebrow mb-1.5 block">{label}</span>
      <input
        id={inputId}
        className="min-h-[52px] w-full rounded-2xl border border-line bg-surface px-4 py-3 text-[16px] transition-colors outline-none placeholder:text-ink-faint focus:border-accent"
        {...props}
      />
      {hint && <span className="mt-1.5 block text-[12px] text-ink-faint">{hint}</span>}
    </label>
  )
}

// ─── Bottom sheet ────────────────────────────────────────────────────────────────

/**
 * A modal sheet that rises from the bottom, iOS-style, and settles back down when it
 * closes (even when its parent stops rendering it). Closes on the backdrop, the close
 * button, Escape, or a drag down on its top edge. Content scrolls inside it; the home
 * indicator area is padded. `pushBack` sinks the screen behind it a little, for the
 * tall sheets that feel like a place of their own (your profile).
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  dismissible = true,
  label,
  pushBack = false,
}: {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  dismissible?: boolean
  /** Accessible name for a sheet without a visible title: it then has no header row. */
  label?: string
  pushBack?: boolean
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const alive = useRef(false)

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    // Leave focus on a field that asked for it (autoFocus); otherwise take it so Escape and screen readers land here.
    if (!panelRef.current?.contains(document.activeElement)) panelRef.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissible) onClose()
    }
    document.addEventListener('keydown', onKey)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previous?.focus?.({ preventScroll: true })
    }
  }, [open, onClose, dismissible])

  // Going: a copy of the sheet as it was settles away, so every sheet leaves the same way.
  useLayoutEffect(() => {
    if (!open) return
    alive.current = true
    const html = document.documentElement
    if (pushBack) {
      html.style.setProperty('--sheet-origin', `${Math.round(window.scrollY + window.innerHeight / 2)}px`)
      html.dataset.sheetBack = ''
    }
    const node = wrapRef.current
    return () => {
      alive.current = false
      if (pushBack) delete html.dataset.sheetBack
      if (!node || !node.isConnected || reducedMotion()) return
      const ghost = node.cloneNode(true) as HTMLElement
      // Fields keep what was typed in them.
      const from = node.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
      ghost.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea').forEach((el, i) => {
        if (from[i]) el.value = from[i].value
      })
      // A strict-mode remount opens it again straight away: no ghost then.
      queueMicrotask(() => {
        if (alive.current) return
        ghost.setAttribute('aria-hidden', 'true')
        ghost.style.pointerEvents = 'none'
        ghost.querySelectorAll('[role="dialog"]').forEach((el) => el.removeAttribute('role'))
        ghost.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'))
        const panel = ghost.querySelector<HTMLElement>('[data-sheet-panel]')
        const backdrop = ghost.querySelector<HTMLElement>('[data-sheet-backdrop]')
        panel?.classList.remove('anim-sheet')
        backdrop?.classList.remove('anim-fade')
        document.body.appendChild(ghost)
        const dragged = panel?.style.transform || 'translateY(0)'
        const out = panel?.animate([{ transform: dragged }, { transform: 'translateY(105%)' }], { duration: DUR.base, easing: EASE.nav, fill: 'forwards' })
        backdrop?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DUR.base, easing: EASE.out, fill: 'forwards' })
        const done = () => ghost.remove()
        if (out) out.finished.then(done, done)
        else done()
      })
    }
  }, [open, pushBack])

  // Drag the top edge down to dismiss; let go early and it springs back.
  const drag = useRef<{ y: number; t: number; dy: number; v: number; id: number } | null>(null)
  const onPointerDown = (e: React.PointerEvent) => {
    if (!dismissible || (e.target as Element).closest('button, a, input, textarea, select')) return
    drag.current = { y: e.clientY, t: e.timeStamp, dy: 0, v: 0, id: e.pointerId }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    const panel = panelRef.current
    if (!d || !panel || e.pointerId !== d.id) return
    const raw = e.clientY - d.y
    const dy = raw < 0 ? raw / 5 : raw
    d.v = (dy - d.dy) / Math.max(1, e.timeStamp - d.t)
    d.t = e.timeStamp
    d.dy = dy
    panel.style.transition = 'none'
    panel.style.transform = `translateY(${dy}px)`
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    const panel = panelRef.current
    drag.current = null
    if (!d || !panel || e.pointerId !== d.id) return
    if (d.dy > Math.min(140, panel.offsetHeight * 0.3) || d.v > 0.5) {
      onClose()
      return
    }
    panel.style.transition = `transform ${DUR.base}ms ${EASE.spring}`
    panel.style.transform = ''
  }

  if (!open) return null
  return createPortal(
    <div ref={wrapRef} className="fixed inset-0 z-50 flex items-end justify-center">
      <div data-sheet-backdrop className="anim-fade absolute inset-0 bg-[rgb(8_6_5/0.6)]" onClick={dismissible ? onClose : undefined} aria-hidden="true" />
      <div
        ref={panelRef}
        data-sheet-panel
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : label}
        tabIndex={-1}
        className="anim-sheet relative m-2 flex max-h-[calc(92dvh-1rem)] w-full max-w-lg flex-col rounded-[34px] bg-surface shadow-[0_-20px_50px_rgb(0_0_0/0.45)] outline-none"
        style={{ marginBottom: 'max(0.5rem, calc(var(--safe-bottom) - 0.75rem))' }}
      >
        <div className="shrink-0 touch-none" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <div className="mx-auto mt-2.5 h-[5px] w-9 rounded-full bg-line-strong" aria-hidden="true" />
          {(title || (dismissible && !label)) ? (
            <div className="flex items-center gap-2 px-5 pt-2 pb-1">
              <h2 id={titleId} className="font-display min-w-0 flex-1 truncate text-[22px] font-normal">
                {title}
              </h2>
              {dismissible && (
                <IconButton label="Close" onClick={onClose} className="-mr-2 text-ink-muted">
                  <CloseIcon />
                </IconButton>
              )}
            </div>
          ) : (
            <div className="h-3.5" />
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export function ConfirmSheet({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  busy,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  cancelLabel?: string
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
}) {
  return (
    <Sheet open={open} onClose={onCancel} title={title}>
      <p className="pt-1 pb-6 text-[15px] leading-relaxed text-ink-soft">{message}</p>
      <div className="flex flex-col gap-2.5 pb-2">
        <Button variant="danger" size="lg" busy={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button variant="ghost" size="lg" className="!font-normal text-ink" onClick={onCancel}>
          {cancelLabel}
        </Button>
      </div>
    </Sheet>
  )
}
