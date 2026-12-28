import { DeviceOption, EngineOption, HealthResponse, JobMetrics } from '../types'
import { formatBytes } from './format'
import { local } from './storage'

/** Every step of a build takes the best device it can use. */
export const AUTO = 'auto'

/** The settings of the last build, for the next one. The device can also be chosen on the Computer page. */
export const CHOICES_STORAGE = 'scene-reconstructor.create'

export function readSaved(): Record<string, unknown> {
  try {
    return Object(JSON.parse(local.read(CHOICES_STORAGE) ?? '{}'))
  } catch {
    // Not ours, or cut off. The usual settings are fine.
    return {}
  }
}

export function savedDevice(): string {
  const { device } = readSaved()
  return typeof device === 'string' && device ? device : AUTO
}

export const saveDevice = (device: string) => local.write(CHOICES_STORAGE, JSON.stringify({ ...readSaved(), device }))

/** What tells cards apart, without the words that all of them have: "RTX A3000", "Iris Xe". */
export function shortName(name: string): string {
  const short = name
    .replace(/\((r|tm|c)\)/gi, ' ')
    .replace(/\b(nvidia|geforce|amd|intel|laptop gpu|corporation)\b/gi, ' ')
    .replace(/\b(graphics|cpu|processor|\d+-core)\b/gi, ' ')
    .replace(/@.*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  return short || name.trim()
}

const about = ({ name, memory_bytes }: DeviceOption) => (memory_bytes ? `${name}, ${formatBytes(memory_bytes)}` : name)

export interface DeviceChoice {
  value: string
  label: string
  description: string
}

/** Every way to compute with these devices. Nothing when there is nothing to choose. */
function choices(devices: DeviceOption[]): DeviceChoice[] {
  if (devices.length < 2) return []
  const names = devices.map(({ name }) => shortName(name))
  return [
    { value: AUTO, label: 'Automatic', description: 'Each step takes the fastest one it can use.' },
    ...devices.map((device, index) => {
      if (device.kind === 'cpu') {
        return { value: device.id, label: 'Processor', description: 'Keeps the graphics card free. Takes many times longer.' }
      }
      const same = names.filter((name) => name === names[index]).length > 1
      const number = names.slice(0, index + 1).filter((name) => name === names[index]).length
      return { value: device.id, label: same ? `${names[index]} (${number})` : names[index], description: `${about(device)}.` }
    }),
  ]
}

/** What this engine can be told to compute on. */
export function deviceChoices(engine: EngineOption | undefined, health: HealthResponse | null): DeviceChoice[] {
  const usable = engine?.devices ?? []
  return choices((health?.devices ?? []).filter(({ id }) => usable.includes(id)))
}

/** The devices that at least one engine can be told to use. */
export function allDeviceChoices(health: HealthResponse): DeviceChoice[] {
  const { trainers = [], object_engines = [] } = health.engines ?? {}
  const usable = new Set([...trainers, ...object_engines].flatMap((engine) => (engine.available && engine.devices) || []))
  return choices((health.devices ?? []).filter(({ id }) => usable.has(id)))
}

/** The wanted one, when this engine can use it. */
export const usableDevice = (wanted: string | null | undefined, options: DeviceChoice[]) =>
  options.some(({ value }) => value === wanted) ? (wanted as string) : AUTO

/** What a finished build was computed on, for a person. Null when nobody knows. */
export function computedOn(metrics: JobMetrics | null | undefined): string | null {
  if (!metrics) return null
  const { device, device_name: name } = metrics
  if (device === 'cpu') return 'Processor'
  if (name) return shortName(name)
  if (device?.startsWith('cuda')) return 'NVIDIA graphics card'
  return !device || device === 'unknown' ? null : 'Graphics card'
}

/** For the list of what this computer has. */
export function deviceFacts({ devices, device }: HealthResponse): { cards: string; processor: string | null } {
  if (!devices?.length) {
    // Older backends only say whether 3DGUT can use a card.
    return { cards: !device ? 'None found' : device === 'cpu' ? 'None found for 3DGUT' : 'NVIDIA', processor: null }
  }
  const cards = devices.filter(({ kind }) => kind === 'gpu')
  const processor = devices.find(({ kind }) => kind === 'cpu')
  return {
    cards: cards.map((card) => (card.memory_bytes ? `${shortName(card.name)}, ${formatBytes(card.memory_bytes)}` : shortName(card.name))).join('; ') || 'None found',
    processor: processor ? shortName(processor.name) + (processor.cores ? `, ${processor.cores} threads` : '') : null,
  }
}
