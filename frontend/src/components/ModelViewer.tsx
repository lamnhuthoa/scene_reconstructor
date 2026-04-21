import { useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { SceneBounds, SceneManifest } from '../types'

interface ModelViewerProps {
  modelUrl: string
  manifestUrl?: string | null
}

type UpAxis = '+y' | '-y' | '+z' | '-z'

const UP_VECTORS: Record<UpAxis, [number, number, number]> = {
  '+y': [0, 1, 0],
  '-y': [0, -1, 0],
  '+z': [0, 0, 1],
  '-z': [0, 0, -1],
}

const UP_AXIS_CYCLE: UpAxis[] = ['+y', '-y', '+z', '-z']

const UP_AXIS_LABEL: Record<UpAxis, string> = {
  '+y': '+Y up',
  '-y': '-Y up',
  '+z': '+Z up',
  '-z': '-Z up',
}

interface FallbackBounds {
  center: [number, number, number]
  radius: number
}

const FALLBACK_BOUNDS: FallbackBounds = {
  center: [0, 0, 0],
  radius: 8,
}

// Pick a viewing direction that's perpendicular to ``up`` and slightly
// elevated, giving a nice 3/4 angle on the scene.
function framingOffset(up: [number, number, number]): [number, number, number] {
  const [ux, uy, uz] = up
  const right: [number, number, number] =
    Math.abs(ux) > 0.9 ? [0, 1, 0] : [1, 0, 0]

  // forward = cross(up, right)
  const fwd: [number, number, number] = [
    uy * right[2] - uz * right[1],
    uz * right[0] - ux * right[2],
    ux * right[1] - uy * right[0],
  ]

  return [
    -fwd[0] * 0.9 + ux * 0.4 + right[0] * 0.3,
    -fwd[1] * 0.9 + uy * 0.4 + right[1] * 0.3,
    -fwd[2] * 0.9 + uz * 0.4 + right[2] * 0.3,
  ]
}

interface ViewerHandles {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  splatViewer: any
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  renderer: THREE.WebGLRenderer
  controls: OrbitControls
  bbox?: THREE.Box3Helper
  axes?: THREE.AxesHelper
}

/**
 * Apply auto-fit framing to the live camera + OrbitControls. Called on first
 * load, on the "Reset view" button, on the up-axis flip, and any time the
 * splat scene's bounding box changes.
 */
function applyFraming(
  handles: ViewerHandles,
  bounds: SceneBounds | FallbackBounds,
  up: [number, number, number],
) {
  const { camera, controls } = handles
  const center = bounds.center
  const radius = Math.max(bounds.radius, 0.1)
  const distance = radius * 2.5
  const dir = framingOffset(up)

  camera.up.set(up[0], up[1], up[2])
  camera.position.set(
    center[0] + dir[0] * distance,
    center[1] + dir[1] * distance,
    center[2] + dir[2] * distance,
  )
  camera.near = Math.max(radius * 0.001, 0.005)
  camera.far = Math.max(radius * 100, 100)
  camera.updateProjectionMatrix()
  camera.lookAt(center[0], center[1], center[2])

  controls.target.set(center[0], center[1], center[2])
  controls.minDistance = radius * 0.05
  controls.maxDistance = radius * 50
  controls.update()
}

export default function ModelViewer({ modelUrl, manifestUrl }: ModelViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const handlesRef = useRef<ViewerHandles | null>(null)
  const rafRef = useRef<number | null>(null)
  const resizeObserverRef = useRef<ResizeObserver | null>(null)
  const upAxisRef = useRef<UpAxis>('+y')
  const boundsRef = useRef<SceneBounds | FallbackBounds>(FALLBACK_BOUNDS)

  const [bounds, setBounds] = useState<SceneBounds | null>(null)
  const [upAxis, setUpAxis] = useState<UpAxis>('+y')
  const [showHelpers, setShowHelpers] = useState(false)
  // Many 3DGRUT scenes train with background.color=black; when the viewer
  // background is also dark the foreground splats can be indistinguishable
  // from emptiness. A light background makes "splats rendered but black" and
  // "nothing rendered at all" trivially distinguishable.
  const [bgMode, setBgMode] = useState<'light' | 'dark' | 'magenta'>('light')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  // Build everything once per (modelUrl, manifestUrl); ignore cosmetic state.
  useEffect(() => {
    let cancelled = false
    const container = containerRef.current
    if (!container) return

    setLoading(true)
    setError(null)

    async function setup() {
      try {
        const GaussianSplats3D = await import('@mkkellogg/gaussian-splats-3d')

        // ---- 1. Manifest (gives us bounds, alpha threshold, suggested up)
        let manifest: SceneManifest | null = null
        if (manifestUrl) {
          try {
            const res = await fetch(manifestUrl)
            if (res.ok) manifest = (await res.json()) as SceneManifest
          } catch {
            /* fall through to library defaults */
          }
        }

        const manifestBounds: SceneBounds | null =
          manifest?.viewer?.sceneBounds ?? null
        if (manifestBounds) {
          boundsRef.current = manifestBounds
          setBounds(manifestBounds)
        } else {
          boundsRef.current = FALLBACK_BOUNDS
          setBounds(null)
        }

        const splatAlphaRemovalThreshold =
          manifest?.viewer?.splatAlphaRemovalThreshold ?? 1

        // ---- 2. Three.js stack (we own these, not the library)
        if (cancelled || !container) return
        const width = container.clientWidth || 1
        const height = container.clientHeight || 1

        const renderer = new THREE.WebGLRenderer({
          antialias: false,
          powerPreference: 'high-performance',
        })
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
        renderer.setSize(width, height, false)
        renderer.domElement.style.display = 'block'
        renderer.domElement.style.width = '100%'
        renderer.domElement.style.height = '100%'
        container.innerHTML = ''
        container.appendChild(renderer.domElement)

        const scene = new THREE.Scene()
        // Background colour is driven by ``bgMode`` via a separate effect
        // below so users can flip it without remounting.
        scene.background = new THREE.Color(0xf3f4f6)

        const camera = new THREE.PerspectiveCamera(
          60,
          width / Math.max(height, 1),
          0.01,
          1000,
        )
        // Initial up; applyFraming() will overwrite this.
        camera.up.set(0, 1, 0)

        const controls = new OrbitControls(camera, renderer.domElement)
        controls.enableDamping = true
        controls.dampingFactor = 0.08
        controls.zoomSpeed = 1.2
        controls.rotateSpeed = 0.9
        controls.panSpeed = 0.9
        controls.screenSpacePanning = true

        // ---- 3. Splat viewer in EMBEDDED mode
        const splatViewer = new GaussianSplats3D.Viewer({
          // Hand the library our scene/camera/renderer instead of letting it
          // create its own. This is the official "integrate with existing
          // Three.js" path documented in the README ("Integration with an
          // existing scene") and recommended by mkkellogg in the discourse
          // thread (posts #15-19).
          selfDrivenMode: false,
          useBuiltInControls: false,
          renderer,
          camera,
          threeScene: scene,
          // Performance / quality knobs (see threejs forum thread for context):
          gpuAcceleratedSort: true,
          integerBasedSort: true,
          halfPrecisionCovariancesOnGPU: true,
          sharedMemoryForWorkers: true,
          dynamicScene: false,
          // Ditto the previous fix: library default is degree 0 = no
          // view-dependent shading at all, even though our PLY has SH degree 3.
          sphericalHarmonicsDegree: 2,
          enableOptionalEffects: false,
          logLevel: GaussianSplats3D.LogLevel.Info,
          sceneRevealMode:
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (GaussianSplats3D as any).SceneRevealMode?.Instant ?? 0,
        })

        const url = modelUrl.startsWith('http')
          ? modelUrl
          : window.location.origin + modelUrl

        // eslint-disable-next-line no-console
        console.log('[ModelViewer] loading splat scene', {
          modelUrl: url,
          manifestUrl,
          bounds: manifestBounds,
        })

        // Build initial handles BEFORE addSplatScene so applyFraming is
        // available if loading fails partway through.
        const handles: ViewerHandles = {
          splatViewer,
          scene,
          camera,
          renderer,
          controls,
        }
        handlesRef.current = handles
        applyFraming(handles, boundsRef.current, UP_VECTORS[upAxisRef.current])

        await splatViewer.addSplatScene(url, {
          splatAlphaRemovalThreshold,
          showLoadingUI: false,
          progressiveLoad: false,
        })

        if (cancelled) {
          await splatViewer.dispose()
          return
        }

        // If we had no manifest bounds, fall back to bounds derived from the
        // splat mesh after load. This gives at least one round of auto-fit
        // for legacy jobs that never had a manifest.
        if (!manifestBounds) {
          const derived = deriveBoundsFromSplatScene(scene)
          if (derived) {
            boundsRef.current = derived
            setBounds({
              ...derived,
              min: [
                derived.center[0] - derived.radius,
                derived.center[1] - derived.radius,
                derived.center[2] - derived.radius,
              ],
              max: [
                derived.center[0] + derived.radius,
                derived.center[1] + derived.radius,
                derived.center[2] + derived.radius,
              ],
              numSplats: 0,
            })
            applyFraming(handles, derived, UP_VECTORS[upAxisRef.current])
          }
        }

        // ---- 4. Drive our own animation loop
        const tick = () => {
          rafRef.current = requestAnimationFrame(tick)
          controls.update()
          splatViewer.update()
          splatViewer.render()
        }
        tick()

        // ---- 5. Resize handling
        const onResize = () => {
          if (!container) return
          const w = container.clientWidth || 1
          const h = container.clientHeight || 1
          renderer.setSize(w, h, false)
          camera.aspect = w / Math.max(h, 1)
          camera.updateProjectionMatrix()
        }
        const ro = new ResizeObserver(onResize)
        ro.observe(container)
        resizeObserverRef.current = ro

        setLoading(false)
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('[ModelViewer] setup failed', err)
        setLoading(false)
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to load Gaussian splat scene',
        )
      }
    }

    setup()

    return () => {
      cancelled = true
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      if (resizeObserverRef.current) {
        resizeObserverRef.current.disconnect()
        resizeObserverRef.current = null
      }
      const handles = handlesRef.current
      if (handles) {
        try {
          if (handles.bbox) handles.scene.remove(handles.bbox)
          if (handles.axes) handles.scene.remove(handles.axes)
          handles.controls.dispose()
          handles.splatViewer.dispose()
          handles.renderer.dispose()
          handles.renderer.forceContextLoss()
        } catch (err) {
          console.warn('[ModelViewer] cleanup error', err)
        }
        handlesRef.current = null
      }
      if (container) container.innerHTML = ''
    }
    // We intentionally only re-run this effect when the source URL changes.
    // upAxis and showHelpers are applied through their own effects below so
    // we don't tear down the whole WebGL context on every UI tweak.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelUrl, manifestUrl])

  // Live re-frame on up-axis change (no remount).
  useEffect(() => {
    upAxisRef.current = upAxis
    const handles = handlesRef.current
    if (!handles) return
    applyFraming(handles, boundsRef.current, UP_VECTORS[upAxis])
  }, [upAxis])

  // Live background-mode switch. No remount; we just retint scene.background.
  useEffect(() => {
    const handles = handlesRef.current
    if (!handles) return
    const color =
      bgMode === 'dark'
        ? 0x0f172a
        : bgMode === 'magenta'
          ? 0xff00ff
          : 0xf3f4f6
    ;(handles.scene.background as THREE.Color).set(color)
  }, [bgMode])

  // Toggle debug helpers without remounting.
  useEffect(() => {
    const handles = handlesRef.current
    if (!handles) return

    if (showHelpers) {
      const b = boundsRef.current
      const min = new THREE.Vector3(
        'min' in b ? b.min[0] : b.center[0] - b.radius,
        'min' in b ? b.min[1] : b.center[1] - b.radius,
        'min' in b ? b.min[2] : b.center[2] - b.radius,
      )
      const max = new THREE.Vector3(
        'max' in b ? b.max[0] : b.center[0] + b.radius,
        'max' in b ? b.max[1] : b.center[1] + b.radius,
        'max' in b ? b.max[2] : b.center[2] + b.radius,
      )
      const box = new THREE.Box3(min, max)
      const bboxHelper = new THREE.Box3Helper(box, new THREE.Color(0x10b981))
      const axes = new THREE.AxesHelper(b.radius * 0.6)
      axes.position.set(b.center[0], b.center[1], b.center[2])
      handles.scene.add(bboxHelper)
      handles.scene.add(axes)
      handles.bbox = bboxHelper
      handles.axes = axes
    } else {
      if (handles.bbox) {
        handles.scene.remove(handles.bbox)
        handles.bbox = undefined
      }
      if (handles.axes) {
        handles.scene.remove(handles.axes)
        handles.axes = undefined
      }
    }
  }, [showHelpers, bounds])

  const cycleUpAxis = useCallback(() => {
    setUpAxis((prev) => {
      const i = UP_AXIS_CYCLE.indexOf(prev)
      return UP_AXIS_CYCLE[(i + 1) % UP_AXIS_CYCLE.length]
    })
  }, [])

  const resetView = useCallback(() => {
    const handles = handlesRef.current
    if (!handles) return
    applyFraming(handles, boundsRef.current, UP_VECTORS[upAxisRef.current])
  }, [])

  if (error) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center text-sm text-red-600 px-6 text-center gap-3">
        <p>{error}</p>
        <p className="text-xs text-gray-500 max-w-md">
          Open devtools and look for{' '}
          <code className="bg-gray-100 px-1 rounded">[ModelViewer]</code> log
          messages. The splat scene file should be reachable at{' '}
          <code className="bg-gray-100 px-1 rounded text-[10px] break-all">
            {modelUrl}
          </code>
          .
        </p>
      </div>
    )
  }

  return (
    <div className="w-full relative" style={{ minHeight: 600, height: '100%' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

      <div className="absolute top-3 right-3 flex items-center gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-1 bg-white/90 backdrop-blur border border-gray-200 rounded-lg shadow-sm px-2 py-1 text-xs">
          <button
            onClick={cycleUpAxis}
            title="Cycle camera up axis (some COLMAP scenes are -Y or Z up)"
            className="px-2 py-1 rounded hover:bg-gray-100 text-gray-700"
          >
            {UP_AXIS_LABEL[upAxis]}
          </button>
          <span className="w-px h-4 bg-gray-200" />
          <button
            onClick={() => setShowHelpers((v) => !v)}
            title="Toggle bounding-box and axes overlays"
            className={`px-2 py-1 rounded hover:bg-gray-100 ${
              showHelpers ? 'text-emerald-600' : 'text-gray-700'
            }`}
          >
            Helpers
          </button>
          <span className="w-px h-4 bg-gray-200" />
          <button
            onClick={() =>
              setBgMode((v) =>
                v === 'light' ? 'dark' : v === 'dark' ? 'magenta' : 'light',
              )
            }
            title="Cycle viewport background (light / dark / magenta). Magenta makes it obvious when the splat shader is rendering black."
            className="px-2 py-1 rounded hover:bg-gray-100 text-gray-700"
          >
            BG: {bgMode}
          </button>
          <span className="w-px h-4 bg-gray-200" />
          <button
            onClick={resetView}
            title="Re-frame the camera on the scene bounds"
            className="px-2 py-1 rounded hover:bg-gray-100 text-gray-700"
          >
            Reset
          </button>
        </div>
      </div>

      {bounds && (
        <div className="absolute bottom-3 left-3 text-[10px] font-mono text-gray-500 bg-white/80 backdrop-blur border border-gray-200 rounded px-2 py-1">
          {bounds.numSplats > 0
            ? `${bounds.numSplats.toLocaleString()} splats · `
            : ''}
          r≈{bounds.radius.toFixed(2)}
        </div>
      )}

      {loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-100/80 z-10">
          <div className="animate-spin h-8 w-8 border-4 border-gray-900 border-t-transparent rounded-full mb-3" />
          <p className="text-sm text-gray-600">Loading splat scene...</p>
        </div>
      )}
    </div>
  )
}

/**
 * Best-effort bounds estimation from the splat mesh after the scene has been
 * added but the manifest gave us nothing. We walk ``scene.children`` looking
 * for the splat mesh that the library added and compute its bounding sphere.
 */
function deriveBoundsFromSplatScene(scene: THREE.Scene): FallbackBounds | null {
  const box = new THREE.Box3()
  let foundAny = false
  scene.traverse((obj) => {
    // The library adds a few objects (debug roots, mesh cursor); we only
    // want geometric ones with a buffer geometry that has positions.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mesh = obj as any
    if (mesh?.isMesh && mesh.geometry?.attributes?.position) {
      mesh.geometry.computeBoundingBox?.()
      const child = new THREE.Box3().setFromObject(mesh)
      if (isFinite(child.min.x) && isFinite(child.max.x)) {
        box.union(child)
        foundAny = true
      }
    }
  })
  if (!foundAny) return null
  const center = new THREE.Vector3()
  const size = new THREE.Vector3()
  box.getCenter(center)
  box.getSize(size)
  const radius = Math.max(size.x, size.y, size.z, 0.5) * 0.5
  return {
    center: [center.x, center.y, center.z],
    radius,
  }
}
