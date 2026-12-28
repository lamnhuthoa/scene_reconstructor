import { useSyncExternalStore } from 'react'
import { local } from '../lib/storage'

export type Theme = 'light' | 'dark'
export type ThemeChoice = 'system' | Theme

/** index.html reads the same entry before the first paint. */
export const THEME_STORAGE = 'scene-reconstructor.theme'
/** The colour of the bars, for the browser's own bars around the page. */
const BAR_COLOUR: Record<Theme, string> = { light: '#dde7e4', dark: '#000000' }

const system = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

function getChoice(): ThemeChoice {
  const saved = local.read(THEME_STORAGE)
  return saved === 'light' || saved === 'system' ? saved : 'dark'
}

function getTheme(): Theme {
  const choice = getChoice()
  if (choice !== 'system') return choice
  return system.matches ? 'dark' : 'light'
}

function apply() {
  const theme = getTheme()
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOUR[theme])
  listeners.forEach((listener) => listener())
}

function setChoice(choice: ThemeChoice) {
  if (choice === 'dark') local.remove(THEME_STORAGE)
  else local.write(THEME_STORAGE, choice)
  apply()
}

system.addEventListener('change', apply)
// Another tab changed it.
window.addEventListener('storage', (event) => {
  if (event.key === THEME_STORAGE || event.key === null) apply()
})
apply()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The app is dark until the person chooses light, or to follow the system. */
export function useTheme() {
  const choice = useSyncExternalStore(subscribe, getChoice)
  const theme = useSyncExternalStore(subscribe, getTheme)
  return { choice, theme, setChoice }
}
