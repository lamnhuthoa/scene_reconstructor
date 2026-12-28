import { KeyboardEvent, RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTheme } from '../../hooks/useTheme'
import { nextUpAxis, UpChoice } from '../../lib/framing'
import { saveSnapshot } from '../../lib/snapshots'
import { local } from '../../lib/storage'
import type { CameraLink } from './cameraLink'
import { placeDial } from './Dial'
import { Source, StageEngine } from './engine'
import type { Colour, FloorColours } from './floor'
import type { Exporter } from './export'
import { explain } from './load'
import type { LayerId, Look, ModelInfo } from './looks'

/** What stands behind the scene. The grey, white and dark ones are neutral, for judging colours.
 * On white, splats that render black are easy to tell from splats that are missing. */
export const BACKDROPS = ['stage', 'grey', 'white', 'dark'] as const
export type Backdrop = (typeof BACKDROPS)[number]

const RING_STORAGE = 'scene-reconstructor.turntable'

export interface SceneStageOptions extends Source {
  /** Turn slowly until the visitor takes over. */
  autoRotate?: boolean
  /** Keeps a picture of the first view under this key, for the home page. */
  snapshotKey?: string | null
  /** Shares the camera with other stages. */
  link?: CameraLink | null
}

/** What the tools show and do. */
export interface StageControls {
  ready: boolean
  turning: boolean
  up: UpChoice
  box: boolean
  ring: boolean
  backdrop: Backdrop
  fullscreen: boolean
  canFullscreen: boolean
  toggleTurning: () => void
  reset: () => void
  nextUp: () => void
  toggleBox: () => void
  toggleRing: () => void
  nextBackdrop: () => void
  toggleFullscreen: () => void
}

export interface ModelStage {
  info: ModelInfo
  look: Look
  /** The edges of the triangles are shown. */
  wires: boolean
}

/** A stage with one scene on it. Give it to `<StageView>`, and to `<StageTools>` wherever the page has room. */
export interface SceneStage extends StageControls {
  phase: 'loading' | 'ready' | 'error'
  /** Of the download, from 0 to 100. */
  progress: number
  error: string
  retry: () => void
  /** Says what a tool just changed, for a moment. */
  note: string
  /** Where the floor is lit, as a share of the height of the stage. */
  light: string | undefined
  /** Ways to look at a model, and what it is made of. Null for splats. */
  model: ModelStage | null
  setLook: (look: Look, wires: boolean) => void
  /** Pictures of the material laid flat, for a dialog. */
  picture: (id: LayerId) => HTMLCanvasElement | null
  uvLines: (size: number, colour: string) => HTMLCanvasElement | null
  /** Writes the model in other formats, standing as it does now. */
  exporter: () => Promise<Exporter>
  onKeyDown: (event: KeyboardEvent) => void
  root: RefObject<HTMLDivElement | null>
  host: RefObject<HTMLDivElement | null>
  dial: RefObject<HTMLDivElement | null>
}

/** Reads the colours of the ring where it lies, because the backdrop can change them. */
function readColours(element: HTMLElement): FloorColours {
  const read = (token: string): Colour => {
    // A new element each time, because a colour that changes may do so slowly.
    const probe = element.appendChild(document.createElement('i'))
    probe.style.color = `var(--${token})`
    const [r = 0, g = 0, b = 0, a = 1] = getComputedStyle(probe).color.match(/[\d.]+/g)?.map(Number) ?? []
    probe.remove()
    return [r / 255, g / 255, b / 255, a]
  }
  return { rim: read('rim'), tick: read('tick'), ink: read('ink'), shade: read('shade') }
}

const upName = (up: UpChoice) => (up === 'auto' ? 'auto' : up.replace('+', '').toUpperCase())

export function useSceneStage({
  url,
  format,
  manifestUrl,
  useManifestCamera = false,
  autoRotate = false,
  snapshotKey,
  link,
}: SceneStageOptions): SceneStage {
  const root = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const dial = useRef<HTMLDivElement>(null)
  const engine = useRef<StageEngine | null>(null)
  const { theme } = useTheme()

  const [progress, setProgress] = useState(0)
  const [phase, setPhase] = useState<SceneStage['phase']>('loading')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [up, setUp] = useState<UpChoice>('+y')
  const [turning, setTurning] = useState(false)
  const [box, setBox] = useState(false)
  const [ring, setRing] = useState(() => local.read(RING_STORAGE) !== 'off')
  const [backdrop, setBackdrop] = useState<Backdrop>('stage')
  const [fullscreen, setFullscreen] = useState(false)
  const [note, setNote] = useState('')
  const [light, setLight] = useState<string>()
  const [model, setModel] = useState<ModelStage | null>(null)

  // The scene opens with the ring as it is now. Later changes do not load it again.
  const opening = useRef({ ring, snapshotKey })
  useLayoutEffect(() => {
    opening.current = { ring, snapshotKey }
  })

  useEffect(() => {
    const element = host.current
    if (!element) return
    let active = true
    let stage: StageEngine | null = null
    setPhase('loading')
    setProgress(0)
    setBox(false)
    setTurning(false)
    setModel(null)

    async function start(element: HTMLDivElement) {
      stage = new StageEngine(
        element,
        { url, format, manifestUrl, useManifestCamera },
        {
          onProgress: setProgress,
          onView: (view) => placeDial(dial.current, view),
          onFirstView: (level) => setLight(`${Math.round(level * 100)}%`),
          onTakeOver: () => setTurning(false),
        },
      )
      await stage.open(opening.current.ring)
      if (!active) return
      engine.current = stage
      setUp(stage.up)
      const { looks } = stage
      setModel(looks && { info: looks.info, look: looks.look, wires: false })
      setPhase('ready')
    }

    start(element).catch((cause) => {
      if (!active) return
      console.error('The scene could not be opened:', cause)
      stage?.dispose()
      stage = null
      setError(explain(cause))
      setPhase('error')
    })

    return () => {
      active = false
      engine.current = null
      stage?.dispose()
    }
  }, [url, format, manifestUrl, useManifestCamera, attempt])

  // The colours come first, so that the first picture with the ring is right.
  useLayoutEffect(() => {
    if (phase === 'ready' && host.current) engine.current?.setColours(readColours(host.current))
  }, [phase, theme, backdrop])

  useEffect(() => {
    if (phase !== 'ready') return
    const { snapshotKey: key } = opening.current
    if (key) {
      engine.current
        ?.takePicture()
        .then((picture) => picture && saveSnapshot({ ...picture, key, savedAt: Date.now() }))
        // The picture is an extra.
        .catch(() => undefined)
    }
  }, [phase])

  useEffect(() => {
    if (phase !== 'ready') return
    setTurning(autoRotate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  }, [phase, autoRotate])

  useEffect(() => {
    if (phase === 'ready' && link && engine.current) return link.join(engine.current)
  }, [phase, link])

  useEffect(() => engine.current?.setTurning(turning), [turning])
  useEffect(() => engine.current?.setRing(ring), [ring, phase])
  useEffect(() => engine.current?.setGuides(box), [box])

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement !== null && document.fullscreenElement === root.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  // The focus follows the tools into full screen, and goes back to where it was.
  const opener = useRef<Element | null>(null)
  useEffect(() => {
    if (!fullscreen) return
    const [button, stage] = [opener.current, host.current]
    root.current?.querySelector<HTMLElement>('[role="toolbar"] [aria-label="Full screen"]')?.focus()
    return () => {
      const back = button instanceof HTMLButtonElement && button.isConnected ? button : stage
      back?.focus({ preventScroll: true })
    }
  }, [fullscreen])

  useEffect(() => {
    if (!note) return
    const timer = setTimeout(() => setNote(''), 1800)
    return () => clearTimeout(timer)
  }, [note])

  const onKeyDown = useCallback((event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (engine.current?.press(event.key)) event.preventDefault()
  }, [])

  return {
    phase,
    progress,
    error,
    retry: () => {
      setPhase('loading')
      setAttempt((n) => n + 1)
    },
    note,
    light,
    model,
    setLook: (look, wires) => {
      setModel(model && { ...model, look, wires })
      engine.current?.setLook(look, wires)
    },
    picture: (id) => engine.current?.looks?.picture(id) ?? null,
    uvLines: (size, colour) => engine.current?.looks?.uvLines(size, colour) ?? null,
    exporter: async () => {
      const [stage, { Exporter }] = [engine.current, await import('./export')]
      if (!stage?.looks) throw new Error('There is no model on the stage.')
      return new Exporter(stage.looks.originals, stage.upNow)
    },
    onKeyDown,
    root,
    host,
    dial,

    ready: phase === 'ready',
    turning,
    up,
    box,
    ring,
    backdrop,
    fullscreen,
    canFullscreen: document.fullscreenEnabled === true,
    toggleTurning: () => setTurning(!turning),
    reset: () => engine.current?.frame(up),
    nextUp: () => {
      const axis = nextUpAxis(up)
      setUp(axis)
      setNote(`Up is ${upName(axis)}`)
      engine.current?.frame(axis)
    },
    toggleBox: () => setBox(!box),
    toggleRing: () => {
      setRing(!ring)
      local.write(RING_STORAGE, ring ? 'off' : 'on')
    },
    nextBackdrop: () => {
      const next = BACKDROPS[(BACKDROPS.indexOf(backdrop) + 1) % BACKDROPS.length]
      setBackdrop(next)
      setNote(`Backdrop: ${next}`)
    },
    toggleFullscreen: () => {
      if (document.fullscreenElement) return void document.exitFullscreen()
      opener.current = document.activeElement
      void root.current?.requestFullscreen()
    },
  }
}

/** The tools of two stages with a shared camera as one. The first stage leads. */
export function pairStages(a: SceneStage, b: SceneStage): StageControls {
  const both = (action: 'reset' | 'nextUp' | 'toggleBox' | 'toggleRing' | 'nextBackdrop') => () => {
    a[action]()
    b[action]()
  }
  return {
    ready: a.ready && b.ready,
    turning: a.turning,
    up: a.up,
    box: a.box,
    ring: a.ring,
    backdrop: a.backdrop,
    fullscreen: false,
    canFullscreen: false,
    toggleTurning: a.toggleTurning,
    reset: both('reset'),
    nextUp: both('nextUp'),
    toggleBox: both('toggleBox'),
    toggleRing: both('toggleRing'),
    nextBackdrop: both('nextBackdrop'),
    toggleFullscreen: () => undefined,
  }
}
