import { useEffect, useRef, useState } from 'react'

/** Seconds until the finished scene opens by itself. */
export const OPENS_AFTER = 20
/** Whoever did something this short ago is here and reads. */
const HERE = 60_000

const SIGNS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const

/**
 * Opens a finished scene for somebody who left the page open and looks at it later. It never takes
 * people away: any sign of them, now or in the last minute, stops it, and so does `stay`. The time
 * only runs while the page can be seen.
 */
export function useOpening(finished: boolean, open: () => void) {
  const [left, setLeft] = useState<number | null>(null)
  const seen = useRef(-Infinity)
  const go = useRef(open)
  useEffect(() => {
    go.current = open
  })

  useEffect(() => {
    let place = ''
    const sign = (event: Event) => {
      if (event.type === 'pointermove') {
        // A browser also sends this one when only the page moved under the pointer.
        const { screenX, screenY } = event as PointerEvent
        const before = place
        place = `${screenX} ${screenY}`
        if (!before || before === place) return
      }
      seen.current = performance.now()
      setLeft(null)
    }
    for (const name of SIGNS) window.addEventListener(name, sign, { capture: true, passive: true })
    return () => {
      for (const name of SIGNS) window.removeEventListener(name, sign, { capture: true })
    }
  }, [])

  useEffect(() => {
    if (finished && performance.now() - seen.current > HERE) setLeft(OPENS_AFTER)
  }, [finished])

  const waiting = left !== null
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => {
      if (!document.hidden) setLeft((seconds) => seconds && seconds - 1)
    }, 1000)
    return () => clearInterval(timer)
  }, [waiting])

  useEffect(() => {
    if (left === 0) go.current()
  }, [left])

  return { left, stay: () => setLeft(null) }
}
