import { useCallback, useEffect, useState } from 'react'

// Theme lives on <html data-theme> (set before first paint by index.html);
// presentation mode on <html data-present>: larger type and full screen.

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'wta-theme-2'

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'))
  const toggle = useCallback(() => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.setAttribute('data-theme', next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* storage unavailable: the choice lasts for this page only */
    }
    setTheme(next)
  }, [theme])
  return { theme, toggle }
}

export function usePresentation() {
  const [presenting, setPresenting] = useState(false)

  useEffect(() => {
    document.documentElement.toggleAttribute('data-present', presenting)
  }, [presenting])

  // Esc leaves full screen without telling the page: follow it
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setPresenting(false)
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const toggle = useCallback(() => {
    if (presenting) {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      setPresenting(false)
    } else {
      setPresenting(true)
      // Refused full screen still leaves the larger type on
      document.documentElement.requestFullscreen?.().catch(() => {})
    }
  }, [presenting])

  return { presenting, toggle }
}
