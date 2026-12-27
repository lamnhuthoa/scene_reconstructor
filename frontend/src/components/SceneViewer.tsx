import { KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  Bounds,
  cameraPosition,
  FALLBACK_BOUNDS,
  manifestUp,
  manifestUpAxis,
  nextUpAxis,
  UP_VECTORS,
  UpChoice,
  Vec3,
} from '../lib/framing'
import { SceneManifest } from '../types'
import {
  AlertIcon,
  AxisIcon,
  ContrastIcon,
  ExpandIcon,
  GuidesIcon,
  OrbitIcon,
  ResetIcon,
} from './icons'
import { Button, Message, Spinner } from './ui'

export type SceneFormat = 'ply' | 'splat' | 'ksplat' | 'glb'

interface SceneViewerProps {
  url: string
  format: SceneFormat
  manifestUrl?: string | null
  /** Turn slowly until the visitor takes over. */
  autoRotate?: boolean
  /** Use the camera position written in the manifest. Off for trained scenes,
   * because old jobs carry a fixed position that misses most of them. */
  useManifestCamera?: boolean
  className?: string
}

/** A loaded scene, whatever drew it. */
interface Loaded {
  bounds: Bounds | null
  draw: () => void
  dispose: () => void
}

interface Stage {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  renderer: THREE.WebGLRenderer
  controls: OrbitControls
}

const BACKGROUNDS = [
  { name: 'mist', color: 0xeaf1ef },
  { name: 'dark', color: 0x10211e },
  // Makes splats that render black easy to tell from splats that are missing.
  { name: 'magenta', color: 0xff00ff },
]

function boundsOf(box: THREE.Box3): Bounds | null {
  if (box.isEmpty() || ![...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite)) {
    return null
  }
  return {
    center: box.getCenter(new THREE.Vector3()).toArray(),
    radius: Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.01),
    min: box.min.toArray(),
    max: box.max.toArray(),
  }
}

async function loadMesh(stage: Stage, url: string, onProgress: (p: number) => void): Promise<Loaded> {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
  const { scene, camera, renderer } = stage
  const model = (
    await new GLTFLoader().loadAsync(url, (event) => {
      if (event.total) onProgress((event.loaded / event.total) * 100)
    })
  ).scene
  const sun = new THREE.DirectionalLight(0xffffff, 2)
  sun.position.set(1, 2, 1.5)
  scene.add(model, sun, new THREE.HemisphereLight(0xffffff, 0x9aa8a4, 2))
  return {
    bounds: boundsOf(new THREE.Box3().setFromObject(model)),
    draw: () => renderer.render(scene, camera),
    dispose: () =>
      model.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return
        object.geometry.dispose()
        for (const material of [object.material].flat()) {
          material.map?.dispose()
          material.dispose()
        }
      }),
  }
}

async function loadSplats(
  stage: Stage,
  url: string,
  format: SceneFormat,
  manifest: SceneManifest | null,
  onProgress: (p: number) => void,
): Promise<Loaded> {
  const splats = await import('@mkkellogg/gaussian-splats-3d')
  // Shared memory needs headers that static hosts such as GitHub Pages do not
  // send. Asking for it there makes the viewer fail.
  const shared = window.crossOriginIsolated
  const viewer = new splats.Viewer({
    selfDrivenMode: false,
    useBuiltInControls: false,
    renderer: stage.renderer,
    camera: stage.camera,
    threeScene: stage.scene,
    // Sorting on the GPU leaves the view empty on some graphics drivers.
    gpuAcceleratedSort: false,
    sharedMemoryForWorkers: shared,
    integerBasedSort: true,
    halfPrecisionCovariancesOnGPU: true,
    dynamicScene: false,
    sphericalHarmonicsDegree: 2,
    enableOptionalEffects: false,
    logLevel: splats.LogLevel.None,
    sceneRevealMode: splats.SceneRevealMode.Instant,
  })
  await viewer.addSplatScene(url, {
    format: { ply: splats.SceneFormat.Ply, splat: splats.SceneFormat.Splat, ksplat: splats.SceneFormat.KSplat, glb: undefined }[format],
    splatAlphaRemovalThreshold: manifest?.viewer?.splatAlphaRemovalThreshold ?? 1,
    showLoadingUI: false,
    progressiveLoad: false,
    onProgress,
  })
  return {
    bounds: manifest?.viewer?.sceneBounds ?? boundsOf(viewer.getSplatMesh().computeBoundingBox()),
    draw: () => {
      viewer.update()
      viewer.render()
    },
    dispose: () => {
      viewer.dispose().catch(() => undefined)
    },
  }
}

async function loadManifest(url: string | null | undefined): Promise<SceneManifest | null> {
  if (!url) return null
  try {
    const response = await fetch(url)
    return response.ok ? ((await response.json()) as SceneManifest) : null
  } catch {
    return null
  }
}

function explain(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  if (/webgl/i.test(text)) return 'This browser cannot draw 3D graphics (WebGL is off or missing).'
  return 'The file could not be read. It may be damaged, incomplete or in another format.'
}

const TOOL =
  'flex h-11 w-11 items-center justify-center rounded-lg text-ink transition-colors hover:bg-jade-tint aria-pressed:bg-jade-tint aria-pressed:text-jade-dark'

export default function SceneViewer({
  url,
  format,
  manifestUrl,
  autoRotate = false,
  useManifestCamera = false,
  className = '',
}: SceneViewerProps) {
  const frameRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<Stage | null>(null)
  const boundsRef = useRef<Bounds>(FALLBACK_BOUNDS)
  const exactUpRef = useRef<Vec3>([0, 1, 0])
  const startRef = useRef<{ position: Vec3; target: Vec3 } | null>(null)

  const [progress, setProgress] = useState(0)
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [upAxis, setUpAxis] = useState<UpChoice>('+y')
  const [rotating, setRotating] = useState(false)
  const [guides, setGuides] = useState(false)
  const [background, setBackground] = useState(0)

  const frame = useCallback((axis: UpChoice) => {
    const stage = stageRef.current
    if (!stage) return
    const { camera, controls } = stage
    const bounds = boundsRef.current
    const up = axis === 'auto' ? exactUpRef.current : UP_VECTORS[axis]
    const start = axis === '+y' ? startRef.current : null

    camera.up.set(...up)
    camera.position.set(...(start?.position ?? cameraPosition(bounds, up, camera.aspect)))
    if (start && camera.aspect < 1.1) {
      // Step back on tall screens so that the sides stay visible.
      const target = new THREE.Vector3(...start.target)
      camera.position.sub(target).multiplyScalar(1.1 / camera.aspect).add(target)
    }
    camera.near = Math.max(bounds.radius * 0.001, 0.001)
    camera.far = Math.max(bounds.radius * 100, 100)
    camera.updateProjectionMatrix()
    // OrbitControls reads camera.up only once, when it is created.
    const orientation = controls as unknown as { _quat: THREE.Quaternion; _quatInverse: THREE.Quaternion }
    orientation._quat?.setFromUnitVectors(camera.up, new THREE.Vector3(0, 1, 0))
    orientation._quatInverse?.copy(orientation._quat).invert()
    controls.target.set(...(start?.target ?? bounds.center))
    controls.minDistance = bounds.radius * 0.05
    controls.maxDistance = bounds.radius * 20
    controls.update()
  }, [])

  useEffect(() => {
    const host = canvasRef.current
    if (!host) return
    let cancelled = false
    let animation = 0
    let loaded: Loaded | null = null
    let observer: ResizeObserver | null = null
    let stage: Stage | null = null

    setPhase('loading')
    setProgress(0)
    setGuides(false)

    async function start(element: HTMLDivElement) {
      const manifest = await loadManifest(manifestUrl)
      if (cancelled) return

      const renderer = new THREE.WebGLRenderer({ antialias: format === 'glb', powerPreference: 'high-performance' })
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
      renderer.domElement.style.cssText = 'display:block;width:100%;height:100%'
      element.replaceChildren(renderer.domElement)
      const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 1000)
      const controls = new OrbitControls(camera, renderer.domElement)
      controls.enableDamping = true
      controls.dampingFactor = 0.08
      controls.screenSpacePanning = true
      controls.autoRotateSpeed = 0.8
      controls.addEventListener('start', () => setRotating(false))
      stage = { scene: new THREE.Scene(), camera, renderer, controls }
      stageRef.current = stage

      const resize = () => {
        const { clientWidth: width, clientHeight: height } = element
        if (!width || !height) return
        renderer.setSize(width, height, false)
        camera.aspect = width / height
        camera.updateProjectionMatrix()
      }
      resize()

      const report = (percent: number) => {
        if (!cancelled) setProgress(Math.min(100, Math.round(percent)))
      }
      const absolute = new URL(url, window.location.href).href
      const result = await (format === 'glb'
        ? loadMesh(stage, absolute, report)
        : loadSplats(stage, absolute, format, manifest, report))
      if (cancelled) {
        result.dispose()
        return
      }
      loaded = result
      boundsRef.current = result.bounds ?? FALLBACK_BOUNDS
      const { initialCameraPosition: position, initialCameraLookAt: target } = manifest?.viewer ?? {}
      startRef.current = useManifestCamera && position && target ? { position, target } : null

      const exact = manifestUp(manifest)
      if (exact) exactUpRef.current = exact
      const axis = exact ? 'auto' : manifestUpAxis(manifest)
      setUpAxis(axis)
      frame(axis)
      observer = new ResizeObserver(resize)
      observer.observe(element)

      let previous = performance.now()
      const tick = (now: number) => {
        animation = requestAnimationFrame(tick)
        controls.update(Math.min((now - previous) / 1000, 0.1))
        previous = now
        result.draw()
      }
      tick(previous)
      setPhase('ready')
      setRotating(autoRotate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    }

    start(host).catch((cause) => {
      if (cancelled) return
      console.error('[SceneViewer]', cause)
      setError(explain(cause))
      setPhase('error')
    })

    return () => {
      cancelled = true
      cancelAnimationFrame(animation)
      observer?.disconnect()
      loaded?.dispose()
      stage?.controls.dispose()
      stage?.renderer.dispose()
      stage?.renderer.forceContextLoss()
      stageRef.current = null
      host.replaceChildren()
    }
  }, [url, format, manifestUrl, autoRotate, useManifestCamera, attempt, frame])

  useEffect(() => {
    if (stageRef.current) stageRef.current.controls.autoRotate = rotating
  }, [rotating])

  useEffect(() => {
    if (phase !== 'ready' || !stageRef.current) return
    stageRef.current.renderer.setClearColor(BACKGROUNDS[background].color)
  }, [phase, background])

  useEffect(() => {
    const scene = stageRef.current?.scene
    if (!guides || !scene) return
    const { min, max, center, radius } = boundsRef.current
    const box = new THREE.Box3Helper(
      new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)),
      new THREE.Color(0x1f6b5e),
    )
    const axes = new THREE.AxesHelper(radius * 0.6)
    axes.position.set(...center)
    scene.add(box, axes)
    return () => {
      scene.remove(box, axes)
      box.dispose()
      axes.dispose()
    }
  }, [guides])

  function turn(event: KeyboardEvent) {
    const stage = stageRef.current
    if (!stage || phase !== 'ready') return
    const { camera, controls } = stage
    const offset = camera.position.clone().sub(controls.target)
    const side = new THREE.Vector3().crossVectors(camera.up, offset).normalize()
    const step = Math.PI / 24
    const lean = camera.up.angleTo(offset)
    if (event.key === 'ArrowLeft') offset.applyAxisAngle(camera.up, -step)
    else if (event.key === 'ArrowRight') offset.applyAxisAngle(camera.up, step)
    else if (event.key === 'ArrowUp') offset.applyAxisAngle(side, -Math.min(step, lean - 0.05))
    else if (event.key === 'ArrowDown') offset.applyAxisAngle(side, Math.min(step, Math.PI - 0.05 - lean))
    else if (event.key === '+' || event.key === '=') offset.multiplyScalar(0.9)
    else if (event.key === '-') offset.multiplyScalar(1.1)
    else return
    event.preventDefault()
    setRotating(false)
    camera.position.copy(controls.target).add(offset)
  }

  if (phase === 'error') {
    return (
      <Message
        icon={AlertIcon}
        tone="error"
        title="The scene could not be opened"
        actions={
          <Button
            onClick={() => {
              setPhase('loading')
              setAttempt((n) => n + 1)
            }}
          >
            Try again
          </Button>
        }
      >
        <p>{error}</p>
      </Message>
    )
  }

  return (
    <div
      ref={frameRef}
      className={`flex flex-col overflow-hidden rounded-xl border border-line bg-mist ${className}`}
    >
      <div className="relative min-h-0 flex-1">
        <div
          ref={canvasRef}
          tabIndex={0}
          role="application"
          aria-label="3D view. Use the arrow keys to turn, plus and minus to zoom."
          onKeyDown={turn}
          className="h-full w-full cursor-grab active:cursor-grabbing focus-visible:-outline-offset-4"
        />
        {phase === 'loading' && (
          <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-mist text-ink-soft">
            <Spinner className="h-8 w-8 text-jade" />
            <p>{progress > 0 && progress < 100 ? `Loading the scene, ${progress}%` : 'Preparing the scene'}</p>
          </div>
        )}
      </div>
      <div className="flex h-14 shrink-0 items-center justify-center border-t border-line bg-white">
        {phase === 'ready' && (
          <div role="toolbar" aria-label="View" className="flex gap-1">
            <button type="button" className={TOOL} aria-pressed={rotating} aria-label="Turn by itself" title="Turn by itself" onClick={() => setRotating((v) => !v)}>
              <OrbitIcon />
            </button>
            <button type="button" className={TOOL} aria-label="Reset the view" title="Reset the view" onClick={() => frame(upAxis)}>
              <ResetIcon />
            </button>
            <button
              type="button"
              className={TOOL}
              aria-label={`Change which way is up, now ${upAxis.toUpperCase()}`}
              title={`Change which way is up (${upAxis.toUpperCase()})`}
              onClick={() => {
                const axis = nextUpAxis(upAxis)
                setUpAxis(axis)
                frame(axis)
              }}
            >
              <AxisIcon />
            </button>
            <button type="button" className={TOOL} aria-pressed={guides} aria-label="Show size box and axes" title="Show size box and axes" onClick={() => setGuides((v) => !v)}>
              <GuidesIcon />
            </button>
            <button
              type="button"
              className={TOOL}
              aria-label={`Change the background, now ${BACKGROUNDS[background].name}`}
              title="Change the background"
              onClick={() => setBackground((v) => (v + 1) % BACKGROUNDS.length)}
            >
              <ContrastIcon />
            </button>
            {document.fullscreenEnabled && (
              <button
                type="button"
                className={TOOL}
                aria-label="Full screen"
                title="Full screen"
                onClick={() => {
                  if (document.fullscreenElement) void document.exitFullscreen()
                  else void frameRef.current?.requestFullscreen()
                }}
              >
                <ExpandIcon />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
