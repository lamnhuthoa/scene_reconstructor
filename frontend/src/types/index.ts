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
  /** In decibels, from the photos that were kept out of the training. */
  psnr?: number | null
  ssim?: number | null
  measured_photos?: number | null
  /** `cpu`, `cuda:N`, `gpu:N` or `unknown`. */
  device: string
  device_name?: string | null
}

/** What was chosen when the job was started. */
export interface JobOptions {
  engine?: string | null
  camera_method?: string | null
  iterations?: number | null
  cutout?: boolean | null
  /** Some photos were kept out of the training, to measure the scene with them. */
  measure?: boolean | null
  detail?: Detail | null
  photo_angle?: string | null
  device?: string | null
  one_photo?: boolean | null
  /** Values for the settings that an added engine has of its own. */
  engine_options?: EngineValues | null
}

export type EngineValue = string | number | boolean
export type EngineValues = Record<string, EngineValue>

/** A setting that an added engine declares in its `engine.toml`. */
export interface EngineSetting {
  name: string
  label: string
  type: 'integer' | 'number' | 'choice' | 'switch'
  default: EngineValue
  description?: string
  min?: number
  max?: number
  choices?: string[]
}

/** Sent by newer backends only. */
interface JobOrigin {
  /** Null for jobs from before this was kept. */
  options?: JobOptions | null
  /** The first job with these photos, its own id when it is the first. Null when only its owner may know. */
  source_id?: string | null
  /** The job whose cameras were used again. Both scenes then share one coordinate frame. */
  cameras_from?: string | null
}

export interface JobResult extends JobOrigin {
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
  /** The graphics cards and the processor, the best first. Only for its operator. */
  devices?: DeviceOption[]
  pipeline: string
  runtime_error?: string | null
  access?: AccessMode
  limits?: UploadLimits
  /** Whether the server can remove the background of photographed objects. */
  cutout?: boolean
  /** Whether photos are checked for sexual content. */
  photo_guard?: boolean
  engines?: { trainers: EngineOption[]; camera_methods: EngineOption[]; object_engines?: EngineOption[] }
  /** Where own engines go on that computer. Only for its operator. */
  engine_folder?: string | null
  /** Engine descriptions that could not be used. Only for its operator. */
  engine_problems?: EngineProblem[]
}

export interface DeviceOption {
  id: string
  kind: 'gpu' | 'cpu'
  name: string
  memory_bytes?: number | null
  cores?: number | null
}

export interface EngineProblem {
  folder: string
  problem: string
}

/** What the server lets this browser do beyond opening a shared scene. */
export type AccessMode = 'granted' | 'token_required' | 'local_only'

export interface UploadLimits {
  min_images: number
  max_images: number
  max_image_bytes: number
  max_upload_bytes: number
  /** The fewest photos for measuring a scene. Missing when the backend cannot do that yet. */
  min_images_to_measure?: number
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
  /** Added by the owner of the computer, not built in. */
  custom?: boolean
  /** Ids of the devices that it can be told to use. */
  devices?: string[]
  /** Settings of its own. Only added engines have them. */
  options?: EngineSetting[]
}

/** Build the same photos again. What is left out stays as it was. */
export interface RebuildOptions {
  engine?: string
  camera_method?: string
  iterations?: number
  cutout?: boolean
  measure?: boolean
  detail?: Detail
  photo_angle?: string
  device?: string
  engine_options?: EngineValues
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
    /** From the scene to the place of the first photo, level with the floor. */
    front?: [number, number, number]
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

/** `score.json`. The pictures lie beside it. */
export interface JobScore {
  psnr: number
  ssim: number
  photos: { name: string; psnr: number; ssim: number; scene: string; photo: string }[]
}

export type ExportFormat = 'ply' | 'glb' | 'manifest'

export interface JobSummary extends JobOrigin {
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
