import { useCallback, useSyncExternalStore } from 'react'

/** Whether a media query matches, kept up to date. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', onChange)
      return () => media.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}

/** From 640 px: a rail instead of a tab bar. */
export const useWide = () => useMedia('(min-width: 640px)')
/** From 1024 px: docked regions, and the page itself does not scroll. */
export const useDesktop = () => useMedia('(min-width: 1024px)')
