import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Member, MeResponse } from '../../shared/api'
import { api, ApiError, errorMessage, setUnauthorizedHandler } from '../api/client'
import { clearOfflineData } from '../lib/persist'

type Status = 'loading' | 'signedIn' | 'signedOut'

interface AuthContextValue {
  status: Status
  me: MeResponse | null
  /** Set when the server ended the session (e.g. expired), to explain the sign-in screen. */
  sessionExpired: boolean
  login: (username: string, password: string) => Promise<string | null>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

// Who's signed in, kept so the app can open offline. Names only: no secrets.
const ME_KEY = 'folio-me'

function readCachedMe(): MeResponse | null {
  try {
    const raw = localStorage.getItem(ME_KEY)
    return raw ? (JSON.parse(raw) as MeResponse) : null
  } catch {
    return null
  }
}

function writeCachedMe(me: MeResponse | null) {
  try {
    if (me) localStorage.setItem(ME_KEY, JSON.stringify(me))
    else localStorage.removeItem(ME_KEY)
  } catch {
    // Private browsing: nothing to persist.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [me, setMe] = useState<MeResponse | null>(null)
  const [status, setStatus] = useState<Status>('loading')
  const [sessionExpired, setSessionExpired] = useState(false)
  // Read by the 401 handler: only a session that was signed in can have "expired".
  const statusRef = useRef<Status>(status)
  useEffect(() => {
    statusRef.current = status
  }, [status])

  const forgetEverything = useCallback(async () => {
    writeCachedMe(null)
    queryClient.clear()
    await clearOfflineData().catch(() => {})
  }, [queryClient])

  useEffect(() => {
    let cancelled = false
    api
      .get<MeResponse>('/me')
      .then((result) => {
        if (cancelled) return
        writeCachedMe(result)
        setMe(result)
        setStatus('signedIn')
      })
      .catch(async (error) => {
        if (cancelled) return
        // Offline: open with what this phone already knows.
        const cached = error instanceof ApiError && error.code === 'offline' ? readCachedMe() : null
        if (cached) {
          setMe(cached)
          setStatus('signedIn')
        } else {
          if (error instanceof ApiError && error.status === 401) await forgetEverything()
          setStatus('signedOut')
        }
      })
    return () => {
      cancelled = true
    }
  }, [forgetEverything])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void forgetEverything()
      setMe(null)
      if (statusRef.current === 'signedIn') setSessionExpired(true)
      setStatus('signedOut')
    })
    return () => setUnauthorizedHandler(null)
  }, [forgetEverything])

  const login = useCallback(async (username: string, password: string) => {
    try {
      const result = await api.post<MeResponse>('/auth/login', { username, password })
      writeCachedMe(result)
      setMe(result)
      setSessionExpired(false)
      setStatus('signedIn')
      return null
    } catch (error) {
      return errorMessage(error)
    }
  }, [])

  const logout = useCallback(async () => {
    await api.post('/auth/logout').catch(() => {})
    await forgetEverything()
    setMe(null)
    setSessionExpired(false)
    setStatus('signedOut')
  }, [forgetEverything])

  const value = useMemo(() => ({ status, me, sessionExpired, login, logout }), [status, me, sessionExpired, login, logout])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

/** The signed-in person and their household. Only for screens behind sign-in. */
export function useMe() {
  const { me } = useAuth()
  if (!me) throw new Error('useMe used while signed out')
  const others: Member[] = me.household.members.filter((m) => m.id !== me.user.id)
  const nameOf = (userId: string | null) =>
    userId === null ? 'Both of you' : userId === me.user.id ? 'You' : (me.household.members.find((m) => m.id === userId)?.displayName ?? 'Someone')
  return { me: me.user, household: me.household, others, nameOf, appVersion: me.appVersion }
}
