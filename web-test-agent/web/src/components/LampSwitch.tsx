import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import './LampSwitch.css'
import type { Point } from '../theme'

// Pendant lamp with a pull cord: lamp on = light theme, lamp off = dark.
// Drag the handle down past THRESHOLD and release to switch; a plain
// click / tap / Enter / Space also switches. The cord springs back with a
// damped spring (requestAnimationFrame, no library).

const THRESHOLD = 28 // px of pull needed to switch
const MAX_PULL = 72
const TAP_SLOP = 4 // movement below this is a tap, not a drag
const TAP_DEPTH = 14 // how far a tap visibly tugs the cord
const CLICK_AFTER_DRAG_MS = 400

interface LampSwitchProps {
  on: boolean
  /** origin = bulb centre in viewport px, where the light spreads from */
  onToggle: (origin?: Point) => void
}

interface DragState {
  pointerId: number
  startY: number
  pull: number
  moved: boolean
}

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

/** Rubber-band feel: 1:1 up to the threshold, then increasing resistance */
function visualPull(raw: number): number {
  if (raw <= THRESHOLD) return raw
  return Math.min(MAX_PULL, THRESHOLD + (raw - THRESHOLD) * 0.55)
}

export default function LampSwitch({ on, onToggle }: LampSwitchProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const bulbRef = useRef<SVGCircleElement>(null)
  const spillRef = useRef<HTMLDivElement>(null)
  const drag = useRef<DragState | null>(null)
  const frame = useRef<number | null>(null)
  const lastDragEnd = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [armed, setArmed] = useState(false)
  const [announcement, setAnnouncement] = useState('')

  const setPull = (px: number) => {
    rootRef.current?.style.setProperty('--pull', `${px.toFixed(2)}px`)
  }

  const stopAnimation = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
  }

  /** Damped spring from `from` px back to 0 (slight overshoot = bounce) */
  const springBack = (from: number) => {
    stopAnimation()
    if (reducedMotion()) {
      setPull(0)
      return
    }
    const stiffness = 520
    const damping = 18
    let x = from
    let v = 0
    let last = performance.now()
    const step = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000)
      last = now
      v += (-stiffness * x - damping * v) * dt
      x += v * dt
      if (Math.abs(x) < 0.25 && Math.abs(v) < 4) {
        setPull(0)
        frame.current = null
        return
      }
      setPull(x)
      frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }

  /** Quick tug for click / keyboard: down to TAP_DEPTH, then spring back */
  const tug = () => {
    stopAnimation()
    if (reducedMotion()) return
    const start = performance.now()
    const down = (now: number) => {
      const t = Math.min(1, (now - start) / 70)
      setPull(TAP_DEPTH * t)
      if (t < 1) frame.current = requestAnimationFrame(down)
      else springBack(TAP_DEPTH)
    }
    frame.current = requestAnimationFrame(down)
  }

  const fire = () => {
    const bulb = bulbRef.current?.getBoundingClientRect()
    onToggle(bulb ? { x: bulb.left + bulb.width / 2, y: bulb.top + bulb.height / 2 } : undefined)
    setAnnouncement(on ? 'Light off' : 'Light on')
  }

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    stopAnimation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { pointerId: e.pointerId, startY: e.clientY, pull: 0, moved: false }
    setDragging(true)
  }

  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    const raw = Math.max(-6, Math.min(MAX_PULL * 2, e.clientY - d.startY))
    if (Math.abs(raw) > TAP_SLOP) d.moved = true
    d.pull = raw
    setPull(visualPull(raw))
    setArmed(raw >= THRESHOLD)
  }

  const endDrag = (e: PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    drag.current = null
    setDragging(false)
    setArmed(false)
    if (!d.moved) return // a tap: the click handler toggles
    lastDragEnd.current = performance.now()
    if (!cancelled && d.pull >= THRESHOLD) fire()
    springBack(visualPull(d.pull))
  }

  const onClick = () => {
    // A drag also ends in a click event; the drag already decided.
    if (performance.now() - lastDragEnd.current < CLICK_AFTER_DRAG_MS) return
    fire()
    tug()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    // <button> already turns Enter/Space into click; only guard key repeat.
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault()
  }

  // Keep the light spill anchored under the bulb while scrolling / resizing.
  useEffect(() => {
    let scheduled = 0
    const place = () => {
      scheduled = 0
      const bulb = bulbRef.current?.getBoundingClientRect()
      const spill = spillRef.current
      if (!bulb || !spill) return
      spill.style.setProperty('--spill-x', `${bulb.left + bulb.width / 2}px`)
      spill.style.setProperty('--spill-y', `${bulb.top + bulb.height / 2}px`)
    }
    const schedule = () => {
      if (!scheduled) scheduled = requestAnimationFrame(place)
    }
    place()
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, { passive: true })
    return () => {
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule)
      if (scheduled) cancelAnimationFrame(scheduled)
    }
  }, [])

  useEffect(() => stopAnimation, [])

  const stateClass = `${on ? 'lamp--on' : 'lamp--off'}${dragging ? ' lamp--dragging' : ''}${armed ? ' lamp--armed' : ''}`

  return (
    <>
      <div ref={spillRef} className={`lamp-spill${on ? ' lamp-spill--on' : ''}`} aria-hidden="true" />
      <div ref={rootRef} className={`lamp ${stateClass}`}>
        <svg className="lamp__body" viewBox="0 0 132 124" width="132" height="124" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="lamp-cone" x1="0" y1="0" x2="0" y2="1">
              <stop className="lamp__glow-stop" offset="0" stopOpacity="0.55" />
              <stop className="lamp__glow-stop" offset="1" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="lamp-shade" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#2b3742" />
              <stop offset="0.45" stopColor="#4a5a68" />
              <stop offset="1" stopColor="#222c35" />
            </linearGradient>
            <radialGradient id="lamp-bulb-on" cx="0.45" cy="0.4" r="0.65">
              <stop offset="0" stopColor="#fffbe6" />
              <stop offset="0.55" stopColor="#ffe08a" />
              <stop offset="1" stopColor="#ffbf3d" />
            </radialGradient>
          </defs>

          {/* light cone (lamp on only) */}
          <polygon className="lamp__cone" points="30,95 102,95 132,124 0,124" fill="url(#lamp-cone)" />

          {/* ceiling canopy + cable */}
          <rect className="lamp__metal" x="44" y="0" width="44" height="6" rx="2" />
          <rect className="lamp__metal" x="60" y="6" width="12" height="5" rx="1.5" />
          <line className="lamp__cable" x1="66" y1="11" x2="66" y2="50" />
          <rect className="lamp__metal" x="61" y="48" width="10" height="9" rx="2" />

          {/* dome shade */}
          <path className="lamp__shade" d="M26 93 C26 67 44 55 66 55 C88 55 106 67 106 93 Z" fill="url(#lamp-shade)" />
          <path className="lamp__shade-highlight" d="M38 84 C40 70 50 62 62 60" />
          <ellipse className="lamp__rim" cx="66" cy="93" rx="40" ry="4.5" />

          {/* socket + bulb */}
          <rect className="lamp__metal" x="60" y="92" width="12" height="5" rx="1" />
          <circle ref={bulbRef} className="lamp__bulb" cx="66" cy="104" r="9.5" />
          <path className="lamp__filament" d="M62 104 q2 -4 4 0 q2 4 4 0" />
        </svg>

        <span className="lamp__cord" aria-hidden="true" />
        <button
          type="button"
          className="lamp__handle"
          aria-label="Đèn phòng lab: bật cho giao diện sáng, tắt cho giao diện tối"
          aria-pressed={on}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => endDrag(e, false)}
          onPointerCancel={(e) => endDrag(e, true)}
          onClick={onClick}
          onKeyDown={onKeyDown}
        >
          <span className="lamp__bead" aria-hidden="true" />
        </button>

        <div className="visually-hidden" role="status" aria-live="polite">
          {announcement}
        </div>
      </div>
    </>
  )
}
