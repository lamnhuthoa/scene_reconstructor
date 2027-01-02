import { useRef } from 'react'
import { flushSync } from 'react-dom'
import { MOST_OPTIONS, OPTION_TYPES, OptionType } from '../../lib/engineOptions'
import { AlertIcon } from '../icons'
import { Button, Check, Field, Input, Select, TextArea } from '../ui'
import { NEW_OPTION, OptionDraft, suggestId } from './draft'

const plainText = { autoComplete: 'off', autoCapitalize: 'off', spellCheck: false }

/** "Colour detail" becomes "colour_detail", which the command can use as a word. */
const nameFor = (label: string) => suggestId(label).replace(/^[0-9_]+/, '').slice(0, 30)

function OptionFieldset({
  option,
  number,
  problem,
  inCommand,
  onChange,
  onRemove,
  onUse,
}: {
  option: OptionDraft
  number: number
  problem?: string
  /** The command mentions it. */
  inCommand: boolean
  onChange: (option: OptionDraft) => void
  onRemove: () => void
  /** Puts it in the command. */
  onUse: () => void
}) {
  const set = (change: Partial<OptionDraft>) => onChange({ ...option, ...change })
  const { type, name, label } = option
  const choices = [...new Set(option.choices.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))]
  const title = label.trim() || `Setting ${number}`

  /** The name follows the label, and the flag the name, until somebody writes an own one. */
  const rename = (now: string) =>
    set({ label: now, ...(name === nameFor(label) && { name: nameFor(now), ...follow(nameFor(now)) }) })
  const follow = (now: string) => (option.flag === (name && `--${name}`) ? { flag: now && `--${now}` } : {})

  const text = (key: 'name' | 'min' | 'max' | 'usual' | 'flag', placeholder: string) => (props: object) => (
    <Input {...props} {...plainText} placeholder={placeholder} value={option[key]} onChange={(event) => set({ [key]: event.target.value })} />
  )
  const [low, high, middle] = type === 'integer' ? ['0', '3', '2'] : ['0.02', '0.5', '0.1']

  return (
    <fieldset className="min-w-0 border-t pt-3" data-problem={problem ? '' : undefined}>
      <legend className="sr-only">{title}</legend>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h4 aria-hidden="true" className="min-w-0 truncate font-semibold">
          {title}
        </h4>
        <Button variant="word" edge="end" onClick={onRemove}>
          Remove<span className="sr-only"> {title}</span>
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Label" hint="What people read in the app.">
          {(props) => (
            <Input {...props} autoComplete="off" placeholder="Colour detail" value={label} onChange={(event) => rename(event.target.value)} />
          )}
        </Field>
        <Field label="Word" hint={name ? `{${name}} in the command.` : 'For the command, in braces.'}>
          {(props) => (
            <Input
              {...props}
              {...plainText}
              placeholder="colour_detail"
              value={name}
              onChange={(event) => set({ name: event.target.value, ...follow(event.target.value) })}
            />
          )}
        </Field>
        <Field label="Kind of value">
          {(props) => (
            <Select {...props} value={type} onChange={(event) => set({ type: event.target.value as OptionType })}>
              {Object.entries(OPTION_TYPES).map(([value, words]) => (
                <option key={value} value={value}>
                  {words}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {type === 'switch' ? (
          <Field label="When it is on" hint="The command gets this, and nothing when it is off.">
            {text('flag', '--masks')}
          </Field>
        ) : type === 'choice' ? (
          <Field label="Usual value">
            {(props) => (
              <Select
                {...props}
                value={choices.includes(option.usual) ? option.usual : (choices[0] ?? '')}
                onChange={(event) => set({ usual: event.target.value })}
              >
                {choices.length ? choices.map((choice) => <option key={choice}>{choice}</option>) : <option value="">Write the choices first</option>}
              </Select>
            )}
          </Field>
        ) : (
          <Field label="Usual value">{text('usual', middle)}</Field>
        )}
        {(type === 'integer' || type === 'number') && (
          <>
            <Field label="Smallest">{text('min', low)}</Field>
            <Field label="Largest">{text('max', high)}</Field>
          </>
        )}
        {type === 'choice' && (
          <Field label="Choices" action="One per line" className="sm:col-span-2">
            {(props) => (
              <TextArea
                {...props}
                spellCheck={false}
                autoCapitalize="off"
                rows={Math.min(8, Math.max(3, option.choices.split('\n').length))}
                placeholder={'default\nmcmc'}
                value={option.choices}
                onChange={(event) => set({ choices: event.target.value })}
              />
            )}
          </Field>
        )}
        <Field label="Explanation" action="Optional" className="sm:col-span-2">
          {(props) => (
            <Input
              {...props}
              autoComplete="off"
              placeholder="More shows shine better, and takes more memory."
              value={option.description}
              onChange={(event) => set({ description: event.target.value })}
            />
          )}
        </Field>
      </div>
      {type === 'switch' && (
        <Check checked={option.on} onChange={(event) => set({ on: event.target.checked })} className="mt-2">
          Usually on
        </Check>
      )}
      {(problem || (name && !inCommand)) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-meta">
          {problem && (
            <p role="alert" className="flex min-w-0 flex-1 basis-48 items-start gap-1.5 break-words text-bad">
              <AlertIcon className="mt-px h-4 w-4" />
              <span className="min-w-0">{problem}</span>
            </p>
          )}
          {name && !inCommand && (
            <Button size="sm" onClick={onUse}>
              Put it in the command
            </Button>
          )}
        </div>
      )}
    </fieldset>
  )
}

/** What people can change about an engine for each build, as `[[options]]` in the file. */
export default function OptionFields({
  options,
  command,
  problems,
  onChange,
  onUse,
}: {
  options: OptionDraft[]
  command: string
  /** What is wrong with each of them, where it is time to say so. */
  problems: (string | undefined)[]
  onChange: (options: OptionDraft[]) => void
  onUse: (option: OptionDraft) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const add = useRef<HTMLDivElement>(null)

  return (
    <div ref={box} data-entry="options" className="flex flex-col gap-4">
      <p className="text-ink-2">
        {options.length
          ? 'People can change these for each build. Every value is checked before your program gets it.'
          : 'For example a learning rate. People can then change it for each build, without changing this file.'}
      </p>
      {options.map((option, index) => (
        <OptionFieldset
          key={index}
          option={option}
          number={index + 1}
          problem={problems[index]}
          inCommand={command.includes(`{${option.name}}`)}
          onChange={(now) => onChange(options.map((other, at) => (at === index ? now : other)))}
          onRemove={() => {
            flushSync(() => onChange(options.filter((_, at) => at !== index)))
            // The button that had the focus is gone.
            add.current?.querySelector('button')?.focus()
          }}
          onUse={() => onUse(option)}
        />
      ))}
      {options.length < MOST_OPTIONS && (
        <div ref={add}>
          <Button
            onClick={() => {
              flushSync(() => onChange([...options, NEW_OPTION]))
              box.current?.querySelector<HTMLElement>('fieldset:last-of-type input')?.focus()
            }}
          >
            Add a setting
          </Button>
        </div>
      )}
    </div>
  )
}
