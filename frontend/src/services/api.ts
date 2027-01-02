import {
  Detail,
  EngineValues,
  ExportFormat,
  HealthResponse,
  JobListResponse,
  JobResponse,
  JobResult,
  JobScore,
  LogResponse,
  RebuildOptions,
  ViserStatus,
} from '../types'
import { session } from '../lib/storage'
import { backendUrl } from './backend'

const KEY_STORAGE = 'scene-reconstructor.access-key'

export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when the server could not be reached. */
    readonly status: number,
    /** A web page answered, so this address has no server at all. */
    readonly page = false,
  ) {
    super(message)
  }
}

/** The access key lives until the tab is closed and goes only to our server. */
export function getAccessKey(): string {
  return session.read(KEY_STORAGE) ?? ''
}

export function setAccessKey(key: string) {
  if (key) session.write(KEY_STORAGE, key)
  else session.remove(KEY_STORAGE)
}

function authHeaders(): Record<string, string> {
  const key = getAccessKey()
  return key ? { Authorization: `Bearer ${key}` } : {}
}

const STOPPED = 'The upload was stopped.'
const UNREACHABLE = 'The server did not answer. Check that it is running.'

function errorDetail(body: unknown, fallback: string): string {
  const detail = (body as { detail?: unknown } | null)?.detail
  return typeof detail === 'string' ? detail : fallback
}

async function request<T>(path: string, fallback: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${backendUrl()}${path}`, {
      ...init,
      headers: { ...authHeaders(), ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    })
  } catch {
    throw new ApiError(UNREACHABLE, 0)
  }
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(errorDetail(body, fallback), response.status)
  // A static host answers unknown paths with its own HTML page.
  if (body === null) throw new ApiError(UNREACHABLE, 0, true)
  return body as T
}

/** The numbers of a measured scene, by the address of its `score.json`. */
export async function getScore(url: string): Promise<JobScore> {
  const response = await fetch(url)
  const score = response.ok && ((await response.json()) as JobScore)
  if (!score || !Array.isArray(score.photos)) throw new ApiError('The numbers could not be loaded.', response.status)
  return score
}

/** A picture that only its owner may see. The browser does not send the access key for an `<img>`. */
export async function getPicture(url: string): Promise<Blob> {
  const response = await fetch(url, { headers: authHeaders() })
  if (!response.ok) throw new ApiError('The picture could not be loaded.', response.status)
  return response.blob()
}

export interface UploadOptions {
  iterations: number
  trainer?: string
  cameraMethod?: string
  cutout?: boolean
  measure?: boolean
  photoAngle?: string
  detail?: Detail
  /** Left out when the computer chooses. */
  device?: string
  /** Values for the settings that only this engine has. */
  engineOptions?: EngineValues
}

// Cloudflare refuses requests over 100 MB on its free plan, so larger sets are
// sent in several requests.
const MAX_REQUEST_BYTES = 80 * 1024 * 1024

/** Split files, in order, into groups that fit in one request. */
export function batchFiles(files: File[], limit = MAX_REQUEST_BYTES): File[][] {
  const batches: File[][] = []
  let size = Infinity
  for (const file of files) {
    if (size + file.size > limit) {
      batches.push([])
      size = 0
    }
    batches[batches.length - 1].push(file)
    size += file.size
  }
  return batches
}

/** XMLHttpRequest, because fetch cannot report upload progress. */
function sendForm<T>(path: string, form: FormData, onSent?: (bytes: number) => void, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stopped = () => reject(new ApiError(STOPPED, 0))
    if (signal?.aborted) return stopped()
    const xhr = new XMLHttpRequest()
    signal?.addEventListener('abort', () => xhr.abort())
    xhr.onabort = stopped
    xhr.open('POST', `${backendUrl()}/api${path}`)
    for (const [name, value] of Object.entries(authHeaders())) xhr.setRequestHeader(name, value)
    xhr.responseType = 'json'
    xhr.upload.onprogress = (event) => onSent?.(event.loaded)
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response) resolve(xhr.response)
      else reject(new ApiError(errorDetail(xhr.response, 'The upload failed.'), xhr.status))
    }
    xhr.onerror = () => reject(new ApiError(UNREACHABLE, 0))
    xhr.send(form)
  })
}

function optionsForm(options: UploadOptions): FormData {
  const form = new FormData()
  form.append('training_iterations', String(options.iterations))
  if (options.trainer) form.append('trainer', options.trainer)
  if (options.cameraMethod) form.append('camera_method', options.cameraMethod)
  if (options.cutout) form.append('cutout', 'true')
  if (options.measure) form.append('measure', 'true')
  if (options.photoAngle) form.append('photo_angle', options.photoAngle)
  if (options.detail) form.append('detail', options.detail)
  if (options.device) form.append('device', options.device)
  if (options.engineOptions) form.append('engine_options', JSON.stringify(options.engineOptions))
  return form
}

export async function uploadImages(
  files: File[],
  options: UploadOptions,
  onProgress?: (fraction: number) => void,
  /** Stops the upload. The promise then ends with an error. */
  signal?: AbortSignal,
): Promise<JobResponse> {
  const total = files.reduce((sum, file) => sum + file.size, 0)
  const report = (bytes: number) => onProgress?.(Math.min(1, bytes / Math.max(1, total)))
  const batches = batchFiles(files)

  if (batches.length === 1) {
    const form = optionsForm(options)
    for (const file of files) form.append('files', file)
    return sendForm('/upload', form, report, signal)
  }

  const { draft_id } = await request<{ draft_id: string }>('/api/drafts', 'The upload failed.', {
    method: 'POST',
  })
  let done = 0
  for (const batch of batches) {
    const form = new FormData()
    for (const file of batch) form.append('files', file)
    await sendForm(`/drafts/${draft_id}/photos`, form, (bytes) => report(done + bytes), signal)
    done += batch.reduce((sum, file) => sum + file.size, 0)
  }
  return sendForm(`/drafts/${draft_id}/submit`, optionsForm(options), undefined, signal)
}

/** Make the GLB of a finished scene with this many triangles. Takes a minute or two. */
export function makeModel(jobId: string, detail: Detail): Promise<unknown> {
  return request(`/api/jobs/${encodeURIComponent(jobId)}/model`, 'Could not make the GLB model.', {
    method: 'POST',
    body: JSON.stringify({ detail }),
  })
}

/** Build the same photos again as a new job. */
export function rebuildJob(jobId: string, options: RebuildOptions = {}): Promise<JobResponse> {
  return request(`/api/jobs/${encodeURIComponent(jobId)}/rebuild`, 'Could not build it again.', {
    method: 'POST',
    body: JSON.stringify(options),
  })
}

export function getJobStatus(jobId: string): Promise<JobResponse> {
  return request(`/api/status/${encodeURIComponent(jobId)}`, 'Could not read the job status.')
}

export function cancelJob(jobId: string): Promise<JobResponse> {
  return request(`/api/cancel/${encodeURIComponent(jobId)}`, 'Could not cancel the job.', {
    method: 'POST',
  })
}

export function getJobResult(jobId: string): Promise<JobResult> {
  return request(`/api/result/${encodeURIComponent(jobId)}`, 'Could not load the scene.')
}

export function getDownloadUrl(jobId: string, format: ExportFormat): string {
  return `${backendUrl()}/api/download/${encodeURIComponent(jobId)}?format=${format}`
}

export function checkHealth(): Promise<HealthResponse> {
  return request('/health', 'The server reported a problem.', { cache: 'no-store' })
}

/** Look for engines again without a restart. Answers like the health check. */
export function refreshEngines(): Promise<HealthResponse> {
  return request('/api/engines/refresh', 'Could not check the engines again.', { method: 'POST' })
}

/** Absolute or server-relative file path to a URL the browser can load. */
export function getFileUrl(path: string): string {
  if (/^https?:/.test(path)) return path
  return `${backendUrl()}${path.startsWith('/') ? path : `/${path}`}`
}

export function listJobs(): Promise<JobListResponse> {
  return request('/api/jobs', 'Could not load the scenes.')
}

export function deleteJob(jobId: string): Promise<{ deleted: boolean; job_id: string }> {
  return request(`/api/jobs/${encodeURIComponent(jobId)}`, 'Could not delete the job.', {
    method: 'DELETE',
  })
}

export function startViser(jobId: string): Promise<ViserStatus> {
  return request(`/api/viser/${encodeURIComponent(jobId)}/start`, 'Could not start viser.', {
    method: 'POST',
  })
}

export function stopViser(): Promise<{ stopped: boolean }> {
  return request('/api/viser/stop', 'Could not stop viser.', { method: 'POST' })
}

export function getViserStatus(): Promise<ViserStatus> {
  return request('/api/viser/status', 'Could not read the viser status.')
}

export function getViserLog(lines = 200): Promise<{ log: string }> {
  return request(`/api/viser/log?lines=${lines}`, 'Could not read the viser log.')
}

/** Viser runs beside the backend, which may not be the host of this page. */
export function getViserUrl(port: number): string {
  const host = new URL(backendUrl() || window.location.href, window.location.href)
  return `${host.protocol}//${host.hostname}:${port}`
}

export function getLogs(since: number, jobId?: string, limit = 500): Promise<LogResponse> {
  const params = new URLSearchParams({ since: String(since), limit: String(limit) })
  if (jobId) params.set('job_id', jobId)
  return request(`/api/logs?${params}`, 'Could not load the logs.')
}
