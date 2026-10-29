import { useCallback, useState } from 'react'
import { flushSync } from 'react-dom'

// Theme state lives on <html data-theme>. index.html sets it before first
// paint (saved choice, else prefers-color-scheme); this hook reads it back.

export type Theme = 'light' | 'dark'

export interface Point {
  x: number
  y: number
}

const STORAGE_KEY = 'wta-theme'
const REVEAL_MS = 650

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> }
}

function readTheme(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
}

function applyTheme(theme: Theme) {
  document.documentElement.setAttribute('data-theme', theme)
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // storage unavailable (private mode, blocked site data): keep in-memory only
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(readTheme)

  /**
   * Switch theme. With an origin (the lamp bulb) and View Transitions
   * support, light spreads from that point as a growing circle (or
   * retreats into it when switching off); otherwise the CSS colour
   * transitions do a plain cross-fade.
   */
  const toggle = useCallback(
    (origin?: Point) => {
      const next: Theme = theme === 'dark' ? 'light' : 'dark'
      const doc = document as ViewTransitionDocument
      const commit = () => {
        applyTheme(next)
        flushSync(() => setTheme(next))
      }

      if (!origin || !doc.startViewTransition || prefersReducedMotion()) {
        commit()
        return
      }

      const root = document.documentElement
      const turningOn = next === 'light'
      root.classList.add('theme-switching', turningOn ? 'theme-switching--on' : 'theme-switching--off')
      const transition = doc.startViewTransition(commit)

      transition.ready
        .then(() => {
          const radius = Math.hypot(
            Math.max(origin.x, window.innerWidth - origin.x),
            Math.max(origin.y, window.innerHeight - origin.y)
          )
          const small = `circle(0px at ${origin.x}px ${origin.y}px)`
          const full = `circle(${radius}px at ${origin.x}px ${origin.y}px)`
          root.animate(
            { clipPath: turningOn ? [small, full] : [full, small] },
            {
              duration: REVEAL_MS,
              easing: turningOn ? 'cubic-bezier(0.2, 0.7, 0.2, 1)' : 'cubic-bezier(0.5, 0, 0.75, 0)',
              pseudoElement: turningOn ? '::view-transition-new(root)' : '::view-transition-old(root)',
            }
          )
        })
        .catch(() => {
          /* transition skipped: theme is already committed */
        })

      transition.finished.finally(() => {
        root.classList.remove('theme-switching', 'theme-switching--on', 'theme-switching--off')
      })
    },
    [theme]
  )

  return { theme, toggle }
}
