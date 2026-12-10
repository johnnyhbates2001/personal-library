import { useCallback, useEffect, useState } from 'react'

export type ThemePreference = 'system' | 'light' | 'dark'

const KEY = 'folio-theme' // Keep in sync with public/theme-init.js.

function read(): ThemePreference {
  try {
    const value = localStorage.getItem(KEY)
    if (value === 'light' || value === 'dark') return value
  } catch {
    // Storage unavailable: follow the system.
  }
  return 'system'
}

/** Keeps the status-bar colour in step with the theme the app is actually showing. */
function syncThemeColor() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim()
  if (!bg) return
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = bg
}

export function useTheme(): [ThemePreference, (theme: ThemePreference) => void] {
  const [theme, setThemeState] = useState<ThemePreference>(read)

  useEffect(() => {
    syncThemeColor()
    const media = matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', syncThemeColor)
    return () => media.removeEventListener('change', syncThemeColor)
  }, [theme])

  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next)
    if (next === 'system') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', next)
    try {
      if (next === 'system') localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, next)
    } catch {
      // Applies for this session only.
    }
  }, [])

  return [theme, setTheme]
}
