import { checkEngine, EngineFile, EngineKind, Messages, RESERVED_IDS } from '../../lib/engineToml'
import { local } from '../../lib/storage'

const DRAFT_STORAGE = 'scene-reconstructor.engine-draft'

/** What is in the form: the lists are text with one entry per line. */
export interface EngineDraft extends Omit<EngineFile, 'command' | 'env'> {
  command: string
  env: string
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
}

/** The same as engines/examples in the repository. */
export const RELIEF: EngineDraft = {
  ...BLANK,
  id: 'relief',
  name: 'Photo relief',
  description: 'Bright parts stand out, dark parts sink in. An example engine.',
  kind: 'photo',
  command: '{python}\nrelief.py\n{photo}\n{output}/model.glb\n{triangles}',
  result: 'model.glb',
  license: 'Apache-2.0',
  homepage: 'https://github.com/lamnhuthoa/scene_reconstructor',
}

export const SMALL_BRUSH: EngineDraft = {
  ...BLANK,
  id: 'brush_small',
  name: 'Brush, small photos',
  description: 'Trains on photos of 800 pixels. Quicker and softer.',
  command: [
    'brush_app',
    '{dataset}',
    '--total-steps',
    '{steps}',
    '--max-resolution',
    '800',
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
  return { ...draft, kind, command: swap(draft.command), result: swap(draft.result) }
}

const KEYS = Object.keys(BLANK) as (keyof EngineDraft)[]

export const sameDraft = (a: EngineDraft, b: EngineDraft) => KEYS.every((key) => a[key] === b[key])

/** The draft of this browser, and the example it began with. */
export function readDraft(): { from: Start; draft: EngineDraft } {
  let saved: Record<string, unknown> | null = null
  try {
    saved = JSON.parse(local.read(DRAFT_STORAGE) ?? 'null')
  } catch {
    // Not from this page, or cut off.
  }
  const draft = { ...BLANK }
  for (const key of KEYS) {
    const value = saved?.[key]
    if (typeof value === typeof BLANK[key]) Object.assign(draft, { [key]: value })
  }
  if (draft.kind !== 'photo') draft.kind = 'scene'
  return { from: saved?.from === 'relief' || saved?.from === 'brush' ? saved.from : 'blank', draft }
}

export function saveDraft(from: Start, draft: EngineDraft) {
  if (sameDraft(draft, BLANK)) local.remove(DRAFT_STORAGE)
  else local.write(DRAFT_STORAGE, JSON.stringify({ from, ...draft }))
}
