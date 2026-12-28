import { useEffect, useState } from 'react'
import { useBackend } from '../../hooks/useBackend'
import { useJobs } from '../../hooks/useJobs'
import { sceneName } from '../../lib/format'
import { getViserLog } from '../../services/api'
import { buildLabel } from '../job'
import { Button, Dialog, ErrorNote, Panel, StateTag, TickRing } from '../ui'
import { Viser, viserMissing } from './viser'

const LOG_MS = 2000

/** What viser wrote, as it comes. */
function ViserLog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [log, setLog] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    let active = true
    const pull = () => {
      if (document.hidden) return
      getViserLog(200)
        .then((answer) => active && setLog(answer.log))
        .catch(() => active && setLog((before) => before ?? ''))
    }
    pull()
    const timer = setInterval(pull, LOG_MS)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [open])
  return (
    <Dialog open={open} onClose={onClose} title="Log of viser" size="lg">
      <pre
        tabIndex={0}
        role="log"
        // Read on demand: spoken as it comes, it would never end.
        aria-live="off"
        aria-label="Log of viser"
        className="h-[60vh] overflow-y-auto whitespace-pre-wrap break-words px-pad py-3 font-sans text-meta leading-5 focus-visible:-outline-offset-4"
      >
        {log ?? 'Reading the log.'}
        {log === '' && 'Nothing was logged yet.'}
      </pre>
    </Dialog>
  )
}

/** NVIDIA's own viewer, which runs on the computer of the backend and takes the place of the scene on the stage. */
export default function ViserPanel({
  viser,
  shown,
  onShow,
}: {
  viser: Viser
  /** It is on the stage now. */
  shown: boolean
  onShow: (show: boolean) => void
}) {
  const { health } = useBackend()
  const { jobs } = useJobs()
  const [log, setLog] = useState(false)
  const missing = viserMissing(health)
  const { state, busy, error } = viser
  const other = jobs?.find((job) => job.job_id === viser.jobId)
  const live = state === 'live'

  const showLog = (
    <Button variant="word" size="sm" aria-haspopup="dialog" onClick={() => setLog(true)}>
      Show the log
    </Button>
  )

  return (
    <Panel
      title="NVIDIA viser"
      className="lg:grow"
      action={
        live ? (
          <StateTag tone="good">Running</StateTag>
        ) : (
          !missing &&
          state !== 'starting' && (
            <Button
              size="sm"
              busy={busy}
              onClick={() => {
                onShow(true)
                void viser.start()
              }}
            >
              {busy ? 'Starting' : state === 'failed' ? 'Try again' : 'Start viser'}
            </Button>
          )
        )
      }
    >
      <div className="space-y-2 px-pad pb-4 text-meta text-ink-2">
        {missing ? (
          <p>NVIDIA’s own viewer is a part of 3DGRUT, which this computer does not have. {missing}</p>
        ) : state === 'starting' ? (
          <div className="flex items-start gap-2.5">
            <TickRing className="mt-0.5 h-4 w-4" />
            <p role="status" className="min-w-0">
              Loading the scene on the graphics card. The first start takes 30 to 90 seconds.
            </p>
          </div>
        ) : live ? (
          <p>{shown ? 'It stands on the stage now.' : 'It shows this scene. The view here is not changed by it.'}</p>
        ) : state === 'failed' ? (
          <ErrorNote>{error}</ErrorNote>
        ) : state === 'other' ? (
          <p>
            It shows {other ? `${sceneName(other.original_filename)}, ${buildLabel(other, health)}` : 'another scene'} now. Starting it here
            stops that one.
          </p>
        ) : (
          <p>NVIDIA’s own viewer runs on your computer, for one scene at a time. It opens on the stage.</p>
        )}
        {!missing && (state === 'starting' || state === 'failed' || live) && (
          <div className="-mx-2 flex flex-wrap items-center">
            {live && (
              <Button variant="word" size="sm" onClick={() => onShow(!shown)}>
                {shown ? 'Back to the scene' : 'Show it on the stage'}
              </Button>
            )}
            {(live || state === 'starting') && (
              <Button variant="word" size="sm" busy={busy} onClick={() => void viser.stop()}>
                Stop viser
              </Button>
            )}
            {showLog}
          </div>
        )}
      </div>
      <ViserLog open={log} onClose={() => setLog(false)} />
    </Panel>
  )
}
