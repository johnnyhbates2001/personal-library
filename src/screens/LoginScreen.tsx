import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { Button, TextField } from '../components/ui'
import { LogoMark } from '../components/Logo'

export function LoginScreen() {
  const { login, sessionExpired } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!username.trim() || !password) {
      setError('Enter your username and password.')
      return
    }
    setBusy(true)
    setError(await login(username.trim(), password))
    setBusy(false)
  }

  return (
    <main className="flex min-h-dvh flex-col px-6 safe-top pb-safe">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
        <div className="anim-rise mb-10 flex flex-col items-center text-center">
          <LogoMark className="mb-6 size-[72px] drop-shadow-sm" />
          <h1 className="font-display text-[44px] leading-none font-medium tracking-tight">Folio</h1>
          <p className="font-display mt-3 text-[19px] text-ink-muted italic">Your books. Your stories.</p>
        </div>

        {sessionExpired && !error && (
          <p className="mb-5 rounded-xl bg-accent-tint px-4 py-3 text-center text-[15px]" role="status">
            You’ve been signed out. Please sign in again.
          </p>
        )}

        <form onSubmit={submit} className="anim-rise space-y-4" style={{ animationDelay: '80ms' }} noValidate>
          <TextField
            label="Username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <TextField label="Password" name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && (
            <p className="text-[15px] text-danger" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" busy={busy} className="mt-2 w-full">
            Sign in
          </Button>
        </form>
      </div>
      <p className="pb-2 text-center text-[13px] text-ink-faint">Accounts are created by whoever runs this Folio.</p>
    </main>
  )
}
