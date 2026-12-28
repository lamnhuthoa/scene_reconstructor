import { useEffect, useMemo, useRef, useState } from 'react'
import { useBackend } from '../../hooks/useBackend'
import { useJob } from '../../hooks/useJob'
import { useJobs } from '../../hooks/useJobs'
import { activeJobs, isActive } from '../../lib/status'
import { getFileUrl, getJobResult } from '../../services/api'
import { JobResult, JobStatus, JobSummary } from '../../types'
import { AnyJob, isOnePhoto, photoCount } from '../job'

export interface Build {
  id: string
  status: JobStatus
  /** The server's own words about what it does, or why it stopped. */
  message: string
  onePhoto: boolean
  /** Everything else that is known. Null until it is loaded. */
  job: AnyJob | null
  /** 0 when it is not known. */
  photos: number
  /** The first photo, once it is loaded. */
  photo: string | null
  /** Jobs that this one waits for: the running one first. */
  before: JobSummary[]
  /** All jobs that were seen last, also while the connection is lost. */
  jobs: JobSummary[]
  /** Since when the server does not answer, or null. */
  lostSince: number | null
  /** This browser may cancel it and read its log. That does not change while the server is silent. */
  manages: boolean
}

/** A picture only after it is there, so that no empty frame stands on the stage. */
function useLoaded(url: string | null): string | null {
  const [loaded, setLoaded] = useState<string | null>(null)
  useEffect(() => {
    if (!url) return
    const image = new Image()
    image.onload = () => setLoaded(url)
    image.src = url
    return () => {
      image.onload = null
    }
  }, [url])
  return loaded
}

/**
 * Follows one build, with what the list of jobs knows about it. When the connection is lost, the
 * last state stays: the list goes away with the computer, but this page must not.
 */
export function useBuild(jobId: string) {
  const { state, canManage, refresh } = useBackend()
  const { jobs, error: listError, reload } = useJobs()
  const { status, message, onePhoto, notFound, connectionError, refetch } = useJob(jobId)

  const [list, setList] = useState(jobs)
  if (jobs && jobs !== list) setList(jobs)
  const listed = list?.find((job) => job.job_id === jobId)

  // Visitors cannot read the list, but may see a build that somebody showed them.
  const alone = !listed && status !== null && (!canManage || jobs !== null || listError !== null)
  const [result, setResult] = useState<JobResult | null>(null)
  useEffect(() => {
    if (!alone) return
    let here = true
    getJobResult(jobId).then(
      (answer) => here && setResult(answer),
      () => undefined,
    )
    return () => {
      here = false
    }
  }, [alone, jobId, status])

  // The list is asked less often, so it is behind when a build moves on.
  const before = useRef(status)
  useEffect(() => {
    if (before.current && status && before.current !== status && canManage) void reload()
    before.current = status
  }, [status, canManage, reload])

  const lost = status !== null && isActive(status) && connectionError !== null
  const [lostSince, setLostSince] = useState<number | null>(null)
  if (lost !== (lostSince !== null)) setLostSince(lost ? Date.now() : null)

  // The app asks for the computer much less often than this page asks for the build.
  const silent = connectionError !== null
  const news = status !== null && (silent ? state === 'ready' : state === 'offline')
  useEffect(() => {
    if (news) void refresh()
  }, [news, refresh])

  // The first photo of a build is open to everyone who knows its id.
  const photo = useLoaded(
    status === null ? null : listed ? listed.thumbnail && getFileUrl(listed.thumbnail) : alone ? getFileUrl(`/outputs/${encodeURIComponent(jobId)}/thumbnail.webp`) : null,
  )

  const known = listed ?? result
  const job = useMemo(() => (known && status ? { ...known, status } : null), [known, status])
  const queue = activeJobs(list ?? [])
  const place = queue.findIndex((other) => other.job_id === jobId)

  const build: Build | null = status && {
    id: jobId,
    status,
    message,
    onePhoto: onePhoto || (job !== null && isOnePhoto(job)),
    job,
    photos: job ? photoCount(job) : 0,
    photo,
    before: status === 'uploaded' && place > 0 ? queue.slice(0, place) : [],
    jobs: list ?? [],
    lostSince,
    manages: canManage || (list !== null && state === 'offline'),
  }
  return { build, notFound, connectionError, refetch }
}
