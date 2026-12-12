import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { Button } from '../components/ui'
import { shakeElement } from '../lib/motion'

export function LoginScreen() {
  const { login, sessionExpired } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!username.trim() || !password) {
      setError('Enter your username and password.')
      shakeElement(formRef.current)
      return
    }
    setBusy(true)
    const failed = await login(username.trim(), password)
    setError(failed)
    setBusy(false)
    if (failed) shakeElement(formRef.current)
  }

  return (
    <main className="relative flex min-h-dvh flex-col overflow-hidden px-6 safe-top pb-safe">
      <div
        aria-hidden="true"
        className="anim-glow pointer-events-none absolute top-[-80px] left-1/2 -ml-[280px] size-[560px] rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--accent)_26%,transparent),transparent_60%)]"
      />
      <div className="relative mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
        <div aria-hidden="true" className="mx-auto w-[250px]">
          <div className="flex h-[120px] items-end justify-center gap-[3px]">
            {LOGIN_SPINES.map(([w, h, c], i) => (
              <span
                key={i}
                className="anim-spine block rounded-[2px]"
                style={{ width: w, height: h, background: c, animationDelay: `${i * 70}ms`, ...(i === LOGIN_SPINES.length - 1 ? { transform: 'rotate(8deg)', transformOrigin: 'bottom left', marginLeft: 6 } : {}) }}
              />
            ))}
          </div>
          <div className="h-2 rounded-[2px] bg-plank" />
        </div>

        {/* The shelf fills first, then the name rises, then the form: a calm first look. */}
        <div className="anim-rise mt-10 text-center" style={{ animationDelay: '220ms' }}>
          <h1 className="font-display text-[58px] leading-none font-[350] italic">Folio</h1>
          <p className="font-display mt-2 text-[18px] text-ink-soft">Your books. Your stories.</p>
        </div>

        <form ref={formRef} onSubmit={submit} className="anim-rise mt-8" style={{ animationDelay: '380ms' }} noValidate>
          {sessionExpired && !error && (
            <p className="mb-3.5 rounded-[14px] bg-accent-tint px-3.5 py-3 text-[14px] leading-[1.4] text-brass" role="status">
              You’ve been signed out. Please sign in again.
            </p>
          )}
          <LoginField label="Username">
            <input
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={INPUT}
            />
          </LoginField>
          <LoginField label="Password" className="mt-3">
            <input name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={INPUT} />
          </LoginField>
          {error && (
            <p className="anim-fade mx-1 mt-2.5 text-[14px] text-danger" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" busy={busy} className="mt-[18px] !min-h-14 w-full">
            Sign in
          </Button>
        </form>
      </div>
      <p className="anim-fade relative px-3 pb-4 text-center text-[13px] leading-normal text-ink-faint" style={{ animationDelay: '560ms' }}>Accounts are made by whoever runs this Folio. Ask them if you need one.</p>
    </main>
  )
}

const LOGIN_SPINES: [number, number, string][] = [
  [18, 96, '#2F4A5A'],
  [26, 112, '#6B2E2A'],
  [14, 88, '#CDBB9A'],
  [34, 120, '#3E5641'],
  [20, 104, '#D9A944'],
  [16, 92, '#1F2E4D'],
]

const INPUT = 'block h-[54px] w-full rounded-2xl border border-line bg-surface px-4 text-[16px] text-ink outline-none transition-colors focus:border-accent'

function LoginField({ label, className = '', children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={`block ${className}`}>
      <span className="mx-1 mb-1.5 block text-[13px] text-ink-muted">{label}</span>
      {children}
    </label>
  )
}
