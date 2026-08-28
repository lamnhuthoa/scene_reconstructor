import {
  JobResponse,
  JobResult,
  HealthResponse,
  ExportFormat,
  JobListResponse,
  LogResponse,
  ViserStatus,
} from '../types'

const BACKEND = import.meta.env.VITE_API_URL ?? ''
const API_BASE = `${BACKEND}/api`

export async function uploadImage(file: File): Promise<JobResponse> {
  return uploadImages([file], 30000)
}

export async function uploadImages(
  files: File[],
  trainingIterations = 30000,
): Promise<JobResponse> {
  const formData = new FormData()
  for (const f of files) {
    formData.append('files', f)
  }
  formData.append('training_iterations', String(trainingIterations))

  const response = await fetch(`${API_BASE}/upload`, {
    method: 'POST',
    body: formData,
  })

  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.detail || 'Upload failed')
  }

  return response.json()
}

export async function getJobStatus(jobId: string): Promise<JobResponse> {
  const response = await fetch(`${API_BASE}/status/${jobId}`)

  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.detail || 'Failed to get status')
  }

  return response.json()
}

export async function cancelJob(jobId: string): Promise<JobResponse> {
  const response = await fetch(`${API_BASE}/cancel/${jobId}`, {
    method: 'POST',
  })

  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.detail || 'Failed to cancel job')
  }

  return response.json()
}

export async function getJobResult(jobId: string): Promise<JobResult> {
  const response = await fetch(`${API_BASE}/result/${jobId}`)

  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.detail || 'Failed to get result')
  }

  return response.json()
}

export function getDownloadUrl(jobId: string, format: ExportFormat): string {
  return `${API_BASE}/download/${jobId}?format=${format}`
}

export async function checkHealth(): Promise<HealthResponse> {
  const response = await fetch(`${BACKEND}/health`, { cache: 'no-store' })

  if (!response.ok) {
    throw new Error(`Health check failed (${response.status})`)
  }

  return response.json()
}

export function getModelUrl(filePath: string): string {
  if (filePath.startsWith('http')) {
    return filePath
  }
  const path = filePath.startsWith('/') ? filePath : `/${filePath}`
  return `${BACKEND}${path}`
}

export async function listJobs(): Promise<JobListResponse> {
  const response = await fetch(`${API_BASE}/jobs`)
  if (!response.ok) {
    throw new Error('Failed to list jobs')
  }
  return response.json()
}

export async function deleteFailedJob(jobId: string): Promise<{ deleted: boolean; job_id: string }> {
  const response = await fetch(`${API_BASE}/jobs/${jobId}`, {
    method: 'DELETE',
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.detail || 'Failed to delete job')
  }
  return response.json()
}

export async function startViser(jobId: string): Promise<ViserStatus> {
  const response = await fetch(`${API_BASE}/viser/${jobId}/start`, {
    method: 'POST',
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.detail || 'Failed to launch viser GUI')
  }
  return response.json()
}

export async function stopViser(): Promise<{ stopped: boolean }> {
  const response = await fetch(`${API_BASE}/viser/stop`, { method: 'POST' })
  if (!response.ok) throw new Error('Failed to stop viser GUI')
  return response.json()
}

export async function getViserStatus(): Promise<ViserStatus> {
  const response = await fetch(`${API_BASE}/viser/status`)
  if (!response.ok) throw new Error('Failed to get viser status')
  return response.json()
}

export async function getViserLog(lines = 200): Promise<{ log: string }> {
  const response = await fetch(`${API_BASE}/viser/log?lines=${lines}`)
  if (!response.ok) throw new Error('Failed to fetch viser log')
  return response.json()
}

export function getViserUrl(port: number): string {
  return `${window.location.protocol}//${window.location.hostname}:${port}`
}

export async function getLogs(
  since: number,
  jobId?: string,
  limit = 500,
): Promise<LogResponse> {
  const params = new URLSearchParams({
    since: String(since),
    limit: String(limit),
  })
  if (jobId) params.set('job_id', jobId)
  const response = await fetch(`${API_BASE}/logs?${params.toString()}`)
  if (!response.ok) {
    throw new Error('Failed to fetch logs')
  }
  return response.json()
}
