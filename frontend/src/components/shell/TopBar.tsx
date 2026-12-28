import { Link } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { useDesktop, useWide } from '../../hooks/useMedia'
import { useTheme } from '../../hooks/useTheme'
import { Mark, Wordmark } from '../brand'
import { BackIcon, ComputerIcon, MoonIcon, SunIcon } from '../icons'
import { IconButton } from '../ui/button'
import { JobPill } from './BuildStatus'
import { COMPUTER_WORDS } from './computer'
import ComputerSign from './ComputerSign'
import { usePageInfo } from './page'

function ThemeSwitch() {
  const { theme, setChoice } = useTheme()
  const other = theme === 'dark' ? 'light' : 'dark'
  return (
    <IconButton
      label={`Use the ${other} theme`}
      icon={theme === 'dark' ? SunIcon : MoonIcon}
      edge="end"
      onClick={() => setChoice(other)}
      className="hover:!bg-tint-2"
    />
  )
}

function ComputerPill({ wide }: { wide: boolean }) {
  const { state } = useBackend()
  const { long, said } = COMPUTER_WORDS[state]
  if (!wide) {
    return (
      <Link to="/computer" aria-label={said} className="flex h-11 min-w-11 shrink-0 items-center justify-end gap-0.5">
        <ComputerIcon className={`h-6 w-6 ${state === 'offline' ? '-mr-[3px]' : ''}`} />
        <ComputerSign state={state} edge="end" />
      </Link>
    )
  }
  return (
    <Link
      to="/computer"
      className="corner flex h-11 shrink-0 items-center gap-2 whitespace-nowrap px-2 text-meta font-medium transition-colors hover:bg-tint-2 lg:h-9"
    >
      <ComputerIcon />
      <span>
        {state !== 'ready' && <span className="sr-only">Your computer: </span>}
        {long}
      </span>
      <ComputerSign state={state} />
    </Link>
  )
}

/** Mark and name, the title of the page, and what the computer is doing. */
export default function TopBar() {
  const { title, back } = usePageInfo()
  const wide = useWide()
  const desktop = useDesktop()

  return (
    <header className="sticky top-0 z-20 col-span-2 flex h-[var(--bar)] items-center border-b bg-desk pr-pad low:static">
      {(wide || !title) && (
        <Link
          to="/"
          aria-label="Scene Reconstructor, home"
          className="flex h-11 shrink-0 items-center focus-visible:-outline-offset-2 max-sm:gap-2.5 max-sm:pl-pad"
        >
          <span className="grid place-items-center sm:w-[var(--rail)]">
            <Mark size={28} />
          </span>
          {/* From 640 to 767 px there is only room for the title. */}
          <span className={`flex sm:pl-pad ${title ? 'max-md:hidden' : ''}`}>
            <Wordmark />
          </span>
        </Link>
      )}
      {title && (
        <div className="flex min-w-0 flex-1 items-center max-md:pl-pad md:ml-4 md:h-5 md:border-l md:border-strong md:pl-4">
          {back && (
            <Link
              to={back.to}
              aria-label={back.label}
              title={back.label}
              className="corner -ml-3 grid h-11 w-11 shrink-0 place-items-center transition-colors hover:bg-tint-2 sm:-ml-2.5 lg:h-9 lg:w-9"
            >
              <BackIcon />
            </Link>
          )}
          <h1 title={title} className="min-w-0 truncate text-title">
            {title}
          </h1>
        </div>
      )}
      {/* The title gives way first, because it has the whole page to say the same. */}
      <div className="ml-auto flex shrink-0 items-center gap-3 pl-4">
        {desktop && <JobPill />}
        <ComputerPill wide={wide} />
        {wide && <ThemeSwitch />}
      </div>
    </header>
  )
}
