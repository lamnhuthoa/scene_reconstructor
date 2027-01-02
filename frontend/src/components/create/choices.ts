import { useMemo, useState } from 'react'
import { ANGLES, hasAngle, KEEPS, MATCHING, QUALITIES } from '../../lib/choices'
import { DETAILS } from '../../lib/detail'
import { AUTO, CHOICES_STORAGE, deviceChoices, readSaved, savedDevice, usableDevice } from '../../lib/devices'
import { settingsOf, valuesFor } from '../../lib/engineOptions'
import { engineText } from '../../lib/engines'
import { local } from '../../lib/storage'
import { UploadOptions } from '../../services/api'
import { Detail, EngineOption, EngineValues, HealthResponse } from '../../types'
import { Mode } from './draft'

export { CHOICES_STORAGE }

const option = (value: string, { name, note, description = note }: { name: string; note: string; description?: string }) => ({
  value,
  label: name,
  description,
  note,
})
const QUALITY_OPTIONS = QUALITIES.map((quality) => option(String(quality.iterations), quality))
const KEEP_OPTIONS = KEEPS.map((keep) => option(keep.cutout ? 'object' : 'scene', keep))
const ANGLE_OPTIONS = ANGLES.map((angle) => option(angle.id, angle))

export interface SettingOption {
  value: string
  label: string
  description: string
  /** Shorter than the description, for one line in a narrow panel. */
  note?: string
}

export interface Setting {
  id: 'quality' | 'keep' | 'matching' | 'angle' | 'detail' | 'device'
  label: string
  value: string
  options: SettingOption[]
  onChange: (value: string) => void
  /** When the options are engines: the chosen one, for its licence. */
  engine?: EngineOption
}

interface Choices {
  /** Engines by the way they build. Undefined until somebody chose one. */
  many?: string
  one?: string
  matching?: string
  quality: string
  keep: string
  measure: boolean
  angle: string
  detail: string
  /** Kept when the engine cannot use it, for the next engine that can. */
  device: string
  /** The settings that engines have of their own, by the id of the engine. */
  own: Record<string, unknown>
}

const USUAL = { quality: '30000', keep: 'scene', angle: 'level', detail: 'balanced' }

const oneOf = (options: { value: string }[], value: unknown, otherwise: string) =>
  options.some((option) => option.value === value) ? (value as string) : otherwise
const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
const DETAIL_OPTIONS = DETAILS.map(({ id, name, description }) => ({ value: id as string, label: name, description }))

function readChoices(): Choices {
  const saved = readSaved()
  return {
    many: text(saved.many),
    one: text(saved.one),
    matching: text(saved.matching),
    quality: oneOf(QUALITY_OPTIONS, saved.quality, USUAL.quality),
    keep: oneOf(KEEP_OPTIONS, saved.keep, USUAL.keep),
    measure: saved.measure === true,
    angle: oneOf(ANGLE_OPTIONS, saved.angle, USUAL.angle),
    detail: oneOf(DETAIL_OPTIONS, saved.detail, USUAL.detail),
    device: savedDevice(),
    own: Object(saved.own),
  }
}

const ready = (engines: EngineOption[]) => engines.filter((engine) => engine.available)
/** What was chosen, or the best one of those that can be used now. */
const usable = (engines: EngineOption[], id: string | undefined) =>
  ready(engines).find((engine) => engine.id === id) ?? ready(engines)[0]

export interface Request {
  mode: Mode
  engine?: string
  matching?: string
  /** The engine that an address asks for and that cannot be used, with the server's reason. */
  refused?: { name: string; known: boolean; reason?: string | null }
}

/** What an address asks for: `?mode=one`, or `?engine=ID` from the Engines page. */
export function readRequest(params: URLSearchParams, health: HealthResponse | null): Request {
  const { trainers = [], object_engines = [], camera_methods = [] } = health?.engines ?? {}
  // Backends from before `engines` existed only build scenes.
  const onlyOne = Boolean(health?.engines) && !ready(trainers).length && ready(object_engines).length > 0
  const mode: Mode = params.get('mode') === 'one' || (onlyOne && params.get('mode') !== 'many') ? 'one' : 'many'
  const id = params.get('engine')
  if (!id) return { mode }
  const engine = [...trainers, ...object_engines, ...camera_methods].find((option) => option.id === id)
  if (!engine) return { mode, refused: { name: id, known: false } }
  const own: Mode = object_engines.includes(engine) ? 'one' : 'many'
  if (!engine.available) {
    return { mode: own, refused: { name: engineText(id, engine).name, known: true, reason: engine.reason } }
  }
  return camera_methods.includes(engine) ? { mode: own, matching: id } : { mode: own, engine: id }
}

/** Everything that can be chosen for a build, as far as this computer offers it. */
export function useChoices(mode: Mode, health: HealthResponse | null, request: Request) {
  const [choices, setChoices] = useState<Choices>(() => ({
    ...readChoices(),
    ...(request.engine && { [request.mode]: request.engine }),
    ...(request.matching && { matching: request.matching }),
  }))

  return useMemo(() => {
    const { trainers = [], object_engines = [], camera_methods = [] } = health?.engines ?? {}
    const engines = mode === 'one' ? object_engines : trainers
    const engine = usable(engines, choices[mode])
    const matching = usable(camera_methods, choices.matching)
    const canCut = Boolean(health?.cutout)
    /** The fewest photos for it, or nothing where it cannot be done. */
    const measurable = mode === 'many' ? health?.limits?.min_images_to_measure : undefined
    const measure = Boolean(measurable && choices.measure)
    /** Remembered at once, so that a look at another page does not lose it. */
    const choose = (change: Partial<Choices>) => {
      setChoices({ ...choices, ...change })
      local.write(CHOICES_STORAGE, JSON.stringify({ ...choices, ...change }))
    }

    const detail: Setting = {
      id: 'detail',
      label: 'GLB model',
      value: choices.detail,
      options: DETAIL_OPTIONS,
      onChange: (value) => choose({ detail: value }),
    }
    const devices = deviceChoices(engine, health)
    const device: Setting | null = devices.length
      ? {
          id: 'device',
          label: 'Compute on',
          value: usableDevice(choices.device, devices),
          options: devices,
          onChange: (value) => choose({ device: value }),
        }
      : null
    const many: (Setting | null | undefined)[] = [
      {
        id: 'quality',
        label: 'Quality',
        value: choices.quality,
        options: QUALITY_OPTIONS,
        onChange: (quality) => choose({ quality }),
      },
      canCut
        ? { id: 'keep', label: 'What to keep', value: choices.keep, options: KEEP_OPTIONS, onChange: (keep) => choose({ keep }) }
        : null,
      matching && {
        id: 'matching',
        label: 'Photo matching',
        value: matching.id,
        options: ready(camera_methods).map((method) => {
          const { name, description } = engineText(method.id, method)
          return { value: method.id, label: name, description, note: MATCHING[method.id] }
        }),
        onChange: (value) => choose({ matching: value }),
        engine: matching,
      },
      detail,
      device,
    ]
    const one = [
      // Only this one takes the angle into account.
      hasAngle(engine?.id)
        ? {
            id: 'angle' as const,
            label: 'Camera angle',
            value: choices.angle,
            options: ANGLE_OPTIONS,
            onChange: (angle: string) => choose({ angle }),
          }
        : null,
      detail,
      device,
    ]
    const own = settingsOf(engine)
    const ownValues = valuesFor(own, engine && choices.own[engine.id])
    const settings = (mode === 'one' ? one : many).filter((setting) => setting != null)

    const upload: UploadOptions = {
      iterations: Number(choices.quality),
      detail: choices.detail as Detail,
      trainer: engine?.id,
      device: device && device.value !== AUTO ? device.value : undefined,
      engineOptions: own.length ? ownValues : undefined,
      ...(mode === 'one'
        ? { photoAngle: hasAngle(engine?.id) ? choices.angle : undefined }
        : { cutout: canCut && choices.keep === 'object', measure, cameraMethod: matching?.id }),
    }

    return {
      engines,
      engine,
      settings,
      /** The settings that only this engine has. */
      ownValues,
      chooseOwn: (values: EngineValues) => engine && choose({ own: { ...choices.own, [engine.id]: values } }),
      upload,
      measurable,
      measure,
      chooseMeasure: (now: boolean) => choose({ measure: now }),
      /** Without one, a backend that knows engines cannot build this way. */
      canBuild: Boolean(engine) || (mode === 'many' && !health?.engines),
      chooseEngine: (id: string) => choose({ [mode]: id }),
      /** The first setting says most about the time, for one line of facts. */
      facts: [mode === 'many' && settings[0], mode === 'one' && detail]
        .flatMap((setting) => (setting ? setting.options.filter(({ value }) => value === setting.value) : []))
        .map(({ label }) => label)
        .concat(engine ? engineText(engine.id, engine).name : []),
      remember: () => choose({}),
    }
  }, [mode, health, choices])
}

export type CreateChoices = ReturnType<typeof useChoices>
