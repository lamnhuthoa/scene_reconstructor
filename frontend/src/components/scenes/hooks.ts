import { RefObject, useEffect, useLayoutEffect, useState } from 'react'
import { useDesktop, useMedia, useWide } from '../../hooks/useMedia'
import { getFileUrl } from '../../services/api'
import { JobSummary } from '../../types'

/** The height that an element gives to what is in it. Null until it is known, and where nothing is drawn. */
export function useHeight(ref: RefObject<HTMLElement | null>): number | null {
  const [height, setHeight] = useState<number | null>(null)
  useLayoutEffect(() => {
    const { current } = ref
    if (!current || !('ResizeObserver' in window)) return
    // Before the first paint, so that nothing jumps.
    const read = () => setHeight(current.clientHeight)
    read()
    const observer = new ResizeObserver(read)
    observer.observe(current)
    return () => observer.disconnect()
  }, [ref])
  return height
}

/** The first photo of a job, and what to call when its file cannot be shown. */
export function usePhoto(job: JobSummary): [url: string | null, onError: () => void] {
  const [broken, setBroken] = useState<string | null>(null)
  const { thumbnail } = job
  return [thumbnail && thumbnail !== broken ? getFileUrl(thumbnail) : null, () => setBroken(thumbnail)]
}

/** How many tiles stand beside each other. On phones they are rows. */
export function useColumns(): number {
  const wide = useWide()
  const tablet = useMedia('(min-width: 760px)')
  const desktop = useDesktop()
  const laptop = useMedia('(min-width: 1180px)')
  const large = useMedia('(min-width: 1600px)')
  if (desktop) return large ? 4 : laptop ? 3 : 2
  return tablet ? 3 : wide ? 2 : 1
}

const GAP = 12
/** Name, status and two lines of facts under a picture. */
const CAPTION = 74
/** The shape of a picture that the rows come closest to. */
const SHAPE = 1.6

/** One of the shared sizes in index.css. */
function shared(name: string, usual: number): number {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || usual
}

function fittingRows(columns: number): number {
  const pad = 2 * shared('--pad', 20)
  const width = window.innerWidth - shared('--rail', 76) - shared('--side', 340) - pad
  const height = window.innerHeight - shared('--bar', 52) - shared('--foot', 32) - shared('--tool', 56) - pad
  const picture = (width - (columns - 1) * GAP) / columns / SHAPE
  return Math.max(1, Math.round((height + GAP) / (picture + CAPTION + GAP)))
}

/** How many whole rows of tiles the window has room for, from 1024 px. */
export function useRows(columns: number): number {
  const [rows, setRows] = useState(() => fittingRows(columns))
  useLayoutEffect(() => {
    const read = () => setRows(fittingRows(columns))
    read()
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [columns])
  return rows
}

/**
 * Whether the words in a box do not fit into one line of the bar around it. `words` is what it
 * holds, so that a change is measured again. The box itself always stays, the words only when they fit.
 */
export function useWraps(box: RefObject<HTMLElement | null>, words: string): boolean {
  const [width, setWidth] = useState(0)
  const [fonts, setFonts] = useState(0)
  const [last, setLast] = useState({ key: '', wraps: false })
  const key = `${width} ${fonts} ${words}`

  useEffect(() => {
    const bar = box.current?.parentElement
    if (!bar || !('ResizeObserver' in window)) return
    const observer = new ResizeObserver(() => setWidth(bar.clientWidth))
    observer.observe(bar)
    // The letters of the system, which stand there first, are wider than those of the app.
    const again = () => setFonts((count) => count + 1)
    document.fonts.addEventListener('loadingdone', again)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', again)
    }
  }, [box])

  useLayoutEffect(() => {
    // Measured while the words are there, which is every time that the key is new.
    const cells = box.current?.firstElementChild?.children
    if (last.key === key || !cells) return
    const tops = [...cells].map((cell) => (cell as HTMLElement).offsetTop)
    setLast({ key, wraps: new Set(tops).size > 1 })
  }, [box, key, last.key])
  return last.key === key && last.wraps
}
