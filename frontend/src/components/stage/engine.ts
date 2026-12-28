import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  FALLBACK_BOUNDS,
  FIELD_OF_VIEW,
  fitView,
  floorLevel,
  Foot,
  footOf,
  HomeFrame,
  manifestFront,
  manifestUp,
  manifestUpAxis,
  minus,
  outline,
  Outline,
  Table,
  tableUnder,
  UP_VECTORS,
  UpChoice,
  Vec3,
  View,
  viewDirection,
} from '../../lib/framing'
import { Snapshot, SNAPSHOT_SIZE } from '../../lib/snapshots'
import { FloorView, floorView, placeFloor } from '../../lib/turntable'
import { CameraController } from './cameraLink'
import { Floor, FloorColours } from './floor'
import { Loaded, loadManifest, loadMesh, loadSplats, SceneFormat } from './load'
import type { Look } from './looks'
import { clearHaze, copyCanvas, findSubject } from './picture'

export interface Source {
  url: string
  format: SceneFormat
  manifestUrl?: string | null
  /** Start from the camera direction written in the manifest. Off for trained scenes,
   * because old jobs carry a fixed position that misses most of them. */
  useManifestCamera?: boolean
}

/** The turntable as the camera sees it, in a picture of this size. */
export interface SeenTable extends FloorView {
  /** The outline of the scene in ring radii. */
  outline: Outline
  width: number
  height: number
}

interface Events {
  onProgress: (percent: number) => void
  /** The camera sees the turntable in another way now. */
  onView: (view: SeenTable) => void
  /** Where the middle of the ring stands in the first view: 0 is the top of the stage, 1 the bottom. */
  onFirstView: (level: number) => void
  /** A person took over the camera. */
  onTakeOver: () => void
}

const vector = (v: Vec3) => new THREE.Vector3(...v)

/** Draws one scene into an element and lets people look around in it. No React in here. */
export class StageEngine implements CameraController {
  up: UpChoice = '+y'

  private readonly renderer: THREE.WebGLRenderer
  private readonly canvas: HTMLCanvasElement
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.01, 1000)
  private readonly controls: OrbitControls
  private readonly floor: Floor
  private readonly cancel = new AbortController()
  private readonly observer: ResizeObserver
  private readonly sight: IntersectionObserver
  private readonly listeners = new Set<(view: View) => void>()

  private loaded: Loaded | null = null
  private table: Table = tableUnder({ bounds: FALLBACK_BOUNDS, points: [] }, UP_VECTORS['+y'], UP_VECTORS['+z'])
  private shape: Outline = []
  private shapeInRadii: Outline = []
  private foot: Foot = { x: 0, z: 0, reach: 0.5 }
  private exactUp: Vec3 = UP_VECTORS['+y']
  private startDirection: Vec3 | null = null
  private front: Vec3 | null = null
  /** The first view, and where it looks from. */
  private home: View = { position: [0, 0, 1], target: [0, 0, 0] }
  private homeDirection: Vec3 = [0, 0, 1]
  private guides: (THREE.Box3Helper | THREE.AxesHelper)[] = []
  private readonly guideColour = new THREE.Color()
  private width = 0
  private height = 0
  private ratio = 0

  private request = 0
  private previous = 0
  private inSight = true
  /** Something must be drawn again. */
  private changed = false
  /** The camera moved since the last drawing. */
  private moved = false
  /** The last move came from another stage. */
  private following = false
  /** A person moved the camera, so a new window size must not reset it. */
  private touched = false

  constructor(
    private readonly host: HTMLElement,
    private readonly source: Source,
    private readonly events: Events,
  ) {
    const splats = source.format !== 'glb'
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: !splats, powerPreference: 'high-performance' })
    this.renderer.setClearColor(0x000000, 0)
    this.canvas = this.renderer.domElement
    host.replaceChildren(this.canvas)

    this.controls = new OrbitControls(this.camera, this.canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.screenSpacePanning = true
    this.controls.autoRotateSpeed = 0.8
    this.controls.addEventListener('start', this.grab)
    this.controls.addEventListener('change', this.onMove)

    this.floor = new Floor(splats)
    this.scene.add(this.floor)
    this.observer = new ResizeObserver(this.resize)
    this.sight = new IntersectionObserver((entries) => {
      this.inSight = entries[entries.length - 1].isIntersecting
      this.wake()
    })
    // The browser may have dropped the drawing in the meantime.
    this.canvas.addEventListener('webglcontextrestored', this.redraw)
    document.addEventListener('visibilitychange', this.redraw)
    this.watchRatio()
  }

  /** Loads the scene and draws its first view. */
  async open(ring: boolean): Promise<void> {
    const { url, format, manifestUrl, useManifestCamera } = this.source
    const { signal } = this.cancel
    const manifest = await loadManifest(manifestUrl)
    signal.throwIfAborted()
    const report = (percent: number) => {
      if (!signal.aborted) this.events.onProgress(Math.min(100, Math.round(percent)))
    }
    const absolute = new URL(url, window.location.href).href
    const canvas = { scene: this.scene, camera: this.camera, renderer: this.renderer }
    const loaded = await (format === 'glb'
      ? loadMesh(canvas, absolute, report)
      : loadSplats(canvas, absolute, format, manifest, report, signal))
    if (signal.aborted) loaded.dispose()
    signal.throwIfAborted()
    this.loaded = loaded

    const { initialCameraPosition: position, initialCameraLookAt: target } = manifest?.viewer ?? {}
    if (useManifestCamera && position && target) this.startDirection = minus(position, target)
    const exact = manifestUp(manifest)
    if (exact) this.exactUp = exact
    this.front = manifestFront(manifest)
    this.floor.visible = ring
    this.measure()
    this.frame(exact ? 'auto' : manifestUpAxis(manifest))
    await loaded.settle()
    signal.throwIfAborted()
    this.observer.observe(this.host)
    this.sight.observe(this.host)
    this.paint()
  }

  /** Goes back to the first view, with this direction up. */
  frame(up: UpChoice) {
    if (!this.loaded) return
    this.up = up
    const vectorUp = up === 'auto' ? this.exactUp : UP_VECTORS[up]
    this.homeDirection = (up === '+y' && this.startDirection) || viewDirection(vectorUp, this.front)
    this.table = tableUnder(this.loaded.subject, vectorUp, this.homeDirection)
    this.shape = outline(this.table, this.loaded.subject.points)
    this.shapeInRadii = this.shape.map((pair) => pair.map((v) => v / this.table.radius) as Outline[number])
    this.foot = footOf(this.table, this.loaded.subject.points)
    this.floor.place(this.table, this.foot)
    this.loaded.light(this.table)

    const { radius } = this.loaded.subject.bounds
    this.camera.up.set(...vectorUp)
    this.camera.near = Math.max(radius * 0.001, 0.001)
    this.camera.far = Math.max(radius * 100, 100)
    this.camera.updateProjectionMatrix()
    // OrbitControls reads camera.up only once, when it is created.
    const orientation = this.controls as unknown as { _quat: THREE.Quaternion; _quatInverse: THREE.Quaternion }
    orientation._quat?.setFromUnitVectors(this.camera.up, new THREE.Vector3(0, 1, 0))
    orientation._quatInverse?.copy(orientation._quat).invert()
    this.controls.minDistance = radius * 0.05
    this.controls.maxDistance = radius * 20

    this.touched = false
    this.goHome()
    this.look(this.home)
  }

  setTurning(turning: boolean) {
    this.controls.autoRotate = turning
    this.wake()
  }

  setRing(visible: boolean) {
    if (this.floor.visible === visible) return
    this.floor.visible = visible
    this.refit()
  }

  setColours(colours: FloorColours) {
    this.floor.colour(colours)
    this.guideColour.setRGB(colours.ink[0], colours.ink[1], colours.ink[2], THREE.SRGBColorSpace)
    this.redraw()
  }

  /** The box around the scene and its axes. */
  setGuides(visible: boolean) {
    for (const guide of this.guides) {
      this.scene.remove(guide)
      guide.dispose()
    }
    this.guides = []
    if (visible && this.loaded) {
      const { min, max, radius } = this.loaded.subject.bounds
      const box = new THREE.Box3Helper(new THREE.Box3(vector(min), vector(max)))
      // The same object, so that the box follows the theme.
      ;(box.material as THREE.LineBasicMaterial).color = this.guideColour
      // In a corner, because the scene would hide them in the middle. Red is X, green Y and blue Z.
      const axes = new THREE.AxesHelper(radius * 0.5)
      axes.setColors(0xd92d20, 0x2c9a5b, 0x2f6fde)
      axes.position.set(...min)
      axes.renderOrder = 1
      this.guides = [box, axes]
      this.scene.add(box, axes)
    }
    this.redraw()
  }

  /** Null for splats. */
  get looks() {
    return this.loaded?.looks ?? null
  }

  /** Where the scene has its top now. */
  get upNow(): Vec3 {
    return this.camera.up.toArray()
  }

  setLook(look: Look, wires: boolean) {
    this.looks?.show(look)
    this.looks?.setWires(wires, this.guideColour)
    this.redraw()
  }

  /** Moves the camera for a key. Returns false when the key means nothing here. */
  press(key: string): boolean {
    const { camera, controls } = this
    const offset = camera.position.clone().sub(controls.target)
    const side = new THREE.Vector3().crossVectors(camera.up, offset).normalize()
    const step = Math.PI / 24
    const lean = camera.up.angleTo(offset)
    if (key === 'ArrowLeft') offset.applyAxisAngle(camera.up, -step)
    else if (key === 'ArrowRight') offset.applyAxisAngle(camera.up, step)
    else if (key === 'ArrowUp') offset.applyAxisAngle(side, -Math.min(step, lean - 0.05))
    else if (key === 'ArrowDown') offset.applyAxisAngle(side, Math.min(step, Math.PI - 0.05 - lean))
    else if (key === '+' || key === '=') offset.multiplyScalar(0.9)
    else if (key === '-') offset.multiplyScalar(1.1)
    else return false
    this.grab()
    camera.position.copy(controls.target).add(offset)
    this.wake()
    return true
  }

  getCamera = (): View => ({
    position: this.camera.position.toArray(),
    target: this.controls.target.toArray(),
  })

  applyCamera = (view: View) => {
    this.takeOver()
    this.look(view)
    this.following = true
  }

  onChange = (listener: (view: View) => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getHome = (): HomeFrame => {
    const { position, target } = this.home
    const { right, up, front } = this.table
    return { target, axes: [right, up, front], distance: Math.hypot(...minus(position, target)) }
  }

  setFront = (front: Vec3) => {
    this.front = front
    this.frame(this.up)
  }

  /** A picture of the present view without the turntable and without a background. */
  async takePicture(): Promise<Omit<Snapshot, 'key' | 'savedAt'> | null> {
    if (!this.loaded) return null
    const parts = [this.floor, ...this.guides].filter((part) => part.visible)
    parts.forEach((part) => (part.visible = false))
    this.loaded.draw(true)
    // The browser clears the drawing after this task, so copy it before anything waits.
    const copy = copyCanvas(this.canvas)
    parts.forEach((part) => (part.visible = true))
    this.loaded.draw(true)
    this.wake()

    const cut = copy && findSubject(copy)
    if (!cut) return null
    const { floor } = this.see(copy.width, copy.height)
    const scale = Math.min(1, SNAPSHOT_SIZE / Math.max(cut.width, cut.height))
    const trimmed = copyCanvas(copy, cut, scale)
    if (!trimmed) return null
    clearHaze(trimmed)
    const picture = await new Promise<Blob | null>((resolve) => trimmed.toBlob(resolve, 'image/webp', 0.9))
    return (
      picture && {
        picture,
        width: trimmed.width,
        height: trimmed.height,
        floor: cut.touchesEdge ? null : placeFloor(floor, scale, cut.x, cut.y),
        foot: this.foot,
      }
    )
  }

  dispose() {
    this.cancel.abort()
    cancelAnimationFrame(this.request)
    this.observer.disconnect()
    this.sight.disconnect()
    document.removeEventListener('visibilitychange', this.redraw)
    this.listeners.clear()
    this.setGuides(false)
    this.loaded?.dispose()
    this.loaded = null
    this.floor.dispose()
    this.controls.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.host.replaceChildren()
  }

  /** The closest view from a direction that shows the scene and the ring. */
  private fit(direction: Vec3): View {
    const { width, height } = this
    return fitView(this.table, this.shape, direction, { width, height, ring: this.floor.visible })
  }

  private goHome() {
    this.home = this.fit(this.homeDirection)
    this.events.onFirstView(floorLevel(this.table, this.home))
  }

  /** Finds the first view again for a new size. A camera nobody touched keeps its direction. */
  private refit() {
    this.goHome()
    const { position, target } = this.getCamera()
    if (!this.touched) this.look(this.fit(minus(position, target)))
    this.redraw()
  }

  private look({ position, target }: View) {
    const { controls } = this
    const { autoRotate } = controls
    controls.autoRotate = false
    controls.enableDamping = false
    // Without damping, this uses up what is left of the last swing.
    controls.update()
    this.camera.position.set(...position)
    controls.target.set(...target)
    controls.update()
    controls.enableDamping = true
    controls.autoRotate = autoRotate
    this.redraw()
  }

  private takeOver() {
    this.touched = true
    this.events.onTakeOver()
  }

  /** A person moves the camera here, so stages that still swing or turn must stop at once. */
  private readonly grab = () => {
    this.takeOver()
    this.tell()
  }

  private tell() {
    this.listeners.forEach((listener) => listener(this.getCamera()))
  }

  private readonly onMove = () => {
    this.moved = true
    this.following = false
    this.redraw()
  }

  /** The size in pixels also changes when the page is zoomed or the window moves to another screen. */
  private readonly watchRatio = () => {
    const onChange = () => {
      this.resize()
      this.watchRatio()
    }
    window
      .matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
      .addEventListener('change', onChange, { once: true, signal: this.cancel.signal })
  }

  /** Takes over the size of the element. Returns false when it is the same as before. */
  private measure(): boolean {
    // An element can begin in the middle of a pixel. The canvas must not, or everything in it is blurred.
    const ratio = window.devicePixelRatio
    const snap = (value: number) => Math.round(value * ratio) / ratio
    const { left, top, right, bottom } = this.host.getBoundingClientRect()
    const width = Math.max(1, snap(right) - snap(left))
    const height = Math.max(1, snap(bottom) - snap(top))
    const { canvas } = this
    canvas.style.cssText = `position:absolute;left:${snap(left) - left}px;top:${snap(top) - top}px;width:${width}px;height:${height}px;touch-action:none`
    if (width === this.width && height === this.height && ratio === this.ratio) return false
    this.width = width
    this.height = height
    this.ratio = ratio
    this.renderer.setPixelRatio(Math.min(2, ratio))
    this.floor.sharpen(this.renderer.getPixelRatio())
    // Whole pixels in spite of rounding.
    this.renderer.setSize(width + 1e-3, height + 1e-3, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    return true
  }

  private readonly resize = () => {
    if (!this.loaded || !this.measure()) return
    this.refit()
    // A new size empties the canvas, so do not wait for the next frame.
    this.paint()
  }

  private readonly redraw = () => {
    this.changed = true
    this.wake()
  }

  /** Draws until nothing changes any more. A still scene, or one that is scrolled away, costs nothing. */
  private wake() {
    if (this.request || !this.loaded || !this.inSight || this.cancel.signal.aborted) return
    this.request = requestAnimationFrame(this.tick)
  }

  private readonly tick = (now: number) => {
    this.request = 0
    const seconds = this.previous ? Math.min((now - this.previous) / 1000, 0.1) : 0
    const moving = this.controls.update(seconds)
    const waiting = this.paint()
    const going = moving || waiting || this.controls.autoRotate
    this.previous = going ? now : 0
    if (going) this.wake()
  }

  /** Returns whether another frame must follow. */
  private paint(): boolean {
    if (!this.loaded) return false
    const { changed, moved } = this
    this.changed = false
    this.moved = false
    if (changed) this.events.onView(this.see(this.width, this.height))
    const waiting = this.loaded.draw(changed)
    if (moved && !this.following) this.tell()
    return waiting
  }

  private see(width: number, height: number): SeenTable {
    const { camera, table } = this
    camera.updateMatrixWorld()
    const { elements } = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).toArray()
    const view = floorView(table, { matrix: elements, position: camera.position.toArray(), right }, width, height)
    return { ...view, outline: this.shapeInRadii, width, height }
  }
}
