/**
 * Writes `engine.toml`, and checks it by the rules of `read_engine` in
 * backend/app/pipeline/custom.py. Both have to agree, so change them together.
 */

import { FileOption, numberText, optionProblems } from './engineOptions'

export type EngineKind = 'scene' | 'photo'

/** The entries of the file, under the names they have there. */
export interface EngineFile {
  id: string
  name: string
  description: string
  kind: EngineKind
  /** The program and its arguments. */
  command: string[]
  /** Relative to `{output}`. */
  result: string
  needs_cuda: boolean
  license: string
  non_commercial: boolean
  homepage: string
  /** Pairs and not an object, so that a name that is there twice is noticed. */
  env: [name: string, value: string][]
  /** Settings of its own, which people can change for a build. */
  options: FileOption[]
}

export type EngineEntry = keyof EngineFile
export type Messages = Partial<Record<EngineEntry, string>>

/** The words that the app replaces in a command, and those a command cannot do without. */
export const PLACEHOLDERS: Record<EngineKind, { words: string[]; needed: string[] }> = {
  scene: { words: ['dataset', 'output', 'steps', 'python', 'folder'], needed: ['dataset', 'output'] },
  photo: { words: ['photo', 'output', 'triangles', 'python', 'folder'], needed: ['photo', 'output'] },
}

/** The words that the app replaces in the name of the result. */
export const RESULT_WORDS: Record<EngineKind, string[]> = { scene: ['steps', 'last_step'], photo: [] }

/** No option can have one of these names. */
const TAKEN = [...new Set([...PLACEHOLDERS.scene.words, ...PLACEHOLDERS.photo.words, ...RESULT_WORDS.scene])]

/** Built-in engines, also those that are no longer offered. */
export const RESERVED_IDS = [
  '3dgut',
  'brush',
  'triposr',
  'stable_fast_3d',
  'triposg',
  'sift',
  'aliked_lightglue',
  '3dgrt',
  '3dgrut',
  'sift_global',
]

/** The backend shows no more characters than this. */
const SHOWN = { name: 60, license: 120, description: 200 }

const ID = /^[a-z0-9][a-z0-9_]{1,39}$/
const PLACEHOLDER = /\{([\p{L}\p{N}_]+)\}/gu
/** What Python counts as space. It is not the same as for `trim`. */
const SPACES =
  '\t\n\v\f\r\x1c\x1d\x1e\x1f \x85\xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000'

function strip(text: string): string {
  let start = 0
  let end = text.length
  while (start < end && SPACES.includes(text[start])) start += 1
  while (end > start && SPACES.includes(text[end - 1])) end -= 1
  return text.slice(start, end)
}

/** Half of a surrogate pair cannot be saved as UTF-8. */
const wellFormed = (text: string) => text.replace(/\p{Cs}/gu, '\ufffd')

/** What nobody would see in the file: control characters, line separators, and signs that turn the text around. */
const HIDDEN = /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}\ufeff]/u
const ESCAPED = new RegExp(`["\\\\]|${HIDDEN.source}`, 'gu')
const SHORT: Record<string, string> = {
  '"': '\\"',
  '\\': '\\\\',
  '\b': '\\b',
  '\t': '\\t',
  '\n': '\\n',
  '\f': '\\f',
  '\r': '\\r',
}

/** A text on one line. Between single quotes nothing is escaped, which keeps Windows paths readable. */
export function tomlString(text: string): string {
  const clean = wellFormed(text)
  if (/["\\]/.test(clean) && !clean.includes("'") && !HIDDEN.test(clean)) return `'${clean}'`
  const escaped = clean.replace(
    ESCAPED,
    (sign) => SHORT[sign] ?? `\\u${sign.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )
  return `"${escaped}"`
}

const tomlKey = (key: string) => (/^[A-Za-z0-9_-]+$/.test(key) ? key : tomlString(key))

/** On one line when it is short, else one argument per line. */
function tomlList(texts: string[]): string {
  const items = texts.map(tomlString)
  const line = `[${items.join(', ')}]`
  return line.length <= 46 ? line : `[\n${items.map((item) => `  ${item},\n`).join('')}]`
}

function optionTable(option: FileOption): string {
  const lines = [`name = ${tomlString(option.name)}`, `label = ${tomlString(option.label)}`]
  if (option.description) lines.push(`description = ${tomlString(option.description)}`)
  lines.push(`type = ${tomlString(option.type)}`)
  const add = (key: string, value: FileOption['default']) => {
    if (value === undefined) return
    lines.push(`${key} = ${typeof value === 'string' ? tomlString(value) : typeof value === 'number' ? numberText(value) : value}`)
  }
  if (option.type === 'integer' || option.type === 'number') {
    add('min', option.min)
    add('max', option.max)
  }
  if (option.type === 'choice') lines.push(`choices = ${tomlList(option.choices ?? [])}`)
  if (option.type === 'switch') add('flag', option.flag)
  add('default', option.default)
  return `\n[[options]]\n${lines.join('\n')}`
}

export interface FilePart {
  /** What it is about, so that the form and the file can point at each other. */
  entry: EngineEntry | null
  text: string
}

/** The file in parts of one or more whole lines. Entries that are not set are left out, except the needed ones. */
export function engineToml(engine: EngineFile, comment?: string): FilePart[] {
  const parts: FilePart[] = []
  const add = (entry: EngineEntry, value: string) => parts.push({ entry, text: `${entry} = ${value}` })
  if (comment) parts.push({ entry: null, text: `# ${comment}` })
  add('id', tomlString(engine.id))
  add('name', tomlString(engine.name))
  if (engine.description) add('description', tomlString(engine.description))
  add('kind', tomlString(engine.kind))
  add('command', tomlList(engine.command))
  add('result', tomlString(engine.result))
  if (engine.needs_cuda) add('needs_cuda', 'true')
  add('license', tomlString(engine.license))
  if (engine.non_commercial) add('non_commercial', 'true')
  add('homepage', tomlString(engine.homepage))
  // A table takes in every line after it, so these have to be the last ones.
  if (engine.options.length) parts.push({ entry: 'options', text: engine.options.map(optionTable).join('\n') })
  if (engine.env.length) {
    const lines = engine.env.map(([name, value]) => `${tomlKey(name)} = ${tomlString(value)}`)
    parts.push({ entry: 'env', text: `\n[env]\n${lines.join('\n')}` })
  }
  return parts
}

export const fileText = (parts: FilePart[]) => `${parts.map((part) => part.text).join('\n')}\n`

const words = (names: string[]) => {
  const all = names.map((name) => `{${name}}`)
  return all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`
}

function usedWords(command: string[]): Set<string> {
  return new Set(command.flatMap((part) => [...wellFormed(part).matchAll(PLACEHOLDER)].map((match) => match[1])))
}

/** What a program does not know without this word. */
const TELLS: Record<string, string> = {
  dataset: 'where the photos are',
  photo: 'where the photo is',
  output: 'where to write',
}

function commandProblem({ command, kind, options }: EngineFile): string | undefined {
  if (!command.length) return 'Write the program and its arguments, one per line.'
  const known = PLACEHOLDERS[kind]
  if (!known) return
  const used = usedWords(command)
  const unknown = [...used].filter((word) => !known.words.includes(word) && !options.some(({ name }) => name === word))
  if (unknown.length) {
    const [other, source] = kind === 'scene' ? (['photo', 'one photo'] as const) : (['scene', 'many photos'] as const)
    return unknown.every((word) => PLACEHOLDERS[other].words.includes(word))
      ? `${words(unknown)} ${unknown.length > 1 ? 'are' : 'is'} only for engines that build from ${source}.`
      : `The app does not know ${words(unknown)}. It fills in ${words(known.words)}.`
  }
  const early = [...usedWords(command.slice(0, 1))].filter((word) => word !== 'python' && word !== 'folder')
  if (early.length) {
    return `The first line is the program. Put ${words(early)} on ${early.length > 1 ? 'lines of their' : 'a line of its'} own.`
  }
  const missing = known.needed.filter((word) => !used.has(word))
  if (missing.length) {
    return `Add ${words(missing)}. The app has to tell your program ${missing.map((word) => TELLS[word]).join(' and ')}.`
  }
}

function resultProblem({ result, kind }: EngineFile): string | undefined {
  if (!strip(result)) return 'Name the file that your program writes.'
  const known = RESULT_WORDS[kind] ?? []
  const unknown = [...usedWords([result])].filter((word) => !known.includes(word))
  if (!unknown.length) return
  const fills = known.length ? `The app only fills in ${words(known)} here.` : 'The app fills in nothing here.'
  return unknown.includes('output') ? `Write the part after {output}/. ${fills}` : `${fills} ${words(unknown)} is for the command.`
}

/** What is wrong with each setting of an engine, in their order. */
export const checkOptions = ({ options, command }: EngineFile) => optionProblems(options, TAKEN, command)

/** What the backend would refuse, in the words of the form. Empty when it can read the file. */
export function checkEngine(engine: EngineFile): Messages {
  const problems: Messages = {}
  const { id, homepage, env } = engine
  const names = env.map(([name]) => wellFormed(name))
  const twice = names.find((name, index) => names.indexOf(name) !== index)
  const command = commandProblem(engine)
  const result = resultProblem(engine)
  const option = checkOptions(engine).find(Boolean)

  if (!strip(id)) problems.id = 'Give it an id.'
  else if (!ID.test(id)) problems.id = 'Use 2 to 40 small letters, digits and underscores.'
  else if (RESERVED_IDS.includes(id)) problems.id = 'This id belongs to a built-in engine. Choose another one.'
  if (!strip(engine.name)) problems.name = 'Give it a name.'
  if (!PLACEHOLDERS[engine.kind]) problems.kind = 'Choose what it builds from.'
  if (command) problems.command = command
  if (result) problems.result = result
  if (option) problems.options = option
  if (!strip(engine.license)) problems.license = 'Name the licence. If there is none, write "No licence".'
  if (!strip(homepage)) problems.homepage = 'Say where it comes from.'
  else if (!/^https?:\/\//.test(homepage)) problems.homepage = 'Start with https:// or http://.'
  if (twice !== undefined) problems.env = `${twice || 'An empty name'} is there twice.`
  return problems
}

/** What the backend keeps of it: some texts are cut, and spaces around them go away. */
export function keptEngine(engine: EngineFile): EngineFile {
  const kept = (text: string, most = Infinity) => Array.from(strip(wellFormed(text))).slice(0, most).join('')
  return {
    ...engine,
    name: kept(engine.name, SHOWN.name),
    description: kept(engine.description, SHOWN.description),
    license: kept(engine.license, SHOWN.license),
    homepage: kept(engine.homepage),
    command: engine.command.map(wellFormed),
    result: wellFormed(engine.result),
    env: engine.env.map(([name, value]) => [wellFormed(name), wellFormed(value)]),
    options: engine.options.map((option) => ({ ...option, label: kept(option.label, 40), description: kept(option.description, 120) })),
  }
}

const SHELL_SIGNS = ['&&', '||', '|', ';', '>', '>>', '<', '2>&1', '&']
const isAbsolute = (path: string) => /^([/\\]|[A-Za-z]:)/.test(path)

function commandAdvice({ command, kind }: EngineFile): string | undefined {
  const [program] = command
  const glued = command.find((part) => /\{[^{}]+\}\{[^{}]+\}/.test(part))
  if (glued) return `${glued} goes to the program as one argument. Put each word on its own line.`
  const sign = command.find((part) => SHELL_SIGNS.includes(part))
  if (sign) return `There is no shell, so ${sign} goes to the program as plain text. Put several commands in a script.`
  if (/\.py$/i.test(program) && !program.includes('{python}')) {
    return 'Put {python} on the line before it, so that Python runs this file.'
  }
  // The program is looked up from the folder of the backend, not from its own.
  if (!program.startsWith('{') && !isAbsolute(program) && /[/\\]|\.(sh|bat|cmd|exe)$/i.test(program)) {
    const path = program.replace(/^\.[/\\]/, '')
    return `Write {folder}/${path}, so that the program is found in the folder of the engine.`
  }
  if (/^(python[\d.]*|py)(\.exe)?$/i.test(program)) {
    return `"${program}" is the one that runs in a terminal. {python} is the one in the .venv of this engine.`
  }
  const [choice, things] = kind === 'scene' ? ['steps', 'training steps'] : ['triangles', 'triangles']
  if (!usedWords(command).has(choice)) {
    return `Without {${choice}} your program does not know how many ${things} were chosen.`
  }
}

function resultAdvice({ result, kind }: EngineFile): string | undefined {
  if (isAbsolute(result) || result.split(/[/\\]/).includes('..')) return 'The app only looks inside {output}.'
  const ending = kind === 'scene' ? 'ply' : 'glb'
  if (!result.toLowerCase().endsWith(`.${ending}`)) {
    return kind === 'scene' ? 'It has to be a PLY file with Gaussian splats.' : 'It has to be a GLB file.'
  }
}

/** What the backend accepts, although it will not work or may surprise. */
export function adviseEngine(engine: EngineFile): Messages {
  const advice: Messages = {}
  const cut = (entry: keyof typeof SHOWN) => {
    const most = SHOWN[entry]
    if (Array.from(strip(engine[entry])).length > most) advice[entry] = `Only the first ${most} characters are shown.`
  }
  cut('name')
  cut('description')
  cut('license')
  if (engine.command.length) advice.command = commandAdvice(engine)
  if (engine.result) advice.result = resultAdvice(engine)
  if (engine.env.some(([, value]) => /^(["']).*\1$/.test(value))) advice.env = 'The quotes become a part of the value.'
  return advice
}

/** Cuts a line for the terminal into its arguments. Quotes hold a part together, and a backslash joins two lines. */
export function splitCommand(line: string): string[] {
  const parts = line.replace(/\\\r?\n/g, ' ').match(/(?:"[^"]*"|'[^']*'|[^\s"']|["'])+/g) ?? []
  return parts.map((part) => part.replace(/"([^"]*)"|'([^']*)'/g, (_, double, single) => double ?? single))
}
