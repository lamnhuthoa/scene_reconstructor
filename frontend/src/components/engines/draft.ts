import { FileOption, MOST_OPTIONS, OPTION_TYPES, OptionType, readNumber } from '../../lib/engineOptions'
import { checkEngine, EngineFile, EngineKind, Messages, RESERVED_IDS } from '../../lib/engineToml'
import { local } from '../../lib/storage'

const DRAFT_STORAGE = 'scene-reconstructor.engine-draft'

/** A setting in the form. What belongs to another type stays, so that changing the type back loses nothing. */
export interface OptionDraft {
  name: string
  label: string
  description: string
  type: OptionType
  /** The usual value, except that of a switch. */
  usual: string
  min: string
  max: string
  /** One per line. */
  choices: string
  flag: string
  on: boolean
}

export const NEW_OPTION: OptionDraft = {
  name: '', label: '', description: '', type: 'integer', usual: '', min: '', max: '', choices: '', flag: '', on: false,
}

/** What is in the form: the lists are text with one entry per line. */
export interface EngineDraft extends Omit<EngineFile, 'command' | 'env' | 'options'> {
  command: string
  env: string
  options: OptionDraft[]
}

export const BLANK: EngineDraft = {
  id: '',
  name: '',
  description: '',
  kind: 'scene',
  command: '',
  result: '',
  needs_cuda: false,
  license: '',
  non_commercial: false,
  homepage: '',
  env: '',
  options: [],
}

/** The same as engines/examples in the repository. */
export const RELIEF: EngineDraft = {
  ...BLANK,
  id: 'relief',
  name: 'Photo relief',
  description: 'Bright parts stand out, dark parts sink in. An example engine.',
  kind: 'photo',
  command: '{python}\nrelief.py\n{photo}\n{output}/model.glb\n--triangles\n{triangles}\n--depth\n{depth}\n{invert}',
  result: 'model.glb',
  license: 'Apache-2.0',
  homepage: 'https://github.com/lamnhuthoa/scene_reconstructor',
  options: [
    {
      ...NEW_OPTION,
      name: 'depth',
      label: 'Depth',
      description: 'As a part of the height of the photo.',
      type: 'number',
      min: '0.02',
      max: '0.5',
      usual: '0.1',
    },
    { ...NEW_OPTION, name: 'invert', label: 'Dark parts stand out', type: 'switch', flag: '--invert' },
  ],
}

export const SMALL_BRUSH: EngineDraft = {
  ...BLANK,
  id: 'brush_small',
  name: 'Brush, small photos',
  description: 'Trains on smaller photos. Quicker and softer.',
  command: [
    'brush_app',
    '{dataset}',
    '--total-steps',
    '{steps}',
    '--max-resolution',
    '{max_resolution}',
    '--export-every',
    '{steps}',
    '--export-path',
    '{output}',
    '--export-name',
    'scene.ply',
  ].join('\n'),
  result: 'scene.ply',
  license: 'Apache-2.0',
  homepage: 'https://github.com/ArthurBrussee/brush',
  options: [
    {
      ...NEW_OPTION,
      name: 'max_resolution',
      label: 'Longest side of a photo',
      description: 'In pixels. Smaller is quicker and softer.',
      min: '400',
      max: '1600',
      usual: '800',
    },
  ],
}

export type Start = 'blank' | 'relief' | 'brush'

/** What the form can begin with. */
export const STARTS: Record<Start, { label: string; text: string; draft: EngineDraft }> = {
  blank: { label: 'Blank', text: 'Empty fields with examples. Nothing you write is sent.', draft: BLANK },
  relief: { label: 'Photo relief', text: 'A small Python script that makes a model from one photo.', draft: RELIEF },
  brush: {
    label: 'Small Brush',
    text: 'An installed program that trains a scene from small photos.',
    draft: SMALL_BRUSH,
  },
}

const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

/** `NAME=value`, also as it is written in a terminal. */
const VARIABLE = /^(?:export\s+|set\s+|\$env:)?([^\s="']+)\s*=\s*(.*)$/i

function toOption(draft: OptionDraft): FileOption {
  const { type } = draft
  const option = { name: draft.name.trim(), label: draft.label.trim(), description: draft.description.trim(), type }
  if (type === 'switch') return { ...option, flag: draft.flag.trim(), default: draft.on }
  if (type === 'choice') {
    const choices = lines(draft.choices)
    // The first one, until somebody chose another.
    return { ...option, choices, default: choices.includes(draft.usual) ? draft.usual : choices[0] }
  }
  return { ...option, min: readNumber(draft.min), max: readNumber(draft.max), default: readNumber(draft.usual) }
}

export function toFile(draft: EngineDraft): EngineFile {
  return {
    ...draft,
    id: draft.id.trim(),
    name: draft.name.trim(),
    description: draft.description.trim(),
    command: lines(draft.command),
    result: draft.result.trim(),
    license: draft.license.trim(),
    homepage: draft.homepage.trim(),
    env: lines(draft.env).flatMap((line) => {
      const match = VARIABLE.exec(line)
      return match ? [[match[1], match[2]] as [string, string]] : []
    }),
    options: draft.options.map(toOption),
  }
}

/** What the backend would refuse, and lines that cannot go into the file at all. */
export function checkDraft(draft: EngineDraft): Messages {
  const problems = checkEngine(toFile(draft))
  const strange = lines(draft.env).find((line) => !VARIABLE.test(line))
  return strange === undefined ? problems : { ...problems, env: `Write "${strange}" as NAME=value.` }
}

/** "Lab splats 2" becomes "lab_splats_2". */
export function suggestId(name: string): string {
  const plain = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+/, '')
    .slice(0, 37)
    .replace(/_+$/, '')
  return RESERVED_IDS.includes(plain) ? `my_${plain}` : plain
}

/** A safe name for the folder of the engine. */
export const folderName = (id: string) => suggestId(id).replace(/_/g, '-') || 'my-engine'

/** How most programs take a setting: a flag with the same name, and the value after it. */
export function withOption(command: string, { name, type }: OptionDraft): string {
  const argument = type === 'switch' ? `{${name}}` : `--${name}\n{${name}}`
  return [command.trimEnd(), argument].filter(Boolean).join('\n')
}

const SWAPS: [scene: string, photo: string][] = [
  ['{dataset}', '{photo}'],
  ['{steps}', '{triangles}'],
  ['scene.ply', 'model.glb'],
]

/** The same engine for the other kind of input: the words that belong to one kind are exchanged. */
export function changeKind(draft: EngineDraft, kind: EngineKind): EngineDraft {
  if (kind === draft.kind) return draft
  const pairs = kind === 'photo' ? SWAPS : SWAPS.map(([scene, photo]) => [photo, scene])
  const swap = (text: string) => pairs.reduce((now, [old, other]) => now.split(old).join(other), text)
  // One photo has no steps that the name of the result could depend on.
  const result = kind === 'photo' ? draft.result.replace(/[_-]?\{(steps|last_step)\}/g, '') : draft.result
  return { ...draft, kind, command: swap(draft.command), result: swap(result) }
}

const KEYS = Object.keys(BLANK) as (keyof EngineDraft)[]

export const sameDraft = (a: EngineDraft, b: EngineDraft) => KEYS.every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]))

/** Puts the saved texts into a draft, as far as they are what the draft has there. */
function fill<T extends object>(blank: T, saved: unknown): T {
  const draft = { ...blank }
  for (const key of Object.keys(blank) as (keyof T)[]) {
    const value = Object(saved)[key]
    if (typeof value === typeof blank[key] && typeof value !== 'object') draft[key] = value
  }
  return draft
}

/** The draft of this browser, and the example it began with. */
export function readDraft(): { from: Start; draft: EngineDraft } {
  let saved: Record<string, unknown> | null = null
  try {
    saved = JSON.parse(local.read(DRAFT_STORAGE) ?? 'null')
  } catch {
    // Not from this page, or cut off.
  }
  const draft = fill(BLANK, saved)
  if (Array.isArray(saved?.options)) {
    draft.options = saved.options.slice(0, MOST_OPTIONS).map((option) => {
      const own = fill(NEW_OPTION, option)
      return Object.keys(OPTION_TYPES).includes(own.type) ? own : { ...own, type: 'integer' as const }
    })
  }
  if (draft.kind !== 'photo') draft.kind = 'scene'
  return { from: saved?.from === 'relief' || saved?.from === 'brush' ? saved.from : 'blank', draft }
}

export function saveDraft(from: Start, draft: EngineDraft) {
  if (sameDraft(draft, BLANK)) local.remove(DRAFT_STORAGE)
  else local.write(DRAFT_STORAGE, JSON.stringify({ from, ...draft }))
}
