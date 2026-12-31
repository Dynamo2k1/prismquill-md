import { useCallback, useEffect, useState } from 'react'
import { applyPreferences, parsePreferences, type Preferences } from '../lib/preferences'

const KEY = 'prismquill.preferences'

function read(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

export function usePreferences() {
  const [preferences, setPreferences] = useState(() => parsePreferences(read(KEY), read('prismquill.dark')))
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    applyPreferences(preferences)
    try { localStorage.setItem(KEY, JSON.stringify(preferences)) } catch { /* Settings then last until the app closes. */ }
  }, [preferences])

  const change = useCallback((next: Partial<Preferences>) => setPreferences((current) => ({ ...current, ...next })), [])
  return { preferences, change, dark: preferences.theme === 'system' ? systemDark : preferences.theme === 'dark' }
}
