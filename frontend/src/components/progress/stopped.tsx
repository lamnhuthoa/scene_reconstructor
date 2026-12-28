import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { countOf } from '../../lib/format'
import { BuildAgain, DeleteJob, RebuildDialog, useRebuildable } from '../job'
import { COMPUTER_WORDS } from '../shell/computer'
import { ButtonLink, CodeBlock, CopyButton, DockedAction, Panel } from '../ui'
import { Problem, Tip } from './problem'
import { Build } from './useBuild'

/** The whole reason, as the server sent it. */
export function ReasonPanel({ problem, message }: { problem: Problem; message: string }) {
  const { reason, output, folder } = problem
  return (
    <Panel title="What went wrong" area="reason" scroll action={<CopyButton text={message} variant="word" edge="end" />}>
      <div className="flex flex-col gap-3 px-pad pb-5">
        <p className={`whitespace-pre-line break-words ${reason.length > 500 ? 'gap-10 lg:columns-2' : 'max-w-3xl'}`}>
          {reason || 'The server gave no reason.'}
        </p>
        {output && <CodeBlock code={output} label="Last lines of the program" copy={false} wrap />}
        {folder && (
          <div className="corner flex items-center gap-3 bg-well py-1 pl-3 pr-1 text-meta">
            <p className="min-w-0 flex-1 break-words">
              <span className="text-ink-2">Its files so far:</span> {folder}
            </p>
            <CopyButton text={folder} variant="word" />
          </div>
        )}
      </div>
    </Panel>
  )
}

export function TipsPanel({ title, tips }: { title: string; tips: Tip[] }) {
  return (
    <Panel title={title} half>
      <ul className="flex flex-1 flex-col pb-1">
        {tips.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex flex-1 items-center gap-3.5 border-t px-pad py-2 first:border-t-0 lg:max-h-24 tight:py-1">
            <Icon className="h-6 w-6 text-ink-2" />
            <p className="min-w-0 text-meta text-ink-2">
              <span className="block text-base font-semibold text-ink">{title}</span>
              {text}
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

/** The ways on from a build that failed or was cancelled. What helps most is the action of the page. */
export function AgainPanels({ build, photosFirst }: { build: Build; photosFirst: boolean }) {
  const navigate = useNavigate()
  const { state } = useBackend()
  const { offered, possible, reason } = useRebuildable(build.job)
  const [open, setOpen] = useState(false)
  const { job, onePhoto, photos, status, id } = build
  const upload = onePhoto ? '/upload?mode=one' : '/upload'
  const other = onePhoto ? 'Add another photo' : 'Add other photos'
  const failed = status === 'failed'
  const again = offered && possible && !photosFirst
  const blocked = state !== 'ready'
  const same = photos > 1 ? `The same ${countOf(photos, 'photo')}` : onePhoto ? 'The same photo' : 'The same photos'

  if (!build.manages) return null
  return (
    <>
      <Panel title="What next" area="end" half>
        <div className="flex flex-1 flex-col justify-between gap-3 px-pad pb-5 short:pb-4">
          <p className="text-ink-2">
            {(!blocked && reason) || 'The photos are still on your computer.'}
          </p>
          <div className="grid grid-cols-2 gap-2 [&>:not(dialog)]:!px-2">
            {again ? <ButtonLink to={upload}>{other}</ButtonLink> : job && <BuildAgain job={job} />}
            {failed ? (
              <DeleteJob job={job ? { ...job, status } : { job_id: id, status }} onDeleted={() => void navigate('/jobs')} />
            ) : (
              <ButtonLink to="/jobs">See your scenes</ButtonLink>
            )}
          </div>
        </div>
      </Panel>
      {again && job ? (
        <DockedAction place="cell" area="action" facts={`${same}, other settings if you like`} onClick={() => setOpen(true)}>
          Build again
        </DockedAction>
      ) : blocked ? (
        <DockedAction place="cell" area="action" variant="dark" to="/computer" facts={reason ?? COMPUTER_WORDS[state].said}>
          See your computer
        </DockedAction>
      ) : (
        <DockedAction
          place="cell"
          area="action"
          to={upload}
          facts={onePhoto ? 'One object, all of it in the photo' : '20 to 60 sharp ones, from all sides'}
        >
          {other}
        </DockedAction>
      )}
      {job && <RebuildDialog job={job} open={open} onClose={() => setOpen(false)} />}
    </>
  )
}
