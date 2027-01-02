import { CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import EngineFileView from '../components/engines/EngineFileView'
import EngineFolder from '../components/engines/EngineFolder'
import EngineForm from '../components/engines/EngineForm'
import { ProgramGets, ProgramWrites } from '../components/engines/ProgramFacts'
import {
  checkDraft,
  EngineDraft,
  folderName,
  readDraft,
  sameDraft,
  saveDraft,
  Start,
  STARTS,
  toFile,
} from '../components/engines/draft'
import { allEngines } from '../components/engines/list'
import { usePage } from '../components/shell/page'
import {
  Button,
  Column,
  ConfirmDialog,
  CopyButton,
  DockedAction,
  EngineLicence,
  EngineName,
  Panel,
  PanelHeading,
  Segmented,
  TextLink,
  Work,
} from '../components/ui'
import { useBackend } from '../hooks/useBackend'
import { useDesktop } from '../hooks/useMedia'
import { adviseEngine, checkOptions, EngineEntry, engineToml, fileText, keptEngine } from '../lib/engineToml'
import { REPO_URL } from '../lib/links'
import { saveFile } from '../lib/saveFile'
import '../components/engines/engines.css'

const RELIEF_URL = `${REPO_URL}/blob/master/engines/examples/relief/relief.py`
const STARTING = (Object.keys(STARTS) as Start[]).map((value) => ({ value, label: STARTS[value].label }))

/** In the order of the form, in the words of its labels. */
const LABELS: [EngineEntry, string][] = [
  ['name', 'name'],
  ['id', 'id'],
  ['command', 'command'],
  ['result', 'result'],
  ['env', 'variables'],
  ['options', 'settings'],
  ['license', 'licence'],
  ['homepage', 'web page'],
]
const ENTRIES = LABELS.map(([entry]) => entry)

const filled = (draft: EngineDraft) => new Set(ENTRIES.filter((entry) => String(draft[entry]).trim() !== ''))

const download = (text: string) => saveFile(new Blob([text], { type: 'application/toml' }), 'engine.toml')

/** Writes `engine.toml` from a form. All of it happens in this browser. */
export default function EngineBuilderPage() {
  usePage({
    title: 'Describe an engine',
    back: { to: '/engines', label: 'Back to the engines' },
    hint: 'What you write stays in this browser. Nothing is sent.',
  })
  const { health } = useBackend()
  const desktop = useDesktop()
  const form = useRef<HTMLDivElement>(null)
  const [{ from, draft }, setWork] = useState(readDraft)
  /** Fields where it is time to say what is wrong. Nobody has to read errors before writing anything. */
  const [visited, setVisited] = useState(() => filled(draft))
  const [focused, setFocused] = useState<EngineEntry | null>(null)
  const [next, setNext] = useState<Start | null>(null)
  const [downloaded, setDownloaded] = useState(false)

  useEffect(() => saveDraft(from, draft), [from, draft])

  const engine = useMemo(() => toFile(draft), [draft])
  const problems = useMemo(() => checkDraft(draft), [draft])
  const folder = folderName(engine.id)
  const parts = useMemo(() => engineToml(engine, `engines/${folder}/engine.toml`), [engine, folder])
  // The id follows the name, so it is not missed before there is one.
  const isOpen = (entry: EngineEntry) => problems[entry] && !(entry === 'id' && !engine.id && !engine.name)
  const open = LABELS.filter(([entry]) => isOpen(entry))
  const onlyEmpty = open.every(([entry]) => !String(draft[entry]).trim())
  const kept = keptEngine(engine)
  const saved = downloaded && `Downloaded. Now put it in engines/${folder}`

  const advice = adviseEngine(engine)
  const same = allEngines(health).find((other) => other.custom && other.id === engine.id)
  if (same) advice.id = `${same.name} has this id already. Keep it only if this file replaces that one.`

  const visit = (...entries: EngineEntry[]) => setVisited((before) => new Set([...before, ...entries]))

  function change(now: EngineDraft) {
    if (now.kind !== draft.kind && now.command.trim()) visit('command')
    // A new setting is empty, and nobody has to read errors before writing anything.
    if (now.options.length > draft.options.length) setVisited((before) => new Set([...before].filter((entry) => entry !== 'options')))
    setWork({ from, draft: now })
    setDownloaded(false)
  }

  function begin(start: Start) {
    setWork({ from: start, draft: STARTS[start].draft })
    setVisited(filled(STARTS[start].draft))
    setDownloaded(false)
    setNext(null)
  }

  function showOpen() {
    visit(...ENTRIES)
    const [first] = open[0]
    const inside = first === 'options' ? '[data-problem]' : `[data-entry="${first}"]`
    // A setting is marked with the next render.
    setTimeout(() => form.current?.querySelector<HTMLElement>(`${inside} :is(input, textarea)`)?.focus())
  }

  const edited = !sameDraft(draft, STARTS[from].draft)
  const shown = Object.fromEntries(
    ENTRIES.filter((entry) => visited.has(entry) && isOpen(entry)).map((entry) => [entry, problems[entry]]),
  )

  return (
    <Work template="var(--builder)" className="builder lg:overflow-y-auto">
      <Panel area="form" label="The engine" scroll>
        <PanelHeading
          action={
            edited && (
              <Button variant="word" edge="end" onClick={() => setNext(from)}>
                Start over
              </Button>
            )
          }
        >
          Start from
        </PanelHeading>
        <div className="px-pad pb-4 pt-0.5">
          <Segmented
            label="Start from"
            options={STARTING}
            value={from}
            onChange={(start) => (edited ? setNext(start) : begin(start))}
          />
          <p className="mt-1.5 text-meta text-ink-2">
            {STARTS[from].text}{' '}
            {from === 'relief' && <TextLink href={RELIEF_URL}>See the script</TextLink>}
          </p>
        </div>
        <div ref={form}>
          <EngineForm
            draft={draft}
            onChange={change}
            problems={shown}
            optionProblems={visited.has('options') ? checkOptions(engine) : []}
            advice={advice}
            onFocus={setFocused}
            onLeave={(entry) => (entry === 'name' && draft.id ? visit('name', 'id') : visit(entry))}
          />
        </div>
      </Panel>

      <Column area="result">
        <EngineFileView parts={parts} marked={focused} />

        <Panel title="Where it goes" area="where" scroll>
          <div className="space-y-3 px-pad pb-5">
            <EngineFolder engine={engine} root={health?.engine_folder} />
            <p>
              Put the folder there, then choose Check again on the <TextLink to="/engines">Engines page</TextLink>.
            </p>
          </div>
          {/* The engine on the stage, as people will see it. */}
          <section aria-label="Preview" className="flex min-h-44 flex-1 flex-col border-t bg-floor short:hidden">
            <h3 className="px-pad pt-3 text-meta text-ink">On the Create page</h3>
            <div className="flex flex-1 items-center px-pad pb-4 pt-2">
              <div className="corner-lg w-full bg-panel px-4 py-3">
                <EngineName engine={{ id: '', available: true, custom: true, name: kept.name || 'Your engine' }} />
                {kept.description && <p className="break-words text-meta text-ink-2">{kept.description}</p>}
                <EngineLicence
                  engine={{
                    id: kept.id,
                    name: kept.name,
                    non_commercial: kept.non_commercial,
                    available: true,
                    license: kept.license || 'not named yet',
                    homepage: problems.homepage ? undefined : kept.homepage,
                  }}
                  className="block break-words"
                />
                {kept.options.some(({ label }) => label) && (
                  <p className="break-words text-meta text-ink-2">
                    Engine settings: {kept.options.map(({ label }) => label).filter(Boolean).join(', ')}
                  </p>
                )}
              </div>
            </div>
          </section>
        </Panel>

        <Panel title="What your program gets" area="gets" half>
          <div className="px-pad pb-4">
            <ProgramGets kind={draft.kind} options={engine.options} />
          </div>
        </Panel>

        <Panel title="What it must write" area="writes" half>
          <div className="px-pad pb-4">
            <ProgramWrites kind={draft.kind} />
          </div>
        </Panel>
      </Column>

      <div
        className={`builder-action grid max-lg:sticky max-lg:bottom-[var(--bottom)] max-lg:z-10 low:static ${
          open.length || desktop ? '' : 'grid-cols-2'
        }`}
        style={{ '--area': 'action' } as CSSProperties}
      >
        {open.length > 0 ? (
          <DockedAction
            place="slab"
            variant="dark"
            onClick={showOpen}
            facts={`${onlyEmpty ? 'It needs' : 'Not right yet'}: ${open.map(([, label]) => label).join(', ')}`}
          >
            {onlyEmpty ? 'Show what is missing' : 'Show what to fix'}
          </DockedAction>
        ) : (
          <>
            {!desktop && (
              <CopyButton
                text={fileText(parts)}
                variant="dark"
                size="lg"
                className="!min-h-16 !justify-start !rounded-none !px-pad !text-name"
              />
            )}
            <DockedAction
              place="slab"
              onClick={() => {
                download(fileText(parts))
                setDownloaded(true)
              }}
              facts={desktop && (saved || `For the folder engines/${folder}`)}
            >
              Download
            </DockedAction>
          </>
        )}
        <p role="status" className="sr-only">
          {saved}
        </p>
      </div>

      <ConfirmDialog
        open={next !== null}
        onClose={() => setNext(null)}
        title="Replace what you wrote?"
        confirm="Replace it"
        cancel="Keep it"
        onConfirm={() => next && begin(next)}
      >
        The form starts again from “{next && STARTS[next].label}”. What is in it now is gone then.
      </ConfirmDialog>
    </Work>
  )
}
