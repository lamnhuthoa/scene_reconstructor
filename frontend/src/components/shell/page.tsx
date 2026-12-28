import { createContext, ReactNode, useContext, useLayoutEffect, useMemo, useState } from 'react'

export interface PageInfo {
  /** The `h1` in the top bar. Without it the page brings its own `h1`, as Home does. */
  title?: string
  /** Only for the tab of the browser, where a page that brings its own `h1` needs a name too. */
  tab?: string
  /** Shows a back button before the title, for a page that belongs to another one. */
  back?: { to: string; label: string }
  /** One hint for the status bar. It is seen only from 1024 px, so it must not be needed. */
  hint?: string
}

const NONE: PageInfo = {}

const PageContext = createContext<{ page: PageInfo; setPage: (page: PageInfo) => void }>({
  page: NONE,
  setPage: () => undefined,
})

export function PageProvider({ children }: { children: ReactNode }) {
  const [page, setPage] = useState(NONE)
  const value = useMemo(() => ({ page, setPage }), [page])
  return <PageContext.Provider value={value}>{children}</PageContext.Provider>
}

/** What the page on screen told the shell. */
export function usePageInfo(): PageInfo {
  return useContext(PageContext).page
}

/** Tell the shell the title, the way back and the hint of this page. */
export function usePage({ title, tab, back, hint }: PageInfo) {
  const { setPage } = useContext(PageContext)
  const to = back?.to
  const label = back?.label
  useLayoutEffect(() => {
    setPage({ title, tab, hint, back: to && label ? { to, label } : undefined })
  }, [setPage, title, tab, hint, to, label])
  useLayoutEffect(() => () => setPage(NONE), [setPage])
}
