export type JobStatus = 'uploaded' | 'posing' | 'training' | 'cancelled' | 'ready' | 'failed'

export interface JobResponse {
  job_id: string
  status: JobStatus
  message: string
  pipeline?: string | null
  one_photo?: boolean
}

export interface JobMetrics {
  input_count: number
  registered_views: number | null
  processing_time_s: number | null
  iterations: number | null
  artifact_format: string
  pipeline_mode: string
  camera_method?: string | null
  device: string
}

export interface JobResult {
  job_id: string
  status: JobStatus
  files: Record<string, string | string[]>
  metrics: JobMetrics | null
  error: string | null
  created_at: string
  original_filename: string | null
}

export type ViserSessionStatus =
  | 'idle'
  | 'starting'
  | 'running'
  | 'exited'
  | 'failed'

export interface ViserStatus {
  status: ViserSessionStatus
  job_id?: string
  port?: number
  pid?: number
  started_at?: number
  error?: string | null
  listening?: boolean
}

export interface HealthResponse {
  status: string
  inference_ready: boolean
  device: string | null
  pipeline: string
  runtime_error?: string | null
  access?: AccessMode
  limits?: UploadLimits
  /** Whether the server can remove the background of photographed objects. */
  cutout?: boolean
  /** Whether photos are checked for sexual content. */
  photo_guard?: boolean
  engines?: { trainers: EngineOption[]; camera_methods: EngineOption[]; object_engines?: EngineOption[] }
}

/** What the server lets this browser do beyond opening a shared scene. */
export type AccessMode = 'granted' | 'token_required' | 'local_only'

export interface UploadLimits {
  min_images: number
  max_images: number
  max_image_bytes: number
  max_upload_bytes: number
}

/** How many triangles a GLB model gets. */
export type Detail = 'light' | 'balanced' | 'detailed'

export interface EngineOption {
  id: string
  available: boolean
  reason?: string | null
  name?: string
  description?: string
  license?: string
  homepage?: string
  non_commercial?: boolean
}

export interface SceneBounds {
  min: [number, number, number]
  max: [number, number, number]
  center: [number, number, number]
  radius: number
  numSplats: number
}

export interface SceneManifest {
  schema_version: number
  type: string
  format: string
  assets: {
    gaussian_ply: string
    renders?: string[]
    loss_curve?: string | null
  }
  viewer: {
    cameraUp?: [number, number, number]
    up?: [number, number, number]
    initialCameraPosition?: [number, number, number]
    initialCameraLookAt?: [number, number, number]
    splatAlphaRemovalThreshold?: number
    sceneBounds?: SceneBounds
  }
  training: {
    iterations?: number
    registeredViews: number
    device: string
  }
}

export interface LossCurvePoint {
  step: number
  loss: number
}

export interface LossCurve {
  schema_version: number
  metric: string
  points: LossCurvePoint[]
}

export type ExportFormat = 'ply' | 'glb' | 'manifest'

export interface JobSummary {
  job_id: string
  status: JobStatus
  created_at: string
  original_filename: string | null
  input_count: number
  files: Record<string, string | string[]>
  metrics: JobMetrics | null
  error: string | null
  thumbnail: string | null
  ply_bytes: number | null
  has_artifact: boolean
}

export interface JobListResponse {
  jobs: JobSummary[]
}

export interface LogRecord {
  id: number
  timestamp: number
  level: string
  logger: string
  message: string
  job_id: string | null
}

export interface LogResponse {
  cursor: number
  records: LogRecord[]
}
