import { EngineOption, EngineSetting, EngineValue, EngineValues } from '../types'

/**
 * The settings that an added engine has of its own: what the server lists, and the rules for
 * `[[options]]` in `engine.toml`, which are those of backend/app/pipeline/engine_options.py.
 * Both have to agree, so change them together.
 */

const PLAIN = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 20, useGrouping: false })
/** 0.00001 and not 1e-5. */
export const numberText = (value: number) => PLAIN.format(value)

export const valueText = (value: EngineValue) =>
  typeof value === 'boolean' ? (value ? 'On' : 'Off') : typeof value === 'number' ? numberText(value) : value

/** What the server would say about a value, or nothing when it takes it. */
export function valueProblem(setting: EngineSetting, value: unknown): string | undefined {
  const { type, min = -Infinity, max = Infinity, choices = [] } = setting
  if (type === 'switch') return typeof value === 'boolean' ? undefined : 'Choose on or off.'
  if (type === 'choice') return choices.includes(value as string) ? undefined : 'Choose one of the list.'
  const fits = typeof value === 'number' && value >= min && value <= max && (type === 'number' || Number.isInteger(value))
  return fits ? undefined : `Write a ${type === 'integer' ? 'whole ' : ''}number from ${numberText(min)} to ${numberText(max)}.`
}

/** A number as somebody types it. Many keyboards of phones have a comma and no point. */
export function readNumber(text: string): number | undefined {
  const plain = text.trim().replace(',', '.')
  return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(plain) ? Number(plain) : undefined
}

export const settingsOf = (engine: EngineOption | null | undefined): EngineSetting[] => engine?.options ?? []

/** A value for every setting: the given one, or the usual one when there is none or it no longer fits. */
export function valuesFor(settings: EngineSetting[], given?: unknown): EngineValues {
  const old = new Map<string, unknown>(Object.entries(Object(given)))
  return Object.fromEntries(
    settings.map((setting) => {
      const value = old.get(setting.name)
      return [setting.name, value === undefined || valueProblem(setting, value) ? setting.default : (value as EngineValue)]
    }),
  )
}

/** "Depth 0.3", for those that differ from the usual ones. */
export function changedTexts(settings: EngineSetting[], values: EngineValues): string[] {
  return settings
    .filter(({ name, default: usual }) => values[name] !== undefined && values[name] !== usual)
    .map(({ name, label }) => `${label} ${valueText(values[name])}`)
}

export function settingsSummary(settings: EngineSetting[], values: EngineValues): string {
  const changed = changedTexts(settings, values)
  if (!changed.length) return 'Usual'
  return changed.length > 2 ? `${changed.length} changed` : changed.join(', ')
}

/* The file */

export const OPTION_TYPES = { integer: 'Whole number', number: 'Number', choice: 'One of a list', switch: 'On or off' }
export type OptionType = keyof typeof OPTION_TYPES

/** One `[[options]]` table. What is not written yet is undefined. */
export interface FileOption {
  name: string
  label: string
  description: string
  type: OptionType
  default?: EngineValue
  min?: number
  max?: number
  choices?: string[]
  flag?: string
}

export const MOST_OPTIONS = 8
const MOST_CHOICES = 20
const NAME = /^[a-z][a-z0-9_]{0,29}$/
const BAD_SIGNS = /[\s{}\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u
const HIDDEN = /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}]/u

/** A value must stay a value, and inside the folder of the engine when it names a file. */
function leadsAway(choice: string): boolean {
  const parts = choice.split(/[/\\]/)
  return /^(-|~|[A-Za-z]:)/.test(choice) || !parts[0] || parts.includes('..')
}

function problemOf(option: FileOption, before: FileOption[], words: string[], command: string[]): string | undefined {
  const { name, label, type, min, max, choices = [], flag = '' } = option
  if (!label.trim()) return 'Give it a label.'
  if (!name) return 'Give it a word for the command.'
  if (!NAME.test(name)) return 'For the word use up to 30 small letters, digits and underscores, with a letter first.'
  if (words.includes(name)) return `{${name}} is already a word of this app. Choose another one.`
  if (before.some((other) => other.name === name)) return `The word ${name} is there twice.`
  if (type === 'integer' || type === 'number') {
    const whole = type === 'integer'
    for (const [limit, called] of [[min, 'smallest'], [max, 'largest']] as const) {
      if (limit === undefined || (whole && !Number.isInteger(limit))) return `Write the ${called} value${whole ? ' as a whole number' : ''}.`
      if (Math.abs(limit) > Number.MAX_SAFE_INTEGER) return `The ${called} value is too large.`
    }
    if (min! >= max!) return 'The smallest value must be smaller than the largest.'
  }
  if (type === 'choice') {
    if (choices.length < 2 || choices.length > MOST_CHOICES) return `Write 2 to ${MOST_CHOICES} choices, one per line.`
    const twice = choices.find((choice, index) => choices.indexOf(choice) !== index)
    if (twice) return `${twice} is there twice.`
    const long = choices.find((choice) => Array.from(choice).length > 60 || HIDDEN.test(choice))
    if (long) return 'A choice has at most 60 characters.'
    const away = choices.find(leadsAway)
    if (away) return `${away} may not start with - or lead out of the folder of the engine.`
  }
  if (type === 'switch' && (!flag || BAD_SIGNS.test(flag))) return 'Write one word that the command gets when it is on, for example --masks.'
  if (option.default === undefined) return 'Write the usual value.'
  const wrong = valueProblem(option as EngineSetting, option.default)
  if (wrong) return `The usual value does not fit. ${wrong}`
  const word = `{${name}}`
  const used = command.filter((part) => part.includes(word))
  if (!used.length) return `The command does not use ${word} yet.`
  if (type === 'switch' && used.some((part) => part !== word)) return `Put ${word} on a line of its own. It becomes ${flag} or is left out.`
}

/** What is wrong with each option, in their order. `words` are those that the app fills in itself. */
export const optionProblems = (options: FileOption[], words: string[], command: string[]): (string | undefined)[] =>
  options.map((option, index) => problemOf(option, options.slice(0, index), words, command))
