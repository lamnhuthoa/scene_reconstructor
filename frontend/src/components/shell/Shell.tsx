import { ReactNode, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { BackendState, useBackend } from '../../hooks/useBackend'
import { useDesktop, useWide } from '../../hooks/useMedia'
import { MAKER, MAKER_URL, REPO_URL } from '../../lib/links'
import { LiveStrip } from './BuildStatus'
import { COMPUTER_WORDS } from './computer'
import { Rail, TabBar } from './Navigation'
import { PageProvider, usePageInfo } from './page'
import TopBar from './TopBar'

const NAME = 'Scene Reconstructor'

/** Says it when the computer is connected or gone. For people who do not see the top bar change. */
function ComputerNews() {
  const { state } = useBackend()
  const before = useRef<BackendState>('checking')
  const focused = useRef<Element | null>(null)
  const [news, setNews] = useState('')

  useEffect(() => {
    const remember = (event: FocusEvent) => {
      focused.current = event.target as Element
    }
    document.addEventListener('focusin', remember)
    return () => document.removeEventListener('focusin', remember)
  }, [])

  useEffect(() => {
    // The first answer is not news: the page itself says it.
    if (before.current !== 'checking' && before.current !== state) setNews(COMPUTER_WORDS[state].said)
    before.current = state
    // The form or the button that led here is gone, and the focus with it.
    if (focused.current && !focused.current.isConnected && document.activeElement === document.body) {
      document.getElementById('content')?.focus({ preventScroll: true })
    }
  }, [state])

  return (
    <p role="status" className="sr-only">
      {news}
    </p>
  )
}

/** Who made the app, with what, and where to find it. */
function Credits() {
  const link = 'underline decoration-strong underline-offset-[3px] hover:text-key hover:decoration-current'
  return (
    <>
      Designed and built by{' '}
      <a href={MAKER_URL} target="_blank" rel="noreferrer" className={`${link} font-semibold text-ink`}>
        {MAKER}
      </a>{' '}
      with COLMAP, NVIDIA 3DGRUT and GaussianSplats3D.{' '}
      <a href={REPO_URL} target="_blank" rel="noreferrer" className={link}>
        Source code
      </a>
    </>
  )
}

/** The bars around every page. */
function Frame({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const { title, tab = title, hint } = usePageInfo()
  const wide = useWide()
  const desktop = useDesktop()
  const main = useRef<HTMLElement>(null)
  const place = useRef(pathname)

  useEffect(() => {
    document.title = tab ? `${tab} | ${NAME}` : NAME
  }, [tab])

  useEffect(() => {
    if (place.current === pathname) return
    place.current = pathname
    window.scrollTo(0, 0)
    main.current?.scrollTo?.(0, 0)
    // A keyboard or a screen reader goes on in the new page, unless that page chose a place itself.
    if (!main.current?.contains(document.activeElement)) main.current?.focus({ preventScroll: true })
  }, [pathname])

  return (
    <div className="flex min-h-dvh flex-col pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] sm:grid sm:grid-cols-[var(--rail)_minmax(0,1fr)] sm:grid-rows-[var(--bar)_minmax(0,1fr)_auto] lg:h-dvh lg:min-h-[560px]">
      <a
        href="#content"
        className="corner absolute left-2 top-1.5 z-30 -translate-y-16 bg-dark px-4 py-3 font-semibold text-on-dark focus:translate-y-0"
      >
        Skip to the content
      </a>
      <TopBar />
      {wide && <Rail />}
      <main
        id="content"
        ref={main}
        tabIndex={-1}
        className="shell-main relative flex min-w-0 flex-1 flex-col outline-none sm:shadow-[-1px_0_0_var(--line)] lg:min-h-0 lg:overflow-y-auto"
      >
        {children}
        {/* Where there is no foot, the first page ends with it. */}
        {!desktop && pathname === '/' && (
          <p className="border-t px-pad py-4 text-center text-meta leading-6 text-ink-2">
            <Credits />
          </p>
        )}
      </main>
      <ComputerNews />
      {!desktop && (
        <div className="sticky bottom-0 z-20 sm:col-start-2 sm:shadow-[-1px_0_0_var(--line)] low:static">
          <LiveStrip />
          {!wide && <TabBar />}
        </div>
      )}
      {desktop && (
        <footer className="col-span-2 flex h-[var(--foot)] items-center justify-between gap-6 whitespace-nowrap border-t px-pad text-meta text-ink-2">
          <p className="min-w-0 truncate">{hint}</p>
          <p>
            <Credits />
          </p>
        </footer>
      )}
    </div>
  )
}

export default function Shell({ children }: { children: ReactNode }) {
  return (
    <PageProvider>
      <Frame>{children}</Frame>
    </PageProvider>
  )
}
