import { useEffect, useMemo, useRef, useState } from 'react'
import { FileRejection, useDropzone } from 'react-dropzone'
import { useNavigate } from 'react-router-dom'
import Choice from '../components/Choice'
import { CloseIcon, PhotosIcon } from '../components/icons'
import ServerNotice from '../components/ServerNotice'
import { Button, Card, ErrorNote, PageHeader } from '../components/ui'
import { useBackend } from '../hooks/useBackend'
import { DETAILS } from '../lib/detail'
import { engineText } from '../lib/engines'
import { formatBytes } from '../lib/format'
import { uploadImages } from '../services/api'
import { Detail, EngineOption, UploadLimits } from '../types'

const DEFAULT_LIMITS: UploadLimits = {
  min_images: 3,
  max_images: 100,
  max_image_bytes: 10 * 1024 * 1024,
  max_upload_bytes: 1000 * 1024 * 1024,
}

const PRESETS = [
  { iterations: 7000, name: 'Quick', description: 'A first look, to check the photos.' },
  { iterations: 15000, name: 'Standard', description: 'Good balance of time and detail.' },
  { iterations: 30000, name: 'High quality', description: 'The usual length for final results.' },
  { iterations: 50000, name: 'Ultra', description: 'Finest detail, and the longest wait.' },
]

type Mode = 'scene' | 'object'

const MODES: { id: Mode; name: string; description: string }[] = [
  { id: 'scene', name: 'From many photos', description: 'A true-to-life 3D scene of a place or an object' },
  { id: 'object', name: 'From one photo', description: 'A 3D model of one object. The AI guesses the hidden sides' },
]

const ANGLES = [
  { id: 'level', name: 'Level', description: 'You see the side, hardly any of the top. Gives the best shape.' },
  { id: 'above', name: 'A little above', description: 'You see the side and some of the top.' },
  { id: 'high', name: 'High above', description: 'You look into a cup or down onto a plate.' },
]

interface Photo {
  id: number
  file: File
  preview: string
}

function usable(engines: EngineOption[] | undefined) {
  return engines?.filter((engine) => engine.available) ?? []
}

function rejectionText(rejections: FileRejection[], limits: UploadLimits): string {
  const [first] = rejections
  const reason =
    first.errors[0].code === 'file-too-large'
      ? `is larger than ${formatBytes(limits.max_image_bytes)}`
      : 'is not a JPG, PNG or WebP photo'
  const more = rejections.length - 1
  return `${first.file.name} ${reason}.${more ? ` ${more} more ${more === 1 ? 'file was' : 'files were'} skipped.` : ''}`
}

function EngineChoices({
  legend,
  name,
  engines,
  value,
  onChange,
  disabled,
}: {
  legend: string
  name: string
  engines: EngineOption[]
  value: string | undefined
  onChange: (id: string) => void
  disabled: boolean
}) {
  const chosen = engines.find(({ id }) => id === value)
  const licence = chosen?.license && (
    <p className="mt-3 text-center text-sm text-ink-soft">
      <a href={chosen.homepage} target="_blank" rel="noreferrer" className="font-medium text-jade underline underline-offset-4">
        {chosen.name}
      </a>
      {`, licence: ${chosen.license}.`}
      {chosen.non_commercial && <strong className="font-medium text-ink"> For non-commercial use only.</strong>}
    </p>
  )
  if (engines.length < 2) return licence ? <div>{licence}</div> : null
  return (
    <fieldset>
      <legend className="mx-auto mb-3 font-medium">{legend}</legend>
      <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]">
        {engines.map((engine) => (
          <Choice
            key={engine.id}
            name={name}
            title={engineText(engine.id, engine).name}
            description={engineText(engine.id, engine).description}
            checked={value === engine.id}
            disabled={disabled}
            onSelect={() => onChange(engine.id)}
          />
        ))}
      </div>
      {licence}
    </fieldset>
  )
}

function UploadForm() {
  const navigate = useNavigate()
  const { health } = useBackend()
  const limits = health?.limits ?? DEFAULT_LIMITS
  const trainers = useMemo(() => usable(health?.engines?.trainers), [health])
  const cameraMethods = useMemo(() => usable(health?.engines?.camera_methods), [health])
  const objectEngines = useMemo(() => usable(health?.engines?.object_engines), [health])
  // Backends from before `engines` existed only train scenes.
  const canScene = !health?.engines || trainers.length > 0
  const canObject = objectEngines.length > 0

  const [mode, setMode] = useState<Mode>(canScene ? 'scene' : 'object')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [iterations, setIterations] = useState(30000)
  const [trainer, setTrainer] = useState<string>()
  const [cameraMethod, setCameraMethod] = useState<string>()
  const [objectEngine, setObjectEngine] = useState<string>()
  const [cutout, setCutout] = useState(false)
  const [photoAngle, setPhotoAngle] = useState('level')
  const [detail, setDetail] = useState<Detail>('balanced')
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const nextId = useRef(0)

  const uploading = progress !== null
  const maxPhotos = mode === 'object' ? 1 : limits.max_images
  const minPhotos = mode === 'object' ? 1 : limits.min_images
  const totalBytes = photos.reduce((sum, { file }) => sum + file.size, 0)
  const missing = minPhotos - photos.length

  const photosRef = useRef(photos)
  photosRef.current = photos
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.preview)), [])

  function replacePhotos(next: Photo[]) {
    const kept = new Set(next)
    photos.filter((p) => !kept.has(p)).forEach((p) => URL.revokeObjectURL(p.preview))
    setPhotos(next)
  }

  function addPhotos(accepted: File[], rejected: FileRejection[]) {
    const added = accepted.map((file) => ({ id: nextId.current++, file, preview: URL.createObjectURL(file) }))
    // One photo: a new choice replaces the old one.
    const all = mode === 'object' ? added : [...photos, ...added]
    const next = all.slice(0, maxPhotos)
    all.slice(maxPhotos).forEach((p) => URL.revokeObjectURL(p.preview))
    replacePhotos(accepted.length ? next : photos)
    if (rejected.length) setError(rejectionText(rejected, limits))
    else if (all.length > maxPhotos) {
      setError(mode === 'object' ? 'Only the first photo was kept.' : `Only the first ${maxPhotos} photos were kept.`)
    } else setError(null)
  }

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: addPhotos,
    accept: { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'], 'image/webp': ['.webp'] },
    maxSize: limits.max_image_bytes,
    multiple: mode === 'scene',
    disabled: uploading,
  })

  const engine = objectEngine ?? objectEngines[0]?.id

  async function submit() {
    if (totalBytes > limits.max_upload_bytes) {
      setError(`These photos are ${formatBytes(totalBytes)} together. The limit is ${formatBytes(limits.max_upload_bytes)}.`)
      return
    }
    setError(null)
    setProgress(0)
    try {
      const job = await uploadImages(
        photos.map((p) => p.file),
        mode === 'object'
          ? { iterations, detail, photoAngle, trainer: engine }
          : { iterations, detail, cutout, trainer, cameraMethod },
        setProgress,
      )
      navigate(`/processing/${job.job_id}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The upload failed.')
      setProgress(null)
    }
  }

  const percent = Math.round((progress ?? 0) * 100)

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <fieldset>
        <legend className="sr-only">What to build</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {MODES.map(({ id, name, description }) => {
            const available = id === 'scene' ? canScene : canObject
            return (
              <Choice
                key={id}
                name="mode"
                title={name}
                description={available ? description : 'Not installed on this server. See the setup guide'}
                checked={mode === id}
                disabled={!available || uploading}
                onSelect={() => {
                  setMode(id)
                  setError(null)
                  if (id === 'object') replacePhotos(photos.slice(0, 1))
                }}
              />
            )
          })}
        </div>
      </fieldset>

      <div
        {...getRootProps({
          role: 'button',
          'aria-label': 'Choose photos',
          className: `flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed bg-white px-6 py-10 text-center transition-colors ${
            isDragActive ? 'border-jade bg-jade-tint' : 'border-line hover:border-jade'
          }`,
        })}
      >
        <input {...getInputProps({ 'aria-label': 'Photos' })} />
        <PhotosIcon className="h-10 w-10 text-jade" />
        <p className="mt-4 font-medium">
          {isDragActive ? 'Drop to add' : mode === 'object' ? 'Drop one photo here, or tap to choose' : 'Drop photos here, or tap to choose'}
        </p>
        <p className="mt-1 text-sm text-ink-soft">
          JPG, PNG or WebP, up to {formatBytes(limits.max_image_bytes)} each
          {mode === 'scene' && `, ${limits.min_images} to ${limits.max_images} photos`}
        </p>
        {health?.photo_guard && <p className="mt-1 text-sm text-ink-soft">Photos with nudity or sexual content are refused.</p>}
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}

      {photos.length > 0 && (
        <Card className="space-y-8">
          <div>
            <div className="mb-4 flex items-center justify-between gap-3">
              <p className="text-sm text-ink-soft">
                {photos.length} {photos.length === 1 ? 'photo' : 'photos'}, {formatBytes(totalBytes)}
              </p>
              <button
                type="button"
                disabled={uploading}
                onClick={() => replacePhotos([])}
                className="min-h-11 rounded-lg px-2 text-sm font-medium text-jade disabled:opacity-50"
              >
                Remove all
              </button>
            </div>
            <ul className={mode === 'object' ? 'mx-auto max-w-xs' : 'grid grid-cols-3 gap-3 sm:grid-cols-5'}>
              {photos.map(({ id, file, preview }) => (
                <li key={id} className="relative aspect-square overflow-hidden rounded-lg bg-mist">
                  <img src={preview} alt={file.name} className="h-full w-full object-cover" />
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    disabled={uploading}
                    onClick={() => replacePhotos(photos.filter((p) => p.id !== id))}
                    className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-white text-ink disabled:opacity-50"
                  >
                    <CloseIcon className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {mode === 'scene' ? (
            <>
              <fieldset>
                <legend className="mx-auto mb-3 font-medium">Quality</legend>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {PRESETS.map((preset) => (
                    <Choice
                      key={preset.iterations}
                      name="quality"
                      title={preset.name}
                      description={preset.description}
                      checked={iterations === preset.iterations}
                      disabled={uploading}
                      onSelect={() => setIterations(preset.iterations)}
                    />
                  ))}
                </div>
              </fieldset>
              {health?.cutout && (
                <fieldset>
                  <legend className="mx-auto mb-3 font-medium">What to keep</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Choice
                      name="cutout"
                      title="The whole scene"
                      description="Rooms, buildings and places."
                      checked={!cutout}
                      disabled={uploading}
                      onSelect={() => setCutout(false)}
                    />
                    <Choice
                      name="cutout"
                      title="Only the object"
                      description="Removes the background, for example around a guitar."
                      checked={cutout}
                      disabled={uploading}
                      onSelect={() => setCutout(true)}
                    />
                  </div>
                </fieldset>
              )}
              <EngineChoices
                legend="Photo matching"
                name="camera-method"
                engines={cameraMethods}
                value={cameraMethod ?? cameraMethods[0]?.id}
                onChange={setCameraMethod}
                disabled={uploading}
              />
              <EngineChoices
                legend="Training method"
                name="trainer"
                engines={trainers}
                value={trainer ?? trainers[0]?.id}
                onChange={setTrainer}
                disabled={uploading}
              />
            </>
          ) : (
            <>
              <EngineChoices
                legend="Model"
                name="object-engine"
                engines={objectEngines}
                value={engine}
                onChange={setObjectEngine}
                disabled={uploading}
              />
              {engine === 'triposr' && (
                <fieldset>
                  <legend className="mx-auto mb-3 font-medium">Where was the camera?</legend>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {ANGLES.map(({ id, name, description }) => (
                      <Choice
                        key={id}
                        name="photo-angle"
                        title={name}
                        description={description}
                        checked={photoAngle === id}
                        disabled={uploading}
                        onSelect={() => setPhotoAngle(id)}
                      />
                    ))}
                  </div>
                </fieldset>
              )}
            </>
          )}

          <fieldset>
            <legend className="mx-auto mb-3 font-medium">GLB model</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {DETAILS.map(({ id, name, description }) => (
                <Choice
                  key={id}
                  name="detail"
                  title={name}
                  description={description}
                  checked={detail === id}
                  disabled={uploading}
                  onSelect={() => setDetail(id)}
                />
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col items-center gap-3">
            <Button
              variant="primary"
              className="w-full max-w-xs"
              disabled={uploading || missing > 0}
              onClick={() => void submit()}
            >
              {!uploading
                ? mode === 'object'
                  ? 'Build the model'
                  : 'Start training'
                : percent < 100
                  ? `Uploading, ${percent}%`
                  : 'Checking the photos'}
            </Button>
            {uploading && (
              <progress aria-label="Upload" value={percent} max={100} className="h-1.5 w-full max-w-xs accent-jade" />
            )}
            {missing > 0 && (
              <p className="text-sm text-ink-soft">
                Add at least {missing} more {missing === 1 ? 'photo' : 'photos'} to start.
              </p>
            )}
          </div>
        </Card>
      )}

      <section aria-labelledby="tips" className="px-2 pt-2 text-center">
        <h2 id="tips" className="font-semibold">
          Photos that work well
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-ink-soft">
          {mode === 'object'
            ? 'Use one object, fully inside the photo, in even light and in front of a plain background. Hold the camera level with the object: a photo from above gives a leaning, distorted shape.'
            : 'Take 20 to 60 sharp photos while walking around the subject, each overlapping the last by more than half. Keep the light the same, and avoid glass, mirrors and anything that moves.'}
        </p>
      </section>
    </div>
  )
}

export default function UploadPage() {
  const { state } = useBackend()
  return (
    <>
      <PageHeader title="Upload photos">Photos become a 3D scene or a 3D model on your own server.</PageHeader>
      {state === 'ready' ? <UploadForm /> : <ServerNotice state={state} />}
    </>
  )
}
