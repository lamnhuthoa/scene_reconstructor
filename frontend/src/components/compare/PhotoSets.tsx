import { ReactNode, useState } from 'react'
import { Link } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { countOf, sceneName } from '../../lib/format'
import { useSnapshot } from '../../lib/snapshots'
import { getFileUrl } from '../../services/api'
import { JobSummary } from '../../types'
import { PlusIcon } from '../icons'
import { AnyJob, buildLabel, compareLink, jobLine, JobPicture, RebuildDialog, useRebuildable } from '../job'
import { Dialog, PictureTile, tileFacts } from '../ui'
import { namesOf, PhotoSet } from './sides'

const SHOWN = {
  5: 'lg:[&>:nth-child(n+6)]:hidden',
  4: 'lg:[&>:nth-child(n+4)]:hidden xl:[&>:nth-child(4)]:!block',
}

/** From 1024 px one even row, with as many as there is room for. All of them on smaller screens. */
export function TileRow({ most, children }: { most: keyof typeof SHOWN; children: ReactNode }) {
  return (
    <ul
      className={`grid min-h-0 flex-1 grid-cols-2 gap-x-3 gap-y-4 px-pad pb-4 pt-1 sm:[&:has(>:nth-child(5))]:grid-cols-3 lg:auto-cols-fr lg:grid-flow-col lg:!grid-cols-none lg:pb-3 [&>li]:min-h-0 [&>li]:min-w-0 ${SHOWN[most]}`}
    >
      {children}
    </ul>
  )
}

export function setLink(set: PhotoSet): string {
  // The two newest ones, the older one first.
  const [a, b] = set.slice(-2)
  return b ? compareLink(a, b) : `/compare?a=${encodeURIComponent(a.job_id)}`
}

const pictureOf = (set: PhotoSet) => {
  const thumbnail = set.find((job) => job.thumbnail)?.thumbnail
  return thumbnail ? getFileUrl(thumbnail) : null
}

/** One set of photos: its first photo, and which engines made a scene of it. */
export function SetTile({ set }: { set: PhotoSet }) {
  const { health } = useBackend()
  const several = set.length > 1
  return (
    <li>
      <PictureTile
        fill
        src={pictureOf(set)}
        name={sceneName(set[0].original_filename)}
        to={setLink(set)}
        status={<span className="shrink-0 text-meta text-ink-2">{count(set)}</span>}
        facts={several ? namesOf(set, health) : `Only ${namesOf(set, health)} so far`}
        className="max-lg:[&>:first-child]:aspect-[16/10]"
      />
    </li>
  )
}

const count = (set: PhotoSet) => countOf(set.length, 'scene')

/** Every set of photos, for when the row has no room for all of them. */
export function AllSets({ sets, onClose }: { sets: PhotoSet[]; onClose: () => void }) {
  const { health } = useBackend()
  return (
    <Dialog open onClose={onClose} title="Choose photos to compare" description="Those with several scenes come first.">
      <ul>
        {sets.map((set) => (
          <li key={set[0].job_id} className="border-t first:border-t-0">
            <Link
              to={setLink(set)}
              className="flex min-h-[76px] items-center gap-3 px-pad py-2 transition-colors hover:bg-tint focus-visible:-outline-offset-4"
            >
              <JobPicture job={set[0]} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{sceneName(set[0].original_filename)}</span>
                <span className="block break-words text-meta text-ink-2">{namesOf(set, health)}</span>
              </span>
              <span className="shrink-0 text-meta text-ink-2">{count(set)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}

/** One scene as the partner of another one. */
export function PartnerTile({ job, to, same }: { job: JobSummary; to: string; same: boolean }) {
  const { health } = useBackend()
  // Scenes of the same photos have the same first photo.
  const kept = useSnapshot(job.job_id)
  return (
    <li>
      <PictureTile
        fill
        src={kept?.url ?? (job.thumbnail && getFileUrl(job.thumbnail))}
        name={(same && buildLabel(job, health)) || sceneName(job.original_filename)}
        to={to}
        facts={same ? tileFacts(job) : jobLine(job, health)}
        className={`max-lg:[&>:first-child]:aspect-[16/10] ${kept ? '[&_img]:!object-contain [&_img]:p-[4%]' : ''}`}
      />
    </li>
  )
}

const ADD =
  'corner-lg flex h-full min-h-[112px] w-full flex-col items-center justify-center gap-2 bg-tint px-3 text-center font-semibold transition-colors enabled:hover:bg-tint-2 disabled:cursor-not-allowed disabled:opacity-60'

/** Fills the rest of its row on smaller screens. */
const LAST = 'max-lg:odd:col-span-2'

/** The last tile: the same photos with another engine. Nothing for people who may not build. */
export function AddBuildTile({ job }: { job: AnyJob }) {
  const { offered, possible, reason } = useRebuildable(job)
  const [open, setOpen] = useState(false)
  if (!offered) return null
  return (
    <li className={LAST}>
      <button type="button" aria-haspopup="dialog" disabled={!possible} onClick={() => setOpen(true)} className={ADD}>
        <PlusIcon className="h-6 w-6" />
        Build these photos with another engine
        {reason && <span className="text-meta font-normal text-ink-2">{reason}</span>}
      </button>
      <RebuildDialog job={job} open={open} onClose={() => setOpen(false)} pickEngine />
    </li>
  )
}

/** The last tile, when there are only a few others. */
export function AddPhotosTile() {
  return (
    <li className={LAST}>
      <Link to="/upload" className={`${ADD} hover:bg-tint-2`}>
        <PlusIcon className="h-6 w-6" />
        Build a new scene
      </Link>
    </li>
  )
}
