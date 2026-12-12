/**
 * Folio's motion system: how one screen gives way to the next.
 *
 * Every navigation runs as a View Transition. The router is set up (see `enableNavTransitions`)
 * to ask for one on every move between screens, and React Router replays it on Back. This
 * module wraps `document.startViewTransition` so each transition knows what kind of move it is:
 *
 * - push       a new screen slides in from the right; the old one eases left and dims
 * - back       the screen slides away to the right, uncovering the one beneath
 * - tab        tab roots fade through, with the tab bar's highlight sliding live
 * - hero       a tapped cover flies to its place on the book page (and home again on Back)
 * - scan-open  the scanner opens out of the scan button as a growing circle; scan-close reverses it
 * - swipe      an edge swipe finishes the slide from where the finger let go
 * - fade       replacing one screen with another (redirects, after adding a book)
 * - theme      the new appearance spreads out from the tap
 * - morph      a change within a screen where things find their new places (covers standing up as spines)
 *
 * The animations themselves live in index.css, keyed on `html[data-nav]`. With Reduce Motion,
 * every kind becomes a short crossfade.
 */

export type NavKind = 'push' | 'back' | 'tab' | 'hero' | 'hero-back' | 'scan-open' | 'scan-close' | 'swipe' | 'fade' | 'theme' | 'morph' | 'none'

/** Motion tokens, matching the CSS custom properties in index.css. */
export const DUR = { micro: 160, short: 220, base: 320, long: 460 } as const
export const EASE = {
  nav: 'cubic-bezier(.32,.72,0,1)',
  out: 'cubic-bezier(.2,.8,.2,1)',
  spring: 'cubic-bezier(.3,1.35,.5,1)',
  exit: 'cubic-bezier(.4,0,1,1)',
} as const

/** Screens with the tab bar: moving between them is a tab switch, not a push. */
export const TAB_ROOTS = ['/', '/reading', '/wishlist', '/explore'] as const
export const isTabRoot = (path: string) => (TAB_ROOTS as readonly string[]).includes(path)

export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

const standalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
const iOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const BOOK = /^\/book\/([^/]+)$/

// ─── State ───────────────────────────────────────────────────────────────────────

/** The screen on show (its path). */
let currentPath = typeof window !== 'undefined' ? window.location.pathname : '/'
/** The last move between screens the router made, until a transition takes it. */
let lastMove: { from: string; to: string } | null = null
/** A kind asked for by the UI for the next navigation (a back button, a tapped cover). */
let pending: { kind: NavKind; x?: number; y?: number; at: number } | null = null
/** The kind of the transition running now, or of the last one (screens read it on mount). */
let current: NavKind = 'none'
/** Elements given a transition name for one transition, cleared when it ends. */
const named = new Set<HTMLElement>()
let historyAction: () => 'PUSH' | 'POP' | 'REPLACE' = () => 'PUSH'

/** Ask for a particular kind of move for the navigation about to happen. */
export function nextNav(kind: NavKind, origin?: { x: number; y: number }) {
  pending = { kind, x: origin?.x, y: origin?.y, at: performance.now() }
}

/** The kind of move that brought the current screen in, e.g. to skip an entrance a cover flight already gives. */
export const navKind = () => current

function nameFor(el: HTMLElement, name: string) {
  el.style.viewTransitionName = name
  named.add(el)
}

function clearNames() {
  for (const el of named) el.style.viewTransitionName = ''
  named.clear()
}

const setOrigin = (x: number, y: number) => {
  const root = document.documentElement.style
  root.setProperty('--vt-x', `${Math.round(x)}px`)
  root.setProperty('--vt-y', `${Math.round(y)}px`)
}

/** The centre of the scan button, where the scanner opens from and closes to. */
function scanButtonCentre() {
  const b = document.querySelector<HTMLElement>('[data-scan-button]')?.getBoundingClientRect()
  return b ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight - 60 }
}

/** On the way back from a book: the cover (in a grid, shelf or list) that opened it, if it's on screen. */
function findHeroTarget(editionId: string): HTMLElement | null {
  const links = document.querySelectorAll<HTMLElement>(`a[href="/book/${CSS.escape(editionId)}"]`)
  for (const link of links) {
    const cover = link.querySelector<HTMLElement>('[data-cover]') ?? (link.matches('[data-cover]') ? link : null)
    if (!cover) continue
    const r = cover.getBoundingClientRect()
    if (r.width > 0 && r.bottom > 0 && r.top < window.innerHeight) return cover
  }
  return null
}

// ─── The wrapper ─────────────────────────────────────────────────────────────────

type UpdateCallback = () => unknown

function decide(move: { from: string; to: string } | null): NavKind {
  const from = move?.from ?? currentPath
  const to = move?.to ?? currentPath
  const ask = pending && performance.now() - pending.at < 1500 ? pending : null
  pending = null
  const action = historyAction()

  if (ask?.kind === 'theme' || ask?.kind === 'morph') return ask.kind
  // A filter or search on the same screen animates its own content.
  if (from === to) return 'none'
  if (reducedMotion()) return 'fade'
  if (to === '/scan') return 'scan-open'
  if (from === '/scan') return 'scan-close'
  if (ask) return ask.kind
  if (isTabRoot(from) && isTabRoot(to)) return 'tab'
  if (action === 'REPLACE') return 'fade'
  if (action === 'POP') {
    // Safari's own swipe-back has already animated the page in a browser tab.
    if (iOS() && !standalone()) return 'none'
    return BOOK.test(from) ? 'hero-back' : 'back'
  }
  // Back to a tab from deeper in (after deleting a book, say) reads as going back.
  if (isTabRoot(to)) return 'back'
  return 'push'
}

let swipeFrom = 0

export function installTransitionWrapper(getAction: () => 'PUSH' | 'POP' | 'REPLACE') {
  historyAction = getAction
  const doc = document as Document & { startViewTransition?: (cb: UpdateCallback) => ViewTransition }
  if (typeof doc.startViewTransition !== 'function' || (doc as { __folioVT?: boolean }).__folioVT) return
  ;(doc as { __folioVT?: boolean }).__folioVT = true
  const original = doc.startViewTransition.bind(document)
  const html = document.documentElement

  doc.startViewTransition = (update: UpdateCallback) => {
    const move = lastMove
    lastMove = null
    const asked = pending
    let kind = decide(move)

    if (kind === 'scan-open' || kind === 'scan-close') {
      const c = scanButtonCentre()
      setOrigin(c.x, c.y)
    }
    if (kind === 'theme' && asked?.x != null) setOrigin(asked.x, asked.y!)
    if (kind === 'swipe') {
      // The page has been following the finger: let it go so the old view is taken square.
      html.removeAttribute('data-swiping')
      html.style.removeProperty('--swipe-x')
    }
    // Back from a book: its cover is named in case it can fly home.
    if (kind === 'hero-back') document.querySelectorAll<HTMLElement>('.vt-hero').forEach((el) => nameFor(el, 'hero-cover'))
    // The tapped cover was named on the tap (see the click listener).
    if (kind !== 'hero') clearTapped()

    html.dataset.nav = kind
    current = kind
    const fromPath = move?.from ?? currentPath

    const t = original(async () => {
      await update()
      if (kind === 'hero-back') {
        const id = BOOK.exec(fromPath)?.[1]
        const target = id ? findHeroTarget(decodeURIComponent(id)) : null
        if (target) nameFor(target, 'hero-cover')
        // Nothing to fly to: the cover leaves with its page.
        else html.dataset.nav = kind = 'back'
        current = kind
      }
      if (kind === 'hero' && !document.querySelector('.vt-hero')) {
        html.dataset.nav = kind = 'push'
        current = kind
      }
    })
    // A skipped or interrupted transition rejects these; the page has still updated.
    t.ready.catch(() => {})
    t.updateCallbackDone.catch(() => {})
    if (kind === 'none') t.skipTransition()
    if (kind === 'swipe') {
      t.ready
        .then(() => {
          const ease = EASE.out
          const duration = Math.max(160, Math.round(DUR.long * (1 - swipeFrom / window.innerWidth)))
          html.animate([{ transform: `translateX(${swipeFrom}px)` }, { transform: 'translateX(100%)' }], {
            duration,
            easing: ease,
            fill: 'both',
            pseudoElement: '::view-transition-old(root)',
          })
          const start = -0.28 * (1 - swipeFrom / window.innerWidth)
          html.animate(
            [
              { transform: `translateX(${start * 100}%)`, filter: `brightness(${0.9 + 0.1 * (swipeFrom / window.innerWidth)})` },
              { transform: 'none', filter: 'none' },
            ],
            { duration, easing: ease, fill: 'both', pseudoElement: '::view-transition-new(root)' },
          )
        })
        .catch(() => {})
    }
    t.finished.finally(() => {
      if (html.dataset.nav === kind) delete html.dataset.nav
      clearNames()
    })
    return t
  }
}

// ─── Taps ────────────────────────────────────────────────────────────────────────

let tapped: HTMLElement | null = null
function clearTapped() {
  if (tapped) tapped.style.viewTransitionName = ''
  tapped = null
}

/**
 * Taps on links: a cover that opens its book flies there. Named on the tap, before the
 * router takes the old view.
 */
function onClick(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
  if (!link || link.target || link.origin !== window.location.origin) return
  const path = link.pathname
  if (reducedMotion()) return
  if (BOOK.test(path) && path !== window.location.pathname) {
    const cover = link.querySelector<HTMLElement>('[data-cover]') ?? (link.matches('[data-cover]') ? link : null)
    if (cover) {
      clearTapped()
      cover.style.viewTransitionName = 'hero-cover'
      tapped = cover
      nextNav('hero')
    }
  }
}

// ─── Edge swipe back ─────────────────────────────────────────────────────────────

const EDGE = 24

/**
 * In the installed app (where iOS has no back gesture of its own), a swipe from the left
 * edge takes you back: the page follows your finger and, let go far enough or fast enough,
 * slides away.
 */
function installEdgeSwipe(goBack: () => void) {
  if (!standalone()) return
  let startX = 0
  let startY = 0
  let lastX = 0
  let lastT = 0
  let velocity = 0
  let state: 'idle' | 'maybe' | 'dragging' = 'idle'
  const html = document.documentElement

  window.addEventListener(
    'touchstart',
    (e) => {
      const touch = e.touches[0]
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
      if (e.touches.length !== 1 || touch.clientX > EDGE || idx < 1 || isTabRoot(window.location.pathname)) return
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      state = 'maybe'
      startX = lastX = touch.clientX
      startY = touch.clientY
      lastT = e.timeStamp
      velocity = 0
    },
    { passive: true },
  )

  window.addEventListener(
    'touchmove',
    (e) => {
      if (state === 'idle') return
      const touch = e.touches[0]
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY
      if (state === 'maybe') {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          state = 'idle'
          return
        }
        if (dx < 8) return
        state = 'dragging'
        html.dataset.swiping = ''
      }
      e.preventDefault()
      const dt = Math.max(1, e.timeStamp - lastT)
      velocity = (touch.clientX - lastX) / dt
      lastX = touch.clientX
      lastT = e.timeStamp
      html.style.setProperty('--swipe-x', `${Math.max(0, dx)}px`)
    },
    { passive: false },
  )

  const end = () => {
    if (state !== 'dragging') {
      state = 'idle'
      return
    }
    state = 'idle'
    const dx = Math.max(0, lastX - startX)
    if (dx > window.innerWidth * 0.33 || velocity > 0.45) {
      swipeFrom = dx
      nextNav('swipe')
      goBack()
      // If no transition picks it up (an old history entry), put the page square.
      setTimeout(() => {
        html.removeAttribute('data-swiping')
        html.style.removeProperty('--swipe-x')
      }, 1200)
    } else {
      html.dataset.swipeCancel = ''
      html.style.setProperty('--swipe-x', '0px')
      setTimeout(() => {
        html.removeAttribute('data-swiping')
        html.removeAttribute('data-swipe-cancel')
        html.style.removeProperty('--swipe-x')
      }, DUR.base)
    }
  }
  window.addEventListener('touchend', end)
  window.addEventListener('touchcancel', end)
}

// ─── Setup ───────────────────────────────────────────────────────────────────────

interface RouterLike {
  navigate: (...args: never[]) => Promise<void>
  state: { historyAction: string; location: { pathname: string } }
  subscribe: (fn: (state: { location: { pathname: string } }) => void) => () => void
}

/**
 * Turn on transitions for every navigation: each push and replace asks for a View
 * Transition, so all links and `navigate()` calls get one, and React Router replays it
 * on Back. Call once with the app's router.
 */
export function enableNavTransitions(router: RouterLike) {
  if (typeof document === 'undefined') return
  const navigate = router.navigate as unknown as (to: unknown, opts?: Record<string, unknown>) => Promise<void>
  // Links pass `viewTransition: undefined`, so it's set after their options, not before.
  ;(router as { navigate: unknown }).navigate = (to: unknown, opts?: Record<string, unknown>) =>
    typeof to === 'number' ? navigate(to) : navigate(to, { ...opts, viewTransition: opts?.viewTransition ?? true })
  // The router tells its subscribers about a new screen before it starts the transition.
  currentPath = router.state.location.pathname
  router.subscribe((state) => {
    const to = state.location.pathname
    if (to === currentPath) return
    lastMove = { from: currentPath, to }
    currentPath = to
  })
  installTransitionWrapper(() => router.state.historyAction as 'PUSH' | 'POP' | 'REPLACE')
  document.addEventListener('click', onClick, true)
  installEdgeSwipe(() => {
    void (router.navigate as unknown as (n: number) => Promise<void>)(-1)
  })
}

/** Run a change to the page (not a navigation) as a transition of the given kind. */
export function withTransition(kind: NavKind, update: () => void, origin?: { x: number; y: number }) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => ViewTransition }
  if (!doc.startViewTransition || (reducedMotion() && kind !== 'theme')) {
    update()
    return
  }
  nextNav(kind, origin)
  doc.startViewTransition(update)
}

/** For a back button: the next navigation is a step back (a book's cover may fly home). */
export function markBack() {
  nextNav(BOOK.test(window.location.pathname) ? 'hero-back' : 'back')
}

/** The first screen's parts rise in turn as the app opens. */
export function playLaunch() {
  if (typeof document === 'undefined' || reducedMotion()) return
  const html = document.documentElement
  html.classList.add('launch')
  setTimeout(() => html.classList.remove('launch'), 1400)
}

/** Count a number up (or down) from where it was to where it is, in an element's text. */
export function countTo(el: HTMLElement, from: number, to: number, format: (n: number) => string = (n) => Math.round(n).toLocaleString(), duration = 900) {
  if (reducedMotion() || from === to) {
    el.textContent = format(to)
    return () => {}
  }
  const start = performance.now()
  let raf = 0
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration)
    const eased = 1 - Math.pow(1 - t, 3)
    el.textContent = format(from + (to - from) * eased)
    if (t < 1) raf = requestAnimationFrame(step)
  }
  raf = requestAnimationFrame(step)
  return () => cancelAnimationFrame(raf)
}

/**
 * FLIP: note where some elements are, change the page, then glide each from its old place
 * to its new one. Elements are matched by `data-flip` (or the key you give). New ones rise
 * in; ones that left are not shown.
 */
export function flipSnapshot(container: HTMLElement | null, selector = '[data-flip]', key: (el: HTMLElement) => string | null = (el) => el.dataset.flip ?? null) {
  const before = new Map<string, DOMRect>()
  if (!container) return () => {}
  container.querySelectorAll<HTMLElement>(selector).forEach((el) => {
    const k = key(el)
    if (k) before.set(k, el.getBoundingClientRect())
  })
  return () => {
    if (reducedMotion()) return
    let entering = 0
    container.querySelectorAll<HTMLElement>(selector).forEach((el) => {
      const k = key(el)
      if (!k) return
      const now = el.getBoundingClientRect()
      if (now.bottom < -100 || now.top > window.innerHeight + 100) return
      const was = before.get(k)
      if (!was) {
        el.animate([{ opacity: 0, transform: 'scale(.92)' }, { opacity: 1, transform: 'none' }], {
          duration: DUR.base,
          delay: Math.min(entering++, 10) * 25,
          easing: EASE.out,
          fill: 'backwards',
        })
        return
      }
      const dx = was.left - now.left
      const dy = was.top - now.top
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: DUR.long, easing: EASE.nav })
    })
  }
}

// ─── The tab bar ─────────────────────────────────────────────────────────────────

export type TabId = 'library' | 'reading' | 'wishlist' | 'explore'

/** A tab to nudge when the tab bar next shows (a book added from a screen without one). */
let bounceLater: TabId | null = null

/** The tab's icon gives a little hop: something just went there. */
export function bounceTab(tab: TabId) {
  const icon = document.querySelector<SVGElement>(`[data-tab="${tab}"] svg`)
  if (!icon) {
    bounceLater = tab
    return
  }
  if (reducedMotion()) return
  icon.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(.8)', offset: 0.3 }, { transform: 'scale(1.14)', offset: 0.7 }, { transform: 'scale(1)' }],
    { duration: DUR.long, easing: 'ease-out' },
  )
}

/** For the tab bar when it appears: play a hop that was waiting for it. */
export function takeBounceLater(): TabId | null {
  const t = bounceLater
  bounceLater = null
  return t
}

/**
 * A copy of a cover travels in an arc to a tab, to show where the book went, and the tab
 * hops as it lands. Without the tab bar on screen, the tab hops when it next shows.
 */
export function flyToTab(from: Element | null | undefined, tab: TabId) {
  const target = document.querySelector<SVGElement>(`[data-tab="${tab}"] svg`)
  if (!from || !target || reducedMotion()) {
    bounceTab(tab)
    return
  }
  const s = from.getBoundingClientRect()
  const t = target.getBoundingClientRect()
  if (!s.width) {
    bounceTab(tab)
    return
  }
  const fly = from.cloneNode(true) as HTMLElement
  fly.setAttribute('aria-hidden', 'true')
  fly.removeAttribute('data-cover')
  fly.style.viewTransitionName = ''
  Object.assign(fly.style, {
    position: 'fixed',
    left: `${s.left}px`,
    top: `${s.top}px`,
    width: `${s.width}px`,
    height: `${s.height}px`,
    margin: '0',
    zIndex: '70',
    pointerEvents: 'none',
  })
  document.body.appendChild(fly)
  const scale = 22 / s.height
  const dx = t.left + t.width / 2 - s.left - (s.width * scale) / 2
  const dy = t.top + t.height / 2 - s.top - (s.height * scale) / 2
  const a = fly.animate(
    [
      { transform: 'none', opacity: 1, transformOrigin: '0 0' },
      { transform: `translate(${dx * 0.4}px, ${dy * 0.4 - 70}px) scale(${(1 + scale) / 2}) rotate(-8deg)`, opacity: 1, offset: 0.45, transformOrigin: '0 0' },
      { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0.3, transformOrigin: '0 0' },
    ],
    { duration: DUR.long + 260, easing: 'cubic-bezier(.45,0,.25,1)', fill: 'forwards' },
  )
  const done = () => {
    fly.remove()
    bounceTab(tab)
  }
  a.finished.then(done, done)
}

/** A small press-and-spring, for a button whose state just changed (added, liked). */
export function popElement(el: Element | null | undefined) {
  if (!el || reducedMotion()) return
  el.animate([{ transform: 'scale(.88)' }, { transform: 'scale(1.08)', offset: 0.55 }, { transform: 'scale(1)' }], { duration: DUR.base + 100, easing: 'ease-out' })
}

/** A short shake: that didn't work. */
export function shakeElement(el: Element | null | undefined) {
  if (!el || reducedMotion()) return
  el.animate(
    [{ transform: 'none' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }],
    { duration: 400, easing: 'ease-out' },
  )
}
