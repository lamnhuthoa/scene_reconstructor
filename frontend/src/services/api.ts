import {
  ExportFormat,
  HealthResponse,
  JobListResponse,
  JobResponse,
  JobResult,
  LogResponse,
  ViserStatus,
} from '../types'

const BACKEND = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')
const API_BASE = `${BACKEND}/api`
const KEY_STORAGE = 'scene-reconstructor.access-key'

export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when the server could not be reached. */
    readonly status: number,
  ) {
    super(message)
  }
}

/** The access key lives until the tab is closed and goes only to our server. */
export function getAccessKey(): string {
  return sessionStorage.getItem(KEY_STORAGE) ?? ''
}

export function setAccessKey(key: string) {
  if (key) sessionStorage.setItem(KEY_STORAGE, key)
  else sessionStorage.removeItem(KEY_STORAGE)
}

function authHeaders(): Record<string, string> {
  const key = getAccessKey()
  return key ? { Authorization: `Bearer ${key}` } : {}
}

const UNREACHABLE = 'The server did not answer. Check that it is running.'

function errorDetail(body: unknown, fallback: string): string {
  const detail = (body as { detail?: unknown } | null)?.detail
  return typeof detail === 'string' ? detail : fallback
}

async function request<T>(path: string, fallback: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BACKEND}${path}`, { ...init, headers: authHeaders() })
  } catch {
    throw new ApiError(UNREACHABLE, 0)
  }
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(errorDetail(body, fallback), response.status)
  // A static host answers unknown paths with its own HTML page.
  if (body === null) throw new ApiError(UNREACHABLE, 0)
  return body as T
}

export interface UploadOptions {
  iterations: number
  trainer?: string
  cameraMethod?: string
}

/** XMLHttpRequest, because fetch cannot report upload progress. */
export function uploadImages(
  files: File[],
  options: UploadOptions,
  onProgress?: (fraction: number) => void,
): Promise<JobResponse> {
  const form = new FormData()
  form.append('training_iterations', String(options.iterations))
  if (options.trainer) form.append('trainer', options.trainer)
  if (options.cameraMethod) form.append('camera_method', options.cameraMethod)
  for (const file of files) form.append('files', file)

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE}/upload`)
    for (const [name, value] of Object.entries(authHeaders())) xhr.setRequestHeader(name, value)
    xhr.responseType = 'json'
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response) resolve(xhr.response)
      else reject(new ApiError(errorDetail(xhr.response, 'The upload failed.'), xhr.status))
    }
    xhr.onerror = () => reject(new ApiError(UNREACHABLE, 0))
    xhr.send(form)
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
  return `${API_BASE}/download/${encodeURIComponent(jobId)}?format=${format}`
}

export function checkHealth(): Promise<HealthResponse> {
  return request('/health', 'The server reported a problem.', { cache: 'no-store' })
}

/** Absolute or server-relative file path to a URL the browser can load. */
export function getFileUrl(path: string): string {
  if (/^https?:/.test(path)) return path
  return `${BACKEND}${path.startsWith('/') ? path : `/${path}`}`
}

export function listJobs(): Promise<JobListResponse> {
  return request('/api/jobs', 'Could not load the scenes.')
}

export function deleteFailedJob(jobId: string): Promise<{ deleted: boolean; job_id: string }> {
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
  const host = new URL(BACKEND || window.location.href, window.location.href)
  return `${host.protocol}//${host.hostname}:${port}`
}

export function getLogs(since: number, jobId?: string, limit = 500): Promise<LogResponse> {
  const params = new URLSearchParams({ since: String(since), limit: String(limit) })
  if (jobId) params.set('job_id', jobId)
  return request(`/api/logs?${params}`, 'Could not load the logs.')
}
