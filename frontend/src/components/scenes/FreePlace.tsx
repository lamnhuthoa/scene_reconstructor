import { ReactNode, useState } from 'react'
import { Link } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { JobSummary } from '../../types'
import { AlertIcon, CreateIcon, EnginesIcon, IconType } from '../icons'
import { photoCount, RebuildDialog, useRebuildable } from '../job'
import { TickRing } from '../ui'

const LOOK = 'corner-lg flex h-full min-h-[78px] w-full flex-col items-center justify-center bg-tint px-4 py-3 text-center'
const OPENS = `${LOOK} transition-colors hover:bg-tint-2`

function Words({ icon: Icon, title, children }: { icon: IconType; title: string; children?: ReactNode }) {
  return (
    <>
      <Icon className="mb-1.5 h-6 w-6 max-sm:hidden" />
      <span className="font-semibold">{title}</span>
      {children && <span className="text-meta text-ink-2">{children}</span>}
    </>
  )
}

/** Fills the free places at the end of the library with the way to the next scene. */
export default function FreePlace({ again }: { again?: JobSummary }) {
  const { state } = useBackend()
  const [open, setOpen] = useState(false)
  const { possible } = useRebuildable(again)

  if (state === 'starting') {
    return (
      <span className={LOOK}>
        <Words icon={TickRing} title="Your computer is starting">
          Then you can build another scene
        </Words>
      </span>
    )
  }
  if (state !== 'ready') {
    return (
      <Link to="/computer" className={OPENS}>
        <Words icon={AlertIcon} title="Your computer cannot build now">
          See what is missing
        </Words>
      </Link>
    )
  }
  if (again && possible) {
    const photos = photoCount(again)
    return (
      <>
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={OPENS}>
          <Words icon={EnginesIcon} title="Try another engine">
            {photos === 1 ? 'With the same photo' : `With the same ${photos || ''} photos`}
          </Words>
        </button>
        <RebuildDialog job={again} pickEngine open={open} onClose={() => setOpen(false)} />
      </>
    )
  }
  return (
    <Link to="/upload" className={OPENS}>
      <Words icon={CreateIcon} title="Build another scene">
        From many photos, or from one
      </Words>
    </Link>
  )
}
