import { Link, useLocation } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import {
  ComputerFilledIcon,
  ComputerIcon,
  CreateFilledIcon,
  CreateIcon,
  EnginesFilledIcon,
  EnginesIcon,
  HomeFilledIcon,
  HomeIcon,
  IconType,
  ScenesFilledIcon,
  ScenesIcon,
  ViewerFilledIcon,
  ViewerIcon,
} from '../icons'
import { COMPUTER_WORDS } from './computer'

interface Place {
  to: string
  name: string
  icon: IconType
  /** While it is the current place. */
  filled: IconType
  /** First parts of the addresses that belong to it. */
  parts: string[]
}

const HOME: Place = { to: '/', name: 'Home', icon: HomeIcon, filled: HomeFilledIcon, parts: [''] }
const CREATE: Place = { to: '/upload', name: 'Create', icon: CreateIcon, filled: CreateFilledIcon, parts: ['upload'] }
const SCENES: Place = {
  to: '/jobs',
  name: 'Scenes',
  icon: ScenesIcon,
  filled: ScenesFilledIcon,
  parts: ['jobs', 'processing', 'view', 'compare'],
}
const ENGINES: Place = { to: '/engines', name: 'Engines', icon: EnginesIcon, filled: EnginesFilledIcon, parts: ['engines'] }
const VIEWER: Place = { to: '/demo', name: 'Viewer', icon: ViewerIcon, filled: ViewerFilledIcon, parts: ['demo'] }
const COMPUTER: Place = {
  to: '/computer',
  name: 'Computer',
  icon: ComputerIcon,
  filled: ComputerFilledIcon,
  parts: ['computer'],
}

function useCurrent() {
  const part = useLocation().pathname.split('/')[1]
  return (place: Place) => place.parts.includes(part)
}

/** Square and edge to edge: a place is a cell of the bar, not a button on it. */
const KEY =
  'flex flex-col items-center justify-center text-center transition-colors focus-visible:-outline-offset-4'

function look(current: boolean, main: boolean) {
  if (current) return 'bg-panel font-semibold text-ink'
  return main
    ? 'bg-key font-semibold text-on-key hover:bg-key-hi focus-visible:outline-on-key'
    : 'font-medium text-ink-2 hover:bg-tint-2 hover:text-ink'
}

/** From 640 px: the places of the app at the left edge. The icons share an axis with the mark above. */
export function Rail() {
  const isCurrent = useCurrent()
  const { state } = useBackend()
  const item = (place: Place, word?: string) => {
    const current = isCurrent(place)
    const Icon = current ? place.filled : place.icon
    return (
      <Link
        key={place.to}
        to={place.to}
        aria-current={current ? 'page' : undefined}
        className={`${KEY} ${word ? 'h-[4.75rem]' : 'h-[4.25rem]'} shrink-0 gap-1.5 text-meta leading-4 ${look(current, place === CREATE && state === 'ready')}`}
      >
        <Icon className="h-[22px] w-[22px]" />
        <span>
          {place.name}
          {word && <span className="block font-normal text-ink-2">{word}</span>}
        </span>
      </Link>
    )
  }
  return (
    <nav
      aria-label="Main"
      // Both rows beside it: the strip with the running build must not make the page longer.
      className="sticky top-[var(--bar)] row-span-2 flex h-[calc(100dvh-var(--bar))] flex-col overflow-y-auto lg:static lg:row-span-1 lg:h-auto low:static low:h-auto"
    >
      {[HOME, CREATE, SCENES, ENGINES, VIEWER].map((place) => item(place))}
      <span className="mt-auto" />
      {item(COMPUTER, COMPUTER_WORDS[state].short)}
    </nav>
  )
}

/** Five words share the width of a phone, so there is a limit for how large they get with larger text. */
const TAB_TEXT = 'text-[length:min(0.8125rem,4.4vw)] leading-[min(1rem,1.25em)]'

/** Under 640 px: the same places at the bottom, with Create in the middle. */
export function TabBar() {
  const isCurrent = useCurrent()
  const { state } = useBackend()
  return (
    <nav aria-label="Main" className="flex h-[var(--tabs)] border-t bg-desk">
      {[HOME, SCENES, CREATE, ENGINES, VIEWER].map((place) => {
        const current = isCurrent(place)
        const Icon = current ? place.filled : place.icon
        return (
          <Link
            key={place.to}
            to={place.to}
            aria-current={current ? 'page' : undefined}
            className={`${KEY} ${TAB_TEXT} min-w-0 flex-1 basis-0 gap-1 pb-[env(safe-area-inset-bottom)] ${look(current, place === CREATE && state === 'ready')}`}
          >
            <Icon className="h-[22px] w-[22px]" />
            {place.name}
          </Link>
        )
      })}
    </nav>
  )
}
