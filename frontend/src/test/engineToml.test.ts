import { expect, test } from 'vitest'
import {
  BLANK,
  changeKind,
  checkDraft,
  folderName,
  NEW_OPTION,
  readDraft,
  RELIEF,
  saveDraft,
  SMALL_BRUSH,
  suggestId,
  toFile,
  withOption,
} from '../components/engines/draft'
import {
  adviseEngine,
  checkEngine,
  checkOptions,
  EngineFile,
  engineToml,
  fileText,
  keptEngine,
  RESERVED_IDS,
  splitCommand,
  tomlString,
} from '../lib/engineToml'
import { FileOption, readNumber, settingsSummary, valuesFor } from '../lib/engineOptions'
import { EngineSetting } from '../types'

/** A file of the repository. The types of Node are not installed, so its name is not a literal. */
const fs: string = 'node:fs'
const { readFileSync } = await import(/* @vite-ignore */ fs)
const read = (path: string): string => readFileSync(`../${path}`, 'utf8')

const GOOD: EngineFile = {
  id: 'mine',
  name: 'Mine',
  description: '',
  kind: 'scene',
  command: ['{python}', 'train.py', '{dataset}', '{output}', '{steps}'],
  result: 'out/scene.ply',
  needs_cuda: false,
  license: 'MIT',
  non_commercial: false,
  homepage: 'https://example.com',
  env: [],
  options: [],
}
const toml = (change: Partial<EngineFile> = {}) => fileText(engineToml({ ...GOOD, ...change }))

/** The file without comments and spaces, so that only the entries are compared. */
const entries = (text: string) =>
  text
    .replace(/^#.*$/gm, '')
    .replace(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/g, '')
    .replace(/,\]/g, ']')

test.each([
  ['Lab splats', '"Lab splats"'],
  ['Tượng Phật 😀', '"Tượng Phật 😀"'],
  // Single quotes keep these readable, because nothing is escaped between them.
  ['C:\\Users\\me\\run.exe', "'C:\\Users\\me\\run.exe'"],
  ['the "good" one', '\'the "good" one\''],
  ["it's here", '"it\'s here"'],
  ["it's C:\\x \"y\"", '"it\'s C:\\\\x \\"y\\""'],
  // Between single quotes these could not be written at all.
  ['a\\b\nc', '"a\\\\b\\nc"'],
  ['\t\r\b\f', '"\\t\\r\\b\\f"'],
  ['\0\x1b\x7f\x85', '"\\u0000\\u001b\\u007f\\u0085"'],
  // Signs that nobody would see, or that turn the text around.
  ['a\u202eb\u2028\ufeff', '"a\\u202eb\\u2028\\ufeff"'],
  // Half a sign cannot be saved.
  ['a\ud83d', '"a\ufffd"'],
  ['', '""'],
])('%j is written as %s', (text, written) => {
  expect(tomlString(text)).toBe(written)
})

test('writes the needed entries always, and the others when they are set', () => {
  expect(toml()).toBe(
    [
      'id = "mine"',
      'name = "Mine"',
      'kind = "scene"',
      'command = [',
      '  "{python}",',
      '  "train.py",',
      '  "{dataset}",',
      '  "{output}",',
      '  "{steps}",',
      ']',
      'result = "out/scene.ply"',
      'license = "MIT"',
      'homepage = "https://example.com"',
      '',
    ].join('\n'),
  )
  const all = toml({
    description: 'Good.',
    command: ['a', '{dataset}', '{output}'],
    needs_cuda: true,
    non_commercial: true,
    env: [
      ['MODE', 'fast'],
      ['A.B', '1'],
    ],
  })
  expect(all).toContain('description = "Good."\nkind')
  expect(all).toContain('command = ["a", "{dataset}", "{output}"]\n')
  expect(all).toContain('needs_cuda = true\n')
  expect(all).toContain('non_commercial = true\n')
  // The table has to be the last part, and a dot in a name needs quotes.
  expect(all.endsWith('\n\n[env]\nMODE = "fast"\n"A.B" = "1"\n')).toBe(true)
})

test('the examples say the same as those in the repository', () => {
  expect(entries(fileText(engineToml(toFile(RELIEF))))).toBe(entries(read('engines/examples/relief/engine.toml')))
  expect(entries(fileText(engineToml(toFile(SMALL_BRUSH))))).toBe(entries(read('engines/examples/brush-small/engine.toml')))
  expect(checkDraft(RELIEF)).toEqual({})
  expect(checkDraft(SMALL_BRUSH)).toEqual({})
  expect(Object.values(adviseEngine(toFile(RELIEF))).filter(Boolean)).toEqual([])
  expect(Object.values(adviseEngine(toFile(SMALL_BRUSH))).filter(Boolean)).toEqual([])
})

test('knows every id that the backend keeps for itself', () => {
  const reservedIds = read('backend/app/domain/engine.py')
  const values = [...reservedIds.matchAll(/^ {4}[A-Z0-9]+ = "([a-z0-9_]+)"$/gm)].map((match) => match[1])
  const old = /RESERVED_IDS = frozenset\(INFO\) \| \{([^}]*)\}/.exec(reservedIds)![1]
  const details = ['light', 'balanced', 'detailed', 'level', 'above', 'high']
  const all = [...values.filter((id) => !details.includes(id)), ...old.split(',').map((id) => id.trim().replace(/"/g, ''))]
  expect([...RESERVED_IDS].sort()).toEqual(all.sort())
})

// The same cases as in backend/tests/test_custom_engines.py, and more.
test.each<[Partial<EngineFile>, keyof EngineFile, RegExp]>([
  [{ id: '' }, 'id', /Give it an id/],
  [{ id: '../x' }, 'id', /2 to 40 small letters/],
  [{ id: 'x' }, 'id', /2 to 40/],
  [{ id: 'x'.repeat(41) }, 'id', /2 to 40/],
  [{ id: '_ab' }, 'id', /2 to 40/],
  [{ id: 'triposr' }, 'id', /built-in/],
  [{ id: '3dgrt' }, 'id', /built-in/],
  [{ name: ' \u3000\x1c' }, 'name', /Give it a name/],
  [{ license: '' }, 'license', /Name the licence/],
  [{ result: ' ' }, 'result', /Name the file/],
  [{ homepage: '' }, 'homepage', /where it comes from/],
  [{ homepage: 'javascript:alert(1)' }, 'homepage', /https:\/\//],
  [{ homepage: 'HTTPS://example.com' }, 'homepage', /https:\/\//],
  [{ command: [] }, 'command', /one per line/],
  [{ command: ['x', '{output}'] }, 'command', /Add {dataset}. .* where the photos are/],
  [{ command: ['{python}{dataset}', '{output}'] }, 'command', /first line is the program. Put {dataset} on a line of its own/],
  [{ command: ['{python}{dataset}{output}{steps}'] }, 'command', /Put {dataset}, {output} and {steps} on lines of their own/],
  [{ command: ['x'] }, 'command', /Add {dataset} and {output}. .* where the photos are and where to write/],
  [{ command: ['x', '{dataset}', '{output}', '{photo}'] }, 'command', /{photo} is only for engines that build from one photo/],
  [{ command: ['x', '{dataset}', '{output}', '{phoot}'] }, 'command', /does not know {phoot}/],
  // Python counts these as letters too.
  [{ command: ['x', '{dataset}', '{output}', '{ảnh}'] }, 'command', /does not know {ảnh}/],
  [{ kind: 'photo' }, 'command', /{dataset} and {steps} are only for engines that build from many photos/],
  [{ env: [['A', '1'], ['A', '2']] }, 'env', /A is there twice/],
])('%j is refused with a message at %s', (change, entry, message) => {
  const problems = checkEngine({ ...GOOD, ...change })
  expect(Object.keys(problems)).toEqual([entry])
  expect(problems[entry]).toMatch(message)
})

test('accepts what the backend accepts', () => {
  expect(checkEngine(GOOD)).toEqual({})
  // Braces that hold no single word stay as they are.
  expect(checkEngine({ ...GOOD, command: [...GOOD.command, '{"a": 1}', '{}', '{a b}'] })).toEqual({})
  expect(checkEngine({ ...GOOD, name: '\ufeff', env: [['', ''], ['a b', '']] })).toEqual({})
  expect(checkEngine({ ...GOOD, kind: 'photo', command: ['x', '{photo}', '{output}/m.glb'] })).toEqual({})
  expect(checkEngine({ ...GOOD, command: ['{folder}/run', '{dataset}', '{output}'] })).toEqual({})
})

test('knows what the backend keeps of long texts', () => {
  const kept = keptEngine({ ...GOOD, name: ` ${'😀'.repeat(70)} `, license: 'l'.repeat(150), description: 'd'.repeat(201) })
  expect(kept.name).toBe('😀'.repeat(60))
  expect(kept.license).toHaveLength(120)
  expect(kept.description).toHaveLength(200)
})

test.each<[Partial<EngineFile>, keyof EngineFile, RegExp]>([
  [{ name: 'n'.repeat(61) }, 'name', /first 60/],
  [{ command: ['train.py', '{dataset}', '{output}', '{steps}'] }, 'command', /Put {python} on the line before/],
  [{ command: ['./run.sh', '{dataset}', '{output}', '{steps}'] }, 'command', /Write {folder}\/run.sh/],
  [{ command: ['python3', 'a.py', '{dataset}', '{output}', '{steps}'] }, 'command', /in the .venv/],
  [{ command: ['x', '{dataset}', '{output}', '{steps}', '&&', 'y'] }, 'command', /There is no shell/],
  [{ command: ['x', '{dataset}', '{output}'] }, 'command', /Without {steps}/],
  [{ command: ['x', '--in={dataset}{output}', '{steps}'] }, 'command', /--in={dataset}{output} goes to the program as one argument/],
  [{ result: '../scene.ply' }, 'result', /only looks inside {output}/],
  [{ result: 'C:\\out\\scene.ply' }, 'result', /only looks inside {output}/],
  [{ result: 'mesh.glb' }, 'result', /PLY file/],
  [{ env: [['A', '"b"']] }, 'env', /quotes/],
])('%j can be read, but gets advice at %s', (change, entry, message) => {
  const engine = { ...GOOD, ...change }
  expect(checkEngine(engine)).toEqual({})
  expect(adviseEngine(engine)[entry]).toMatch(message)
})

test('a command line from a terminal becomes one argument per line', () => {
  expect(splitCommand('python train.py --data "{dataset}" --name \'my scene\' --out="{output}/a b"')).toEqual([
    'python',
    'train.py',
    '--data',
    '{dataset}',
    '--name',
    'my scene',
    '--out={output}/a b',
  ])
  expect(splitCommand('a \\\n  b')).toEqual(['a', 'b'])
  expect(splitCommand("it's")).toEqual(["it's"])
  expect(splitCommand('  ')).toEqual([])
})

test('reads the lists of the form line by line', () => {
  const file = toFile({
    ...RELIEF,
    command: ' {python} \r\n\r\nrelief.py\n',
    env: 'A=1\nexport B = two=2 \n$env:C=3\nset D=\n\nno value',
  })
  expect(file.command).toEqual(['{python}', 'relief.py'])
  expect(file.env).toEqual([['A', '1'], ['B', 'two=2'], ['C', '3'], ['D', '']])
  expect(checkDraft({ ...RELIEF, env: 'A=1\nno value' })).toEqual({ env: 'Write "no value" as NAME=value.' })
})

test('suggests an id and a folder for a name', () => {
  expect(suggestId('Lab splats 2')).toBe('lab_splats_2')
  expect(suggestId('Tượng Phật, đẹp!')).toBe('tuong_phat_dep')
  expect(suggestId('Brush')).toBe('my_brush')
  expect(suggestId('中文')).toBe('')
  expect(suggestId('x '.repeat(50))).toMatch(/^[a-z0-9][a-z0-9_]{1,39}$/)
  expect(folderName('lab_splats')).toBe('lab-splats')
  expect(folderName('../..')).toBe('my-engine')
})

test('the other kind of input exchanges the words, and back', () => {
  const photo = changeKind(SMALL_BRUSH, 'photo')
  expect(photo.command).toContain('{photo}')
  expect(photo.command).toContain('{triangles}')
  expect(photo.result).toBe('model.glb')
  expect(checkDraft(photo)).toEqual({})
  expect(changeKind(photo, 'scene')).toEqual(SMALL_BRUSH)
})

test('keeps the draft, and survives what somebody else saved', () => {
  expect(readDraft()).toEqual({ from: 'blank', draft: BLANK })
  saveDraft('relief', { ...RELIEF, name: 'Mine' })
  expect(readDraft()).toEqual({ from: 'relief', draft: { ...RELIEF, name: 'Mine' } })
  saveDraft('blank', BLANK)
  expect(localStorage).toHaveLength(0)
  for (const broken of ['{', '7', '[]', '{"name": 7, "kind": "video", "from": "x", "id": "ok"}']) {
    localStorage.setItem('scene-reconstructor.engine-draft', broken)
    expect(readDraft().draft).toEqual({ ...BLANK, id: broken.includes('ok') ? 'ok' : '' })
    expect(readDraft().from).toBe('blank')
  }
})

/* Settings of an engine */

const DEPTH: FileOption = { name: 'depth', label: 'Depth', description: '', type: 'number', min: 0, max: 1, default: 0.1 }
const MODE: FileOption = { name: 'mode', label: 'Mode', description: '', type: 'choice', choices: ['a', 'configs/b'], default: 'a' }
const MASKS: FileOption = { name: 'masks', label: 'Masks', description: '', type: 'switch', flag: '--masks', default: false }
const withOptions = (...options: FileOption[]): EngineFile => ({
  ...GOOD,
  command: [...GOOD.command, ...options.map(({ name }) => `{${name}}`)],
  options,
})

test('settings are tables after everything else, and before the variables', () => {
  const engine = withOptions({ ...DEPTH, description: 'How deep.', default: 0.00001 }, MODE, MASKS)
  expect(checkEngine(engine)).toEqual({})
  expect(fileText(engineToml({ ...engine, env: [['A', '1']] }))).toContain(
    `homepage = "https://example.com"

[[options]]
name = "depth"
label = "Depth"
description = "How deep."
type = "number"
min = 0
max = 1
default = 0.00001

[[options]]
name = "mode"
label = "Mode"
type = "choice"
choices = ["a", "configs/b"]
default = "a"

[[options]]
name = "masks"
label = "Masks"
type = "switch"
flag = "--masks"
default = false

[env]
`,
  )
})

test.each<[FileOption, RegExp]>([
  [{ ...DEPTH, label: ' ' }, /Give it a label/],
  [{ ...DEPTH, name: '' }, /Give it a word/],
  [{ ...DEPTH, name: 'Depth' }, /small letters/],
  [{ ...DEPTH, name: '2d' }, /letter first/],
  [{ ...DEPTH, name: 'photo' }, /{photo} is already a word/],
  [{ ...DEPTH, name: 'last_step' }, /already a word/],
  [{ ...DEPTH, min: undefined }, /smallest value/],
  [{ ...DEPTH, max: 0 }, /smaller than the largest/],
  [{ ...DEPTH, max: 1e300 }, /too large/],
  [{ ...DEPTH, type: 'integer', max: 1.5 }, /largest value as a whole number/],
  [{ ...DEPTH, default: undefined }, /usual value/],
  [{ ...DEPTH, default: 2 }, /does not fit. Write a number from 0 to 1/],
  [{ ...DEPTH, type: 'integer', default: 0.5 }, /whole number from 0 to 1/],
  [{ ...MODE, choices: ['a'] }, /2 to 20 choices/],
  [{ ...MODE, choices: ['a', 'a'] }, /a is there twice/],
  [{ ...MODE, choices: ['a', '--help'] }, /may not start with -/],
  [{ ...MODE, choices: ['a', '/etc/passwd'] }, /lead out of the folder/],
  [{ ...MODE, choices: ['a', 'b/../../c'] }, /lead out of the folder/],
  [{ ...MODE, choices: ['a', 'C:\\b'] }, /lead out of the folder/],
  [{ ...MODE, choices: ['a', 'x'.repeat(61)] }, /60 characters/],
  [{ ...MASKS, flag: '' }, /one word/],
  [{ ...MASKS, flag: '--a b' }, /one word/],
])('a setting like %j is refused', (option, message) => {
  const engine = withOptions(option)
  expect(checkOptions(engine)[0]).toMatch(message)
  expect(checkEngine(engine).options).toMatch(message)
})

test('a setting has to be in the command, a switch on its own, and only once in the list', () => {
  expect(checkEngine({ ...withOptions(DEPTH), command: GOOD.command }).options).toMatch(/does not use {depth} yet/)
  expect(checkEngine({ ...withOptions(MASKS), command: [...GOOD.command, '--x={masks}'] }).options).toMatch(/line of its own/)
  expect(checkOptions(withOptions(DEPTH, MODE, DEPTH))).toEqual([undefined, undefined, 'The word depth is there twice.'])
  // The command knows the word only while there is a setting for it.
  expect(checkEngine({ ...withOptions(DEPTH), options: [] }).command).toMatch(/does not know {depth}/)
})

test('the name of the result can depend on the steps', () => {
  const result = (name: string, more: Partial<EngineFile> = {}) => checkEngine({ ...GOOD, result: name, ...more }).result
  expect(result('point_cloud/iteration_{steps}/point_cloud.ply')).toBeUndefined()
  expect(result('ply/point_cloud_{last_step}.ply')).toBeUndefined()
  expect(result('{output}/scene.ply')).toBe('Write the part after {output}/. The app only fills in {steps} and {last_step} here.')
  expect(result('{dataset}/scene.ply')).toMatch(/{dataset} is for the command/)
  expect(result('{steps}.glb', { kind: 'photo', command: ['x', '{photo}', '{output}'] })).toMatch(/fills in nothing here/)
  const draft = { ...SMALL_BRUSH, result: 'out/scene_{last_step}.ply' }
  expect(checkDraft(draft)).toEqual({})
  expect(checkDraft(changeKind(draft, 'photo'))).toEqual({})
})

test('settings in the form are text, and stay in the draft', () => {
  const draft = { ...BLANK, options: [{ ...NEW_OPTION, label: 'Rate', name: 'rate', type: 'number' as const, min: '0', max: '1', usual: '0,5' }] }
  expect(toFile(draft).options[0]).toMatchObject({ min: 0, max: 1, default: 0.5 })
  expect(withOption('train.py\n', draft.options[0])).toBe('train.py\n--rate\n{rate}')
  expect(withOption('', { ...NEW_OPTION, name: 'masks', type: 'switch' })).toBe('{masks}')
  saveDraft('blank', draft)
  expect(readDraft().draft).toEqual(draft)
  localStorage.setItem('scene-reconstructor.engine-draft', '{"options": [{"type": "toString", "name": 7, "label": "x"}, null, "a"]}')
  expect(readDraft().draft.options).toEqual([{ ...NEW_OPTION, label: 'x' }, NEW_OPTION, NEW_OPTION])
  localStorage.setItem('scene-reconstructor.engine-draft', '{"options": {"length": 3}}')
  expect(readDraft().draft.options).toEqual([])
})

test('values that no longer fit are replaced by the usual ones', () => {
  const settings = [DEPTH, MODE, MASKS] as EngineSetting[]
  const usual = { depth: 0.1, mode: 'a', masks: false }
  for (const broken of [undefined, null, 'x', 7, [], { depth: '0.5', mode: 'c', masks: 1, gone: 2 }, { depth: 7 }]) {
    expect(valuesFor(settings, broken)).toEqual(usual)
  }
  expect(settingsSummary(settings, usual)).toBe('Usual')
  expect(settingsSummary(settings, { ...usual, depth: 0.00002, masks: true })).toBe('Depth 0.00002, Masks On')
  expect(settingsSummary(settings, { depth: 0, mode: 'configs/b', masks: true })).toBe('3 changed')
  expect(['1', '-0.5', ' .5 ', '1e-3', '0,25', '', '-', '1.2.3', '0x10', 'Infinity', '1 --a'].map(readNumber)).toEqual([
    1, -0.5, 0.5, 0.001, 0.25, undefined, undefined, undefined, undefined, undefined, undefined,
  ])
})
