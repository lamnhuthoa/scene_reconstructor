import * as THREE from 'three'
import { Bounds, boundsOfPoints, FALLBACK_BOUNDS, Subject, Table, Vec3 } from '../../lib/framing'
import { SceneManifest } from '../../types'

export type SceneFormat = 'ply' | 'splat' | 'ksplat' | 'glb'

/** What a scene is drawn with. */
export interface Canvas3D {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  renderer: THREE.WebGLRenderer
}

/** A loaded scene, whatever draws it. */
export interface Loaded {
  subject: Subject
  /** Draws when something changed. Returns whether another frame must follow. */
  draw: (changed: boolean) => boolean
  /** Resolves when the scene can be drawn correctly from the present camera. */
  settle: () => Promise<void>
  /** Turns the light with the scene. */
  light: (table: Table) => void
  dispose: () => void
}

/** Enough to find the outline of a scene. */
const SAMPLE = 6000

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

/** Points spread evenly over everything that `read` can give. */
function sample(count: number, read: (index: number, out: THREE.Vector3) => void): Vec3[] {
  const step = Math.max(1, count / SAMPLE)
  const point = new THREE.Vector3()
  return Array.from({ length: Math.floor(count / step) }, (_, i) => {
    read(Math.floor(i * step), point)
    return point.toArray()
  })
}

function disposeModel(model: THREE.Object3D) {
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    object.geometry.dispose()
    for (const material of [object.material].flat()) {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose()
      material.dispose()
    }
  })
}

export async function loadMesh(
  { scene, camera, renderer }: Canvas3D,
  url: string,
  onProgress: (percent: number) => void,
): Promise<Loaded> {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
  const model = (
    await new GLTFLoader().loadAsync(url, (event) => {
      if (event.total) onProgress((event.loaded / event.total) * 100)
    })
  ).scene
  const sun = new THREE.DirectionalLight(0xffffff, 2)
  const sky = new THREE.HemisphereLight(0xffffff, 0x9aa8a4, 2)
  scene.add(model, sun, sun.target, sky)
  const bounds = boundsOf(new THREE.Box3().setFromObject(model)) ?? FALLBACK_BOUNDS

  const meshes: THREE.Mesh[] = []
  model.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object)
  })
  const total = meshes.reduce((sum, mesh) => sum + mesh.geometry.attributes.position.count, 0)
  const points = meshes.flatMap((mesh) => {
    const { position } = mesh.geometry.attributes
    const share = Math.max(1, Math.ceil(total / SAMPLE))
    return sample(Math.ceil(position.count / share), (i, out) =>
      out.fromBufferAttribute(position, i * share).applyMatrix4(mesh.matrixWorld),
    )
  })
  return {
    subject: { bounds, points },
    draw: (changed) => {
      if (changed) renderer.render(scene, camera)
      return false
    },
    settle: () => Promise.resolve(),
    light: ({ center, up, right, front }) => {
      const at = new THREE.Vector3(...center)
      sun.target.position.copy(at)
      sun.position.copy(at).addScaledVector(new THREE.Vector3(...up), 2)
      sun.position.addScaledVector(new THREE.Vector3(...right), 1).addScaledVector(new THREE.Vector3(...front), 1.5)
      sky.position.set(...up)
    },
    dispose: () => disposeModel(model),
  }
}

export async function loadSplats(
  { scene, camera, renderer }: Canvas3D,
  url: string,
  format: Exclude<SceneFormat, 'glb'>,
  manifest: SceneManifest | null,
  onProgress: (percent: number) => void,
  cancel: AbortSignal,
): Promise<Loaded> {
  const splats = await import('@mkkellogg/gaussian-splats-3d')
  cancel.throwIfAborted()
  const viewer = new splats.Viewer({
    selfDrivenMode: false,
    useBuiltInControls: false,
    renderer,
    camera,
    threeScene: scene,
    // Sorting on the GPU leaves the view empty on some graphics drivers.
    gpuAcceleratedSort: false,
    // Shared memory needs headers that many static hosts do not
    // send. Asking for it there makes the viewer fail.
    sharedMemoryForWorkers: window.crossOriginIsolated,
    integerBasedSort: true,
    halfPrecisionCovariancesOnGPU: true,
    dynamicScene: false,
    sphericalHarmonicsDegree: 2,
    enableOptionalEffects: false,
    logLevel: splats.LogLevel.None,
    renderMode: splats.RenderMode.OnChange,
    sceneRevealMode: splats.SceneRevealMode.Instant,
  })
  const dispose = () => {
    viewer.dispose().catch(() => undefined)
  }
  // This also stops a download.
  cancel.addEventListener('abort', dispose)
  const options = {
    format: { ply: splats.SceneFormat.Ply, splat: splats.SceneFormat.Splat, ksplat: splats.SceneFormat.KSplat }[format],
    splatAlphaRemovalThreshold: manifest?.viewer?.splatAlphaRemovalThreshold ?? 1,
    showLoadingUI: false,
    progressiveLoad: false,
    onProgress,
  }
  // Not a real promise: `await` alone would wait for ever when the file cannot be loaded.
  await new Promise<void>((resolve, reject) => viewer.addSplatScene(url, options).then(resolve).catch(reject))
  cancel.throwIfAborted()
  cancel.removeEventListener('abort', dispose)

  const mesh = viewer.getSplatMesh()
  const points = sample(mesh.getSplatCount(), (i, out) => mesh.getSplatCenter(i, out))
  let unsorted = false
  return {
    subject: { bounds: manifest?.viewer?.sceneBounds ?? boundsOfPoints(points) ?? FALLBACK_BOUNDS, points },
    draw: (changed) => {
      viewer.update()
      // The library sorts again only after a turn of 8 degrees or a move of 1 unit, which can be a
      // large part of a small scene. So sort once more when the camera has come to rest.
      if (changed) unsorted = true
      else if (unsorted && !viewer.sortRunning) {
        unsorted = false
        void viewer.runSplatSort(true)
      }
      if (viewer.shouldRender() || changed) viewer.render()
      viewer.renderNextFrame = false
      return unsorted || viewer.sortRunning
    },
    settle: async () => {
      camera.updateMatrixWorld()
      await viewer.runSplatSort(true, true)
      await viewer.sortPromise
    },
    light: () => undefined,
    dispose,
  }
}

export async function loadManifest(url: string | null | undefined): Promise<SceneManifest | null> {
  if (!url) return null
  try {
    const response = await fetch(url)
    return response.ok ? ((await response.json()) as SceneManifest) : null
  } catch {
    return null
  }
}

export function explain(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  if (/webgl/i.test(text)) return 'This browser cannot draw 3D graphics (WebGL is off or missing).'
  return 'The file could not be read. It may be missing, damaged or in another format.'
}
