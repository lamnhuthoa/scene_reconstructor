import { ReactNode, useEffect } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useBackend } from '../hooks/useBackend'
import { getLocalPort } from '../services/backend'
import { Logo } from './icons'

export const REPO_URL = 'https://github.com/lamnhuthoa/scene_reconstructor'
export const SETUP_URL = `${REPO_URL}/blob/master/docs/setup.md`

const NAV = [
  { to: '/demo', label: 'Demo' },
  { to: '/upload', label: 'Upload' },
  { to: '/jobs', label: 'Scenes' },
]

const TITLES: Record<string, string> = {
  demo: 'Demo scene',
  upload: 'Upload photos',
  jobs: 'Scenes',
  processing: 'Job progress',
  view: 'Scene',
}

/** Shown while a published copy of the app uses the visitor's own computer. */
function LocalConnection() {
  const { state, disconnectLocal } = useBackend()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const port = getLocalPort()

  function disconnect() {
    // Those pages show a job of the computer that is about to be disconnected.
    if (/^\/(view|processing)\//.test(pathname)) navigate('/jobs')
    disconnectLocal()
  }

  if (port === null || state === 'checking' || state === 'offline') return null
  return (
    <p className="mb-3">
      Connected to your computer on port {port}.{' '}
      <button type="button" onClick={disconnect} className="font-medium text-jade underline underline-offset-4">
        Disconnect
      </button>
    </p>
  )
}

export default function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()

  useEffect(() => {
    const title = TITLES[pathname.split('/')[1]]
    document.title = title ? `${title} | Scene Reconstructor` : 'Scene Reconstructor'
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#content"
        className="sr-only rounded-lg bg-white px-4 py-2 focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-20"
      >
        Skip to content
      </a>
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" aria-label="Scene Reconstructor, home" className="flex items-center gap-2.5 rounded-lg">
            <Logo />
            <span className="hidden font-semibold sm:inline">Scene Reconstructor</span>
          </Link>
          <nav aria-label="Main" className="flex items-center gap-1">
            {NAV.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `flex min-h-11 items-center rounded-lg px-3 text-sm font-medium transition-colors sm:px-4 ${
                    isActive ? 'bg-jade-tint text-jade-dark' : 'text-ink-soft hover:text-ink'
                  }`
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main id="content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 sm:py-12">
        {children}
      </main>
      <footer className="border-t border-line px-4 py-6 text-center text-sm text-ink-soft">
        <LocalConnection />
        Built with COLMAP, NVIDIA 3DGRUT and GaussianSplats3D.{' '}
        <a href={REPO_URL} className="font-medium text-jade underline underline-offset-4">
          Source code
        </a>
      </footer>
    </div>
  )
}
