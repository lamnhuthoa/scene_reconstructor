import { RefObject } from 'react'
import { sceneName } from '../../lib/format'
import { jobPath } from '../../lib/status'
import { JobSummary } from '../../types'
import { DeleteJob, useJobFacts, useRebuildable } from '../job'
import { ButtonLink, Dialog, FactRows, StatusTag } from '../ui'
import { AgainAction, Paragraph, StateText } from './Inspector'

/** On touch screens: why a build failed, and what to do now, without leaving the list. */
export default function FailedSheet({
  job,
  onClose,
  focus,
}: {
  job: JobSummary | null
  onClose: () => void
  /** Gets the focus when the job is deleted. */
  focus: RefObject<HTMLElement | null>
}) {
  return (
    <Dialog
      open={job !== null}
      onClose={onClose}
      title={sceneName(job?.original_filename ?? null)}
      description={job && <StatusTag status={job.status} />}
      footer={
        job && (
          <>
            <ButtonLink to={jobPath(job)} className="max-sm:flex-1">
              See its log
            </ButtonLink>
            <DeleteJob job={job} focus={focus} onDeleted={onClose} className="max-sm:flex-1" />
          </>
        )
      }
      action={
        job && <AgainAction job={job} place="dialog" />
      }
    >
      {job && <Content job={job} />}
    </Dialog>
  )
}

function Content({ job }: { job: JobSummary }) {
  const facts = useJobFacts(job, { short: true })
  const { reason } = useRebuildable(job)
  return (
    <>
      <div className="-mt-px">
        <StateText job={job} />
      </div>
      <FactRows rows={facts} className="border-t pt-1.5" />
      {reason && <Paragraph title="It cannot be built again now">{reason}</Paragraph>}
    </>
  )
}
