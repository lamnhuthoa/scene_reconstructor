import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { CameraController, CameraLink } from '../components/stage/cameraLink'
import StageTools from '../components/stage/StageTools'
import StageView from '../components/stage/StageView'
import Turntable from '../components/stage/Turntable'
import { useSceneStage } from '../components/stage/useSceneStage'
import {
  along,
  Bounds,
  boundsOfPoints,
  cross,
  dot,
  FALLBACK_BOUNDS,
  FIELD_OF_VIEW,
  fitView,
  floorLevel,
  footOf,
  HomeFrame,
  intoFrame,
  manifestFront,
  manifestUp,
  manifestUpAxis,
  minus,
  nextUpAxis,
  outline,
  Outline,
  outOfFrame,
  RING_REACH,
  roomAround,
  shadowOf,
  Table,
  tableUnder,
  unit,
  UP_AXES,
  UP_VECTORS,
  Vec3,
  View,
  viewDirection,
} from '../lib/framing'
import { removeSnapshot, saveSnapshot, Snapshot, SNAPSHOT_LIMIT, SnapshotStore, useSnapshot } from '../lib/snapshots'
import {
  drawnFloor,
  floorView,
  headingOf,
  isCovered,
  markLine,
  markPlate,
  onRing,
  placeFloor,
  project,
  signedTurn,
  turnOf,
} from '../lib/turntable'
import { SceneManifest } from '../types'

/* A browser without WebGL, and the library that draws splats */

const lab = vi.hoisted(() => ({ gone: false, ratios: [] as number[] }))

vi.mock('three', async (original) => ({
  ...(await original<typeof import('three')>()),
  WebGLRenderer: class {
    domElement = document.createElement('canvas')
    ratio = 1
    setPixelRatio = (ratio: number) => void lab.ratios.push((this.ratio = ratio))
    getPixelRatio = () => this.ratio
    setClearColor() {}
    setSize() {}
    render() {}
    dispose() {}
    forceContextLoss() {}
  },
}))

vi.mock('@mkkellogg/gaussian-splats-3d', () => {
  /** Like the one of the library: it ignores what `await` passes as the second function. */
  class AbortablePromise {
    constructor(private readonly promise: Promise<void>) {}
    then = (onResolve: () => void) => new AbortablePromise(this.promise.then(onResolve))
    catch = (onFail: (error: unknown) => void) => new AbortablePromise(this.promise.catch(onFail))
  }
  class Viewer {
    sortRunning = false
    sortPromise = null
    renderNextFrame = false
    addSplatScene = () =>
      new AbortablePromise(lab.gone ? Promise.reject(new Error('Could not load file')) : Promise.resolve())
    getSplatMesh = () => ({ getSplatCount: () => 0, getSplatCenter: () => undefined })
    runSplatSort = async () => true
    shouldRender = () => false
    update() {}
    render() {}
    dispose = async () => undefined
  }
  const names = { None: 0, OnChange: 0, Instant: 0, Ply: 0, Splat: 1, KSplat: 2 }
  return { Viewer, LogLevel: names, RenderMode: names, SceneRevealMode: names, SceneFormat: names }
})

class Watcher {
  constructor(private readonly look: () => void) {}
  observe = () => this.look()
  unobserve() {}
  disconnect() {}
}

/** A stage with its tools, as the pages have them. */
function Scene() {
  const stage = useSceneStage({ url: '/scene.ply', format: 'ply' })
  return createElement('div', null, createElement(StageView, { stage }), createElement(StageTools, { stage }))
}

function openScene(gone = false) {
  lab.gone = gone
  vi.stubGlobal('ResizeObserver', Watcher)
  vi.stubGlobal('IntersectionObserver', class extends Watcher { observe = () => undefined })
  const screens: (() => void)[] = []
  window.matchMedia = ((query: string) => ({
    matches: query.includes('reduce'),
    addEventListener: (_: string, listener: () => void) => screens.push(listener),
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia
  return { ...render(createElement(Scene)), screens }
}

test('a splat file that cannot be loaded says so, and can be tried again', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  openScene(true)
  expect(await screen.findByRole('alert')).toHaveTextContent('The scene could not be opened')
  expect(screen.queryByRole('toolbar')).toBeNull()
  lab.gone = false
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('toolbar', { name: 'View' })).toBeInTheDocument()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('every word on a tool is in its name, the short one too', async () => {
  Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true })
  openScene()
  const tools = within(await screen.findByRole('toolbar')).getAllByRole('button')
  expect(tools).toHaveLength(7)
  for (const tool of tools) {
    const name = tool.getAttribute('aria-label')!.toLowerCase()
    for (const word of tool.querySelectorAll('span')) expect(name).toContain(word.textContent!.toLowerCase())
  }
})

test('the focus goes into full screen with the tools, and comes back', async () => {
  Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true })
  let shown: Element | null = null
  Object.defineProperty(document, 'fullscreenElement', { get: () => shown, configurable: true })
  const show = (element: Element | null) => {
    shown = element
    act(() => void document.dispatchEvent(new Event('fullscreenchange')))
  }
  const { container } = openScene()
  const outside = within(await screen.findByRole('toolbar')).getByRole('button', { name: 'Full screen' })
  const stage = container.querySelector<HTMLElement>('[data-ready]')!
  stage.requestFullscreen = async () => show(stage)

  outside.focus()
  fireEvent.click(outside)
  expect(document.activeElement).toHaveAccessibleName('Full screen')
  expect(stage).toContainElement(document.activeElement as HTMLElement)
  expect(outside.closest('[inert]')).not.toBeNull()

  show(null)
  expect(document.activeElement).toBe(outside)
  expect(outside.closest('[inert]')).toBeNull()
})

test('the picture stays sharp on a screen with other pixels', async () => {
  vi.stubGlobal('devicePixelRatio', 1)
  lab.ratios.length = 0
  const { screens } = openScene()
  await screen.findByRole('toolbar')
  expect(lab.ratios).toEqual([1])
  for (const [ratio, used] of [[1.5, 1.5], [3, 2]]) {
    vi.stubGlobal('devicePixelRatio', ratio)
    screens[screens.length - 1]()
    expect(lab.ratios.pop()).toBe(used)
  }
  expect(lab.ratios).toEqual([1])
})

test('another backdrop changes the colours behind the scene, and not those of the words over it', async () => {
  const { container } = openScene()
  const tool = within(await screen.findByRole('toolbar')).getByRole('button', { name: /^Backdrop/ })
  for (const name of ['grey', 'white', 'dark']) {
    fireEvent.click(tool)
    const layer = container.querySelector(`.backdrop-${name}`)!
    expect(layer).toContainElement(screen.getByRole('application'))
    expect(screen.getByText(`Backdrop: ${name}`).closest(`.backdrop-${name}`)).toBeNull()
  }
})

test('waiting is not shown in the colour of a running build', () => {
  const { container, rerender } = render(createElement(Turntable, { state: 'waiting', label: 'Loading' }))
  expect(container.querySelectorAll('.ring-mark')).toHaveLength(0)
  expect(container.querySelectorAll('.is-swelling')).toHaveLength(28)
  rerender(createElement(Turntable, { state: 'running', marks: 48 }))
  expect(container.querySelectorAll('.ring-mark')).toHaveLength(48)
})

test('the light falls on the ring, also when the floor belongs to the page', () => {
  vi.stubGlobal('ResizeObserver', Watcher)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('turntable-rig') ? new DOMRect(0, 200, 600, 200) : new DOMRect(0, 100, 800, 800)
  })
  const style = document.head.appendChild(document.createElement('style'))
  style.textContent = '.bg-floor, .turntable { background-image: url(x) } .\\!bg-none { background-image: none !important }'
  const lightOf = (element: Element) => parseFloat((element as HTMLElement).style.getPropertyValue('--light'))

  const own = render(createElement(Turntable)).container.querySelector('.turntable')!
  // A little above the middle of the ring's box, which is at a quarter of the floor.
  expect(lightOf(own)).toBeGreaterThan(20)
  expect(lightOf(own)).toBeLessThan(25)

  const { container } = render(createElement('section', { className: 'bg-floor' }, createElement(Turntable, { className: '!bg-none' })))
  expect(lightOf(container.querySelector('section')!)).toBe(lightOf(own))
  expect(lightOf(container.querySelector('.turntable')!)).toBeNaN()
  style.remove()
})

/* Which way is up */

test('the manifest can choose the up axis', () => {
  const manifest = (cameraUp?: [number, number, number]) => ({ viewer: { cameraUp } }) as SceneManifest
  expect(manifestUpAxis(manifest([0, -1, 0]))).toBe('-y')
  expect(manifestUpAxis(manifest([0, -1, -0.6]))).toBe('+y')
  expect(manifestUpAxis(null)).toBe('+y')
})

test('the manifest can give the exact up direction', () => {
  const manifest = (up: unknown) => ({ viewer: { up } }) as SceneManifest
  expect(manifestUp(manifest([0, -3, -4]))).toEqual([0, -0.6, -0.8])
  for (const up of [undefined, null, [0, 0, 0], [1, 2], ['a', 0, 1]]) expect(manifestUp(manifest(up))).toBeNull()
  expect(nextUpAxis('auto')).toBe('+y')
  // The camera looks slightly down, wherever up is.
  expect(dot(viewDirection([0, -0.6, -0.8]), [0, -0.6, -0.8])).toBeCloseTo(0.4 / Math.hypot(0.9, 0.4, 0.3), 5)
})

/* The first view */

const UPS: Vec3[] = [...UP_AXES.map((axis) => UP_VECTORS[axis]), [0, -0.6, -0.8]]
const STAGES = [
  [1400, 500],
  [980, 760],
  [600, 600],
  [390, 430],
  [280, 240],
  [360, 900],
]

/** Where a camera draws a place, from -1 to 1 like WebGL, and how far away it is. */
function see(view: View, up: Vec3, width: number, height: number) {
  const ahead = unit(minus(view.target, view.position))
  const right = unit(cross(ahead, up))
  const upward = cross(right, ahead)
  const tall = Math.tan((FIELD_OF_VIEW * Math.PI) / 360)
  return (place: Vec3) => {
    const offset = minus(place, view.position)
    const depth = dot(offset, ahead)
    return { x: dot(offset, right) / depth / tall / (width / height), y: dot(offset, upward) / depth / tall, depth }
  }
}

function ringPlaces(table: Table, reach = RING_REACH): Vec3[] {
  return Array.from({ length: 36 }, (_, i) => {
    const angle = (i * Math.PI) / 18
    const flat = along(table.center, table.right, Math.sin(angle) * table.radius * reach)
    return along(flat, table.front, Math.cos(angle) * table.radius * reach)
  })
}

const HEAD: Bounds = { min: [-1, 0, -0.8], max: [1, 3, 0.8], center: [0, 1.5, 0], radius: 2 }

test.each(STAGES)('the ring and the scene fit on a stage of %d x %d, with room around them', (width, height) => {
  for (const up of UPS) {
    const table = tableUnder({ bounds: FALLBACK_BOUNDS, points: [] }, up, viewDirection(up))
    const view = fitView(table, outline(table, []), viewDirection(up), { width, height, ring: true })
    const look = see(view, up, width, height)
    const room = roomAround(width, height, true)
    const top = along(table.center, up, table.height)
    const places = [...ringPlaces(table), top].map(look)
    for (const { x, y, depth } of places) {
      expect(depth).toBeGreaterThan(0)
      expect(Math.abs(x)).toBeLessThan(1 - (2 * room.side) / width + 0.002)
      expect(y).toBeGreaterThan(-1 + (2 * room.bottom) / height - 0.002)
      expect(y).toBeLessThan(1 - (2 * room.top) / height + 0.002)
    }
    // The camera stands above the scene and the ring is in the middle.
    expect(dot(minus(view.position, table.center), up)).toBeGreaterThan(0)
    expect(look(table.center).x).toBeCloseTo(0, 5)
    // The light falls there.
    expect(floorLevel(table, view)).toBeCloseTo((1 - look(table.center).y) / 2, 5)
    // It is as close as it can be: something touches the free space.
    const used = Math.max(
      ...places.map(({ x }) => Math.abs(x) / (1 - (2 * room.side) / width)),
      ...places.map(({ y }) => (y + 1 - (2 * room.bottom) / height) / (2 - (2 * room.bottom + 2 * room.top) / height)),
    )
    expect(used).toBeGreaterThan(0.9)
  }
})

test('without the ring the scene is larger', () => {
  const table = tableUnder({ bounds: HEAD, points: [] }, [0, 1, 0], [0, 0.4, 1])
  const size = { width: 900, height: 700 }
  const distance = (ring: boolean) => {
    const { position, target } = fitView(table, outline(table, []), [0, 0.4, 1], { ...size, ring })
    return Math.hypot(...minus(position, target))
  }
  expect(distance(false)).toBeLessThan(distance(true))
})

test('a view from straight above still has a finite target', () => {
  const table = tableUnder({ bounds: HEAD, points: [] }, [0, 1, 0], [0, 1, 0])
  const view = fitView(table, outline(table, []), [0, 1, 0.0001], { width: 800, height: 600, ring: true })
  expect([...view.position, ...view.target].every(Number.isFinite)).toBe(true)
})

/* The turntable under a scene */

test('the ring lies under the scene, at right angles to every up direction', () => {
  const table = tableUnder({ bounds: HEAD, points: [] }, [0, 1, 0], [0.3, 0.4, 0.9])
  expect(table.center).toEqual([0, 0, 0])
  expect(table.radius).toBeCloseTo(1.3)
  expect(table.height).toBeCloseTo(3)
  for (const up of UPS) {
    const { front, right, center } = tableUnder({ bounds: HEAD, points: [] }, up, viewDirection(up))
    for (const v of [dot(front, up), dot(right, up), dot(front, right)]) expect(v).toBeCloseTo(0, 6)
    expect(dot(minus(HEAD.center, center), up)).toBeGreaterThan(0)
  }
})

test('a scene that leans in its box still stands on the ring', () => {
  const up = unit([0.3, 1, 0])
  const side = unit([1, -0.3, 0])
  // A thin post along `up`, so its box is much wider than the post.
  const points = Array.from({ length: 400 }, (_, i) => along(along([0, 0, 0], up, i / 100), side, (i % 5) * 0.02))
  const table = tableUnder({ bounds: boundsOfPoints(points)!, points }, up, viewDirection(up))
  expect(table.height).toBeLessThan(4.1)
  expect(Math.abs(dot(table.center, up))).toBeLessThan(0.1)
})

test('stray splats do not decide the size', () => {
  const points: Vec3[] = Array.from({ length: 1000 }, (_, i) => [(i % 10) / 10, (i % 7) / 7, (i % 3) / 3])
  points.push([900, 0, 0], [0, -900, 0], [NaN, 0, 0])
  const bounds = boundsOfPoints(points)!
  expect(Math.max(...bounds.max)).toBeLessThan(1)
  expect(Math.min(...bounds.min)).toBe(0)
  expect(boundsOfPoints([[NaN, 0, 0]])).toBeNull()
})

test('the outline follows the scene and forgets what lies outside', () => {
  const table = tableUnder({ bounds: HEAD, points: [] }, [0, 1, 0], [0, 0, 1])
  const shape = outline(table, [[0.9, 0.05, 0], [0, 2.95, 0.2], [50, 1, 0], [0, 40, 0]], 10)
  expect(shape).toHaveLength(4)
  expect(shape[0]).toEqual([0, 0.9])
  expect(shape[3][0]).toBeCloseTo(3)
  expect(shape[3][1]).toBeCloseTo(0.2)
  // The tip of a roof lies above the bounds, but still belongs to the scene.
  expect(Math.max(...outline(table, [[0, 1, 0], [0, 3.3, 0]], 10).map(([height]) => height))).toBeCloseTo(3.3)
})

test('the shadow lies under the foot of the scene, also beside the middle, and ends before the marks', () => {
  const table = tableUnder({ bounds: HEAD, points: [] }, [0, 1, 0], [0, 0, 1])
  // A small foot to the right, under a wide head.
  const low = Array.from({ length: 200 }, (_, i): Vec3 => [0.6 + 0.2 * Math.sin(i), 0.1, 0.2 * Math.cos(i)])
  const wide = Array.from({ length: 200 }, (_, i): Vec3 => [Math.sin(i), 2, Math.cos(i)])
  const foot = footOf(table, [...low, ...wide, [-1, 0.1, 0]])
  expect(foot.x).toBeCloseTo(0.6 / 1.3, 1)
  expect(foot.z).toBeCloseTo(0, 1)
  expect(foot.reach).toBeCloseTo(0.2 / 1.3, 1)
  for (const place of [foot, { x: 0, z: 0, reach: 0.77 }, { x: 0.5, z: 0.4, reach: 0.4 }]) {
    const { reach, dark } = shadowOf(place)
    expect(Math.hypot(place.x, place.z) + reach).toBeLessThan(1)
    expect(dark).toBeGreaterThan(0)
    expect(dark).toBeLessThan(1)
  }
  expect(footOf(table, wide)).toEqual({ x: 0, z: 0, reach: 0.5 })
})

/* Degrees */

test('turns count from 0 to 359, and to both sides', () => {
  expect(turnOf(-30)).toBe(330)
  expect(turnOf(725)).toBe(5)
  expect(signedTurn(350)).toBe(-10)
  expect(signedTurn(170)).toBe(170)
})

test('the heading is 0 at the first view and grows when the camera moves to the right', () => {
  const table = tableUnder({ bounds: HEAD, points: [] }, [0, 1, 0], [0, 0.5, 1])
  // A camera in front looks along -z, so its right is +x. A quarter turn later it stands at +x.
  expect(headingOf(table, [1, 0, 0])).toBeCloseTo(0)
  expect(headingOf(table, [0, 0, -1])).toBeCloseTo(90)
  expect(headingOf(table, [-1, 0, 0])).toBeCloseTo(180)
  expect(headingOf(table, [0, 0, 1])).toBeCloseTo(270)
})

/* The ring in a picture */

test('a drawn ring is level, even on both sides and larger in front', () => {
  const floor = drawnFloor(1.7, 5.4)
  const [front, right, back, left] = [0, 90, 180, 270].map((degrees) => onRing(floor, degrees)!)
  expect(project(floor, 0, 0)).toEqual([0, 0])
  expect(right[0]).toBeCloseTo(-left[0])
  expect(right[1]).toBeCloseTo(left[1])
  expect(front[0]).toBeCloseTo(0)
  expect(front[1]).toBeGreaterThan(-back[1])
  expect(right[0]).toBeCloseTo(1)
})

test('a floor moves with its picture', () => {
  const floor = drawnFloor(1.7, 5.4)
  const [x, y] = onRing(floor, 40)!
  const [px, py] = onRing(placeFloor(placeFloor(floor, 100), 2, -30, 10), 40)!
  expect(px).toBeCloseTo((x * 100 + 30) * 2)
  expect(py).toBeCloseTo((y * 100 - 10) * 2)
})

test('the floor of a camera agrees with the camera', () => {
  const [width, height] = [900, 600]
  const up: Vec3 = [0, 1, 0]
  const table = tableUnder({ bounds: HEAD, points: [] }, up, [0.3, 0.4, 0.9])
  const view = fitView(table, outline(table, []), [0.8, 0.5, 0.4], { width, height, ring: true })
  const ahead = unit(minus(view.target, view.position))
  const right = unit(cross(ahead, up))
  const upward = cross(right, ahead)
  // Projection times view, column by column, as Three.js keeps it.
  const tall = 1 / Math.tan((FIELD_OF_VIEW * Math.PI) / 360)
  const rows = [
    [...right.map((v) => (v * tall * height) / width), (-dot(right, view.position) * tall * height) / width],
    [...upward.map((v) => v * tall), -dot(upward, view.position) * tall],
    [0, 0, 0, 0],
    [...ahead, -dot(ahead, view.position)],
  ]
  const matrix = [0, 1, 2, 3].flatMap((column) => rows.map((row) => row[column]))
  const { floor, heading, eye } = floorView(table, { matrix, position: view.position, right }, width, height)

  const look = see(view, up, width, height)
  ringPlaces(table, 1).forEach((place, i) => {
    const { x, y } = look(place)
    // The places start at the 0 mark, and the floor counts from the viewer.
    const [px, py] = onRing(floor, i * 10 - heading)!
    expect(px).toBeCloseTo(((x + 1) * width) / 2, 4)
    expect(py).toBeCloseTo(((1 - y) * height) / 2, 4)
  })
  expect(heading).toBeCloseTo(turnOf(((Math.atan2(0.8, 0.4) - Math.atan2(0.3, 0.9)) * 180) / Math.PI), 4)
  expect(eye[0]).toBeCloseTo(0, 6)
  expect(eye[1]).toBeGreaterThan(0)
  expect(eye[2]).toBeGreaterThan(1)
})

test('numbers behind the scene are hidden, others are not', () => {
  const eye: Vec3 = [0, 1.7, 5.4]
  const drum = (height: number): Outline => Array.from({ length: 20 }, (_, i) => [(height * i) / 19, 0.77])
  const covered = (degrees: number, height = 2) => isCovered(eye, degrees, drum(height))
  expect(covered(180)).toBe(true)
  expect(covered(0)).toBe(false)
  expect(covered(90)).toBe(false)
  expect(covered(270)).toBe(false)
  // One can look over a flat scene, past a pointed one from above, and see the whole floor from below.
  expect(covered(180, 0.05)).toBe(false)
  const cone: Outline = Array.from({ length: 20 }, (_, i) => [i / 10, 0.77 * (1 - i / 20)])
  expect([0, 90, 180].map((degrees) => isCovered([0, 5.5, 0.1], degrees, cone))).toEqual([false, false, false])
  expect(isCovered([0, -1.7, 5.4], 180, drum(2))).toBe(false)
})

test('places behind the camera are left out', () => {
  const inside = drawnFloor(0.3, 0.4)
  expect(onRing(inside, 0)).toBeNull()
  expect(onRing(inside, 180)).not.toBeNull()
  expect(markLine(inside, 0, [1, 1.1])).toBe('')
  expect(markPlate(drawnFloor(1.7, 5.4), 20, [1, 1.1], 2)).toMatch(/^M[^M]*Z$/)
})

/* One camera for two stages */

const FRAME: HomeFrame = { target: [1, 2, 3], axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], distance: 4 }
const LYING: HomeFrame = { target: [-5, 0, 0], axes: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], distance: 10 }

function fakeStage(home: HomeFrame) {
  const listeners = new Set<(view: View) => void>()
  const start = outOfFrame(home, { position: [0, 0, 1], target: [0, 0, 0] })
  let view = start
  const applied = vi.fn()
  const setFront = vi.fn()
  const controller: CameraController = {
    getCamera: () => view,
    applyCamera: (next) => {
      view = next
      applied(next)
      // A careless stage that reports every move. The link must not send it back.
      listeners.forEach((listener) => listener(next))
    },
    onChange: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getHome: () => home,
    setFront,
  }
  const move = (next: View) => {
    view = next
    listeners.forEach((listener) => listener(next))
  }
  return { controller, move, applied, setFront, start }
}

test('a view survives the way through another frame', () => {
  const view: View = { position: [4, 5, 6], target: [1, 0, 2] }
  const back = outOfFrame(LYING, intoFrame(LYING, view))
  back.position.forEach((v, i) => expect(v).toBeCloseTo(view.position[i]))
  back.target.forEach((v, i) => expect(v).toBeCloseTo(view.target[i]))
})

test('stages in one frame see exactly the same, without an echo', () => {
  const link = new CameraLink(true)
  const [a, b] = [fakeStage(FRAME), fakeStage(LYING)]
  link.join(a.controller)
  const leave = link.join(b.controller)
  expect(b.controller.getCamera()).toEqual(a.start)
  expect(a.applied).not.toHaveBeenCalled()

  const view: View = { position: [9, 9, 9], target: [0, 1, 0] }
  a.move(view)
  expect(b.controller.getCamera()).toEqual(view)
  expect(a.applied).not.toHaveBeenCalled()
  expect(b.applied).toHaveBeenCalledTimes(2)

  leave()
  a.move(a.start)
  expect(b.controller.getCamera()).toEqual(view)
})

test('the rings of stages in one frame agree on the front', () => {
  for (const [sameFrame, told] of [
    [true, [[FRAME.axes[2]]]],
    [false, []],
  ] as const) {
    const link = new CameraLink(sameFrame)
    const [a, b] = [fakeStage(FRAME), fakeStage({ ...FRAME, axes: [[0, 0, -1], [0, 1, 0], [1, 0, 0]] })]
    link.join(a.controller)
    link.join(b.controller)
    expect(a.setFront).not.toHaveBeenCalled()
    expect(b.setFront.mock.calls).toEqual(told)
  }
})

test('stages with their own frames share the direction and the relative distance', () => {
  const link = new CameraLink(false)
  const [a, b] = [fakeStage(FRAME), fakeStage(LYING)]
  link.join(a.controller)
  link.join(b.controller)
  // Both are at home.
  b.controller.getCamera().position.forEach((v, i) => expect(v).toBeCloseTo(b.start.position[i]))
  // Twice as far away, from the right.
  a.move({ position: [1 + 8, 2, 3], target: [1, 2, 3] })
  expect(b.controller.getCamera().position.map((v) => Math.round(v))).toEqual([-5, 20, 0])
})

test('a stage that opens later starts from the last view', () => {
  const link = new CameraLink(true)
  const [a, b] = [fakeStage(FRAME), fakeStage(FRAME)]
  const leave = link.join(a.controller)
  const view: View = { position: [7, 7, 7], target: [0, 0, 0] }
  a.move(view)
  leave()
  link.join(b.controller)
  expect(b.controller.getCamera()).toEqual(view)
})

/* Pictures of scenes */

function fakeStore(): SnapshotStore & { entries: Map<string, Snapshot> } {
  const entries = new Map<string, Snapshot>()
  return {
    entries,
    get: async (key) => entries.get(key),
    put: async (snapshot) => void entries.set(snapshot.key, snapshot),
    remove: async (key) => void entries.delete(key),
    keys: async () => [...entries.values()].sort((a, b) => a.savedAt - b.savedAt).map(({ key }) => key),
  }
}

const snapshot = (key: string, savedAt: number): Snapshot => ({
  key,
  savedAt,
  picture: new Blob(['x']),
  width: 640,
  height: 480,
  floor: null,
  foot: { x: 0, z: 0, reach: 0.5 },
})

const revoked: string[] = []
beforeEach(() => {
  let count = 0
  revoked.length = 0
  URL.createObjectURL = () => `blob:${++count}`
  URL.revokeObjectURL = (url) => void revoked.push(url)
})

test('only the newest pictures are kept', async () => {
  const store = fakeStore()
  for (let i = 0; i < SNAPSHOT_LIMIT; i++) await saveSnapshot(snapshot(`scene-${i}`, i), store)
  // Looking at an old scene again makes its picture new.
  await saveSnapshot(snapshot('scene-0', 100), store)
  await saveSnapshot(snapshot('another', 101), store)
  expect(store.entries.size).toBe(SNAPSHOT_LIMIT)
  expect(store.entries.has('scene-0')).toBe(true)
  expect(store.entries.has('scene-1')).toBe(false)
  await removeSnapshot('another', store)
  expect(store.entries.has('another')).toBe(false)
})

test('a full store never reaches the viewer', async () => {
  const store = { ...fakeStore(), put: () => Promise.reject(new DOMException('full', 'QuotaExceededError')) }
  await expect(saveSnapshot(snapshot('a', 1), store)).resolves.toBeUndefined()
  // Neither does a browser without one.
  await expect(saveSnapshot(snapshot('a', 1))).resolves.toBeUndefined()
})

test('a picture gets an address, a new one when it was saved again, and gives it back', async () => {
  const store = fakeStore()
  await saveSnapshot(snapshot('a', 1), store)
  const { result, rerender, unmount } = renderHook(({ key }) => useSnapshot(key, store), {
    initialProps: { key: 'a' as string | null },
  })
  expect(result.current).toBeUndefined()
  await waitFor(() => expect(result.current).toEqual({ url: 'blob:1', width: 640, height: 480, floor: null, foot: { x: 0, z: 0, reach: 0.5 } }))
  await saveSnapshot(snapshot('a', 2), store)
  await waitFor(() => expect(result.current?.url).toBe('blob:2'))
  expect(revoked).toEqual(['blob:1'])
  rerender({ key: 'missing' })
  await waitFor(() => expect(result.current).toBeNull())
  expect(revoked).toEqual(['blob:1', 'blob:2'])
  rerender({ key: null })
  expect(result.current).toBeNull()
  unmount()
})

test('starts at the side of the first photo when the scene knows it', () => {
  const up = unit([0.1, -1, 0.2])
  const view = viewDirection(up, [0.6, 0.1, -0.8])
  // Raised as much as any other first view.
  expect(dot(view, up)).toBeCloseTo(dot(viewDirection(up), up), 1)
  const { front } = tableUnder({ bounds: FALLBACK_BOUNDS, points: [] }, up, view)
  expect(dot(front, [0.6, 0.1, -0.8])).toBeGreaterThan(0.95)
  // From straight above there is no front.
  expect(viewDirection(up, up)).toEqual(viewDirection(up))
  expect(manifestFront({ viewer: { front: [0, 0, 2] } } as SceneManifest)).toEqual([0, 0, 1])
  for (const front of [undefined, [0, 0], [0, 0, 0], [0, Number.NaN, 1], 'front']) {
    expect(manifestFront({ viewer: { front } } as never)).toBeNull()
  }
})
