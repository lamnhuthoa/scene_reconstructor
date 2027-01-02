import { FocusEvent, ReactNode, useRef } from 'react'
import { flushSync } from 'react-dom'
import { EngineEntry, Messages, PLACEHOLDERS, splitCommand } from '../../lib/engineToml'
import { AlertIcon } from '../icons'
import { Button, Check, Field, Input, PanelHeading, Segmented, TextArea } from '../ui'
import { changeKind, EngineDraft, suggestId, withOption } from './draft'
import OptionFields from './OptionFields'

export interface EngineFormProps {
  draft: EngineDraft
  onChange: (draft: EngineDraft) => void
  /** What the backend would refuse, for the fields where it is time to say so. */
  problems: Messages
  /** The same for each setting of the engine, in their order. */
  optionProblems: (string | undefined)[]
  /** What works, but may surprise. */
  advice: Messages
  /** The field with the focus, or null when it left. */
  onFocus: (entry: EngineEntry | null) => void
  onLeave: (entry: EngineEntry) => void
}

const entryOf = (target: EventTarget) =>
  ((target as Element).closest<HTMLElement>('[data-entry]')?.dataset.entry as EngineEntry | undefined) ?? null

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t">
      <PanelHeading>{title}</PanelHeading>
      <div className="flex flex-col gap-4 px-pad pb-5 pt-0.5">{children}</div>
    </section>
  )
}

/** Puts a text where the cursor is, in a way that the browser can undo. */
function insert(field: HTMLTextAreaElement, text: string, write: (value: string) => void) {
  field.focus()
  if (document.execCommand?.('insertText', false, text)) return
  const { selectionStart: start, selectionEnd: end, value } = field
  // At once, because the new value moves the cursor to the end.
  flushSync(() => write(value.slice(0, start) + text + value.slice(end)))
  field.setSelectionRange(start + text.length, start + text.length)
}

/** A word is an argument of its own, except where the text leads on to it, as in `--out=` or `{output}/`. */
const LEADS_ON = /(^|[=:,/\\"'_-])$/
const GOES_ON = /^($|[:,./\\"'_-])/

function asArgument(word: string, { value, selectionStart: start, selectionEnd: end }: HTMLTextAreaElement): string {
  const before = value.slice(value.lastIndexOf('\n', start - 1) + 1, start)
  const after = value.slice(end).split('\n', 1)[0]
  return `${LEADS_ON.test(before) ? '' : '\n'}${word}${GOES_ON.test(after) ? '' : '\n'}`
}

const EXAMPLE = {
  scene: '{python}\ntrain.py\n{dataset}\n{output}\n{steps}',
  photo: '{python}\ntrain.py\n{photo}\n{output}/model.glb\n{triangles}',
}

/** The program and its arguments, one on each line, with the words that the app fills in. */
function CommandField({
  draft,
  onChange,
  hint,
  error,
}: {
  draft: EngineDraft
  onChange: (command: string) => void
  hint?: ReactNode
  error?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const visited = useRef(false)
  const lines = draft.command.split('\n')
  // Most people paste the whole line that they use in a terminal.
  const joined = lines.findIndex((line) => splitCommand(line.trim()).length > 1)

  function add(word: string) {
    const field = box.current?.querySelector('textarea')
    if (!field) return
    // Nobody has put the cursor anywhere yet, so the word goes to the end.
    if (!visited.current) field.setSelectionRange(field.value.length, field.value.length)
    visited.current = true
    insert(field, asArgument(word, field), onChange)
  }

  function split() {
    onChange(lines.flatMap((line, index) => (index === joined ? splitCommand(line.trim()) : [line])).join('\n'))
  }

  return (
    <div ref={box} data-entry="command" className="flex flex-col gap-2.5">
      <Field label="Command" action="One argument per line" error={error} hint={hint}>
        {(props) => (
          <TextArea
            {...props}
            rows={Math.min(14, Math.max(6, lines.length))}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            placeholder={EXAMPLE[draft.kind]}
            value={draft.command}
            onFocus={() => {
              visited.current = true
            }}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </Field>
      {joined >= 0 && (
        <div className="corner flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-well py-1.5 pl-3 pr-1.5 text-meta [--tint:var(--raise)]">
          <p className="min-w-0 flex-1 basis-48 break-words py-1">
            Line {joined + 1} has spaces, and goes to the program as one argument.
          </p>
          <Button size="sm" onClick={split}>
            Split it
          </Button>
        </div>
      )}
      <div role="group" aria-label="Words that the app fills in" className="flex flex-wrap gap-1 sm:gap-1.5">
        {[
          ...PLACEHOLDERS[draft.kind].words,
          // Settings of the engine are words too.
          ...new Set(draft.options.map(({ name }) => name.trim()).filter((name) => name && !PLACEHOLDERS[draft.kind].words.includes(name))),
        ].map((word) => (
          <Button
            key={word}
            size="sm"
            title={`Put {${word}} where the cursor is`}
            onClick={() => add(`{${word}}`)}
            className="!px-2 sm:!px-2.5"
          >
            {`{${word}}`}
          </Button>
        ))}
      </div>
    </div>
  )
}

const FROM = [
  { value: 'scene' as const, label: 'Many photos' },
  { value: 'photo' as const, label: 'One photo' },
]

/** The entries of `engine.toml` as fields, in the order in which people think about them. */
export default function EngineForm({ draft, onChange, problems, optionProblems, advice, onFocus, onLeave }: EngineFormProps) {
  const set = <K extends keyof EngineDraft>(key: K, value: EngineDraft[K]) => onChange({ ...draft, [key]: value })

  /** The id follows the name until somebody writes an own one. */
  const rename = (name: string) =>
    onChange({ ...draft, name, id: draft.id === suggestId(draft.name) ? suggestId(name) : draft.id })

  /** The hint, or what is worth knowing about what was written. */
  const hint = (entry: EngineEntry, text: ReactNode) =>
    advice[entry] ? (
      <span className="flex items-start gap-1.5 text-warn">
        <AlertIcon className="mt-px h-4 w-4" />
        <span className="min-w-0 break-words">{advice[entry]}</span>
      </span>
    ) : (
      text
    )

  const leave = (event: FocusEvent) => {
    const entry = entryOf(event.target)
    // From the text to a chip below it, the field is still the same.
    if (entry && !(event.relatedTarget && entryOf(event.relatedTarget) === entry)) onLeave(entry)
    onFocus(null)
  }

  return (
    <div onFocus={(event) => onFocus(entryOf(event.target))} onBlur={leave}>
      <Section title="What it is">
        <div data-entry="kind">
          <p className="mb-1.5 font-medium">It builds from</p>
          <Segmented
            label="It builds from"
            options={FROM}
            value={draft.kind}
            onChange={(kind) => onChange(changeKind(draft, kind))}
          />
          <p className="mt-1.5 text-meta text-ink-2">
            {draft.kind === 'scene'
              ? 'A scene of Gaussian splats, written as a PLY file.'
              : 'A 3D model of one object, written as a GLB file.'}
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div data-entry="name">
            <Field label="Name" error={problems.name} hint={hint('name', 'Shown on the Create page.')}>
              {(props) => (
                <Input
                  {...props}
                  autoComplete="off"
                  placeholder="Lab splats"
                  value={draft.name}
                  onChange={(event) => rename(event.target.value)}
                />
              )}
            </Field>
          </div>
          <div data-entry="id">
            <Field label="Id" error={problems.id} hint={hint('id', 'Do not change it later.')}>
              {(props) => (
                <Input
                  {...props}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder="lab_splats"
                  value={draft.id}
                  onChange={(event) => set('id', event.target.value)}
                />
              )}
            </Field>
          </div>
        </div>
        <div data-entry="description">
          <Field
            label="Description"
            action="Optional"
            hint={hint('description', 'One short sentence: what it is good at, or what it needs.')}
          >
            {(props) => (
              <Input
                {...props}
                autoComplete="off"
                placeholder="Our own trainer, with depth supervision."
                value={draft.description}
                onChange={(event) => set('description', event.target.value)}
              />
            )}
          </Field>
        </div>
      </Section>

      <Section title="What to run">
        <CommandField
          draft={draft}
          onChange={(command) => set('command', command)}
          error={problems.command}
          hint={hint('command', 'First the program, then what it gets. The words in braces are filled in for each build.')}
        />
        <div data-entry="result">
          <Field
            label="Result"
            error={problems.result}
            hint={hint(
              'result',
              draft.kind === 'scene'
                ? 'The file your program writes, without {output}/. {steps} and {last_step}, which is one less, are filled in.'
                : 'The file your program writes, without {output}/.',
            )}
          >
            {(props) => (
              <Input
                {...props}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder={draft.kind === 'scene' ? 'scene.ply' : 'model.glb'}
                value={draft.result}
                onChange={(event) => set('result', event.target.value)}
              />
            )}
          </Field>
        </div>
        <div data-entry="env">
          <Field
            label="Environment variables"
            action="Optional"
            error={problems.env}
            hint={hint('env', 'One per line, as NAME=value.')}
          >
            {(props) => (
              <TextArea
                {...props}
                rows={Math.min(8, Math.max(2, draft.env.split('\n').length))}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                placeholder="CUDA_VISIBLE_DEVICES=0"
                value={draft.env}
                onChange={(event) => set('env', event.target.value)}
                className="!min-h-0"
              />
            )}
          </Field>
        </div>
        <div data-entry="needs_cuda" className="-my-1.5">
          <Check checked={draft.needs_cuda} onChange={(event) => set('needs_cuda', event.target.checked)}>
            It needs an NVIDIA card with CUDA
          </Check>
        </div>
      </Section>

      <Section title="Its own settings">
        <OptionFields
          options={draft.options}
          command={draft.command}
          problems={optionProblems}
          onChange={(options) => set('options', options)}
          onUse={(option) => set('command', withOption(draft.command, option))}
        />
      </Section>

      <Section title="Whose it is">
        <div className="grid gap-4 sm:grid-cols-2">
          <div data-entry="license">
            <Field label="Licence" error={problems.license} hint={hint('license', 'Of the code and the model weights.')}>
              {(props) => (
                <Input
                  {...props}
                  autoComplete="off"
                  placeholder="MIT"
                  value={draft.license}
                  onChange={(event) => set('license', event.target.value)}
                />
              )}
            </Field>
          </div>
          <div data-entry="homepage">
            <Field label="Web page" error={problems.homepage} hint="Where it comes from.">
              {(props) => (
                <Input
                  {...props}
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder="https://github.com/me/lab-splats"
                  value={draft.homepage}
                  onChange={(event) => set('homepage', event.target.value)}
                />
              )}
            </Field>
          </div>
        </div>
        <div data-entry="non_commercial" className="-my-1.5">
          <Check checked={draft.non_commercial} onChange={(event) => set('non_commercial', event.target.checked)}>
            For non-commercial use only
          </Check>
        </div>
      </Section>
    </div>
  )
}
