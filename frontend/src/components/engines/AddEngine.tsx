import { useState } from 'react'
import { useBackend } from '../../hooks/useBackend'
import { ApiError, refreshEngines } from '../../services/api'
import { getLocalPort } from '../../services/backend'
import { HealthResponse } from '../../types'
import { AlertIcon, CheckIcon, InfoIcon } from '../icons'
import { KeyForm } from '../ServerNotice'
import { Button, CodeBlock, ConnectForm, Panel } from '../ui'
import EngineDrawing from './EngineDrawing'
import { allEngines, whatChanged } from './list'

const STEPS = [
  { title: 'Make a folder inside engines', text: 'For any program that turns photos into PLY or GLB.' },
  { title: 'Describe it in engine.toml', text: 'What to run, and which file it writes.' },
  { title: 'Check again', text: 'Use it at once, or compare it on an old scene.' },
]

function Steps() {
  return (
    <ol className="space-y-2.5 short:space-y-2">
      {STEPS.map(({ title, text }, index) => (
        <li key={title} className="flex gap-3">
          <span aria-hidden="true" className="w-3 shrink-0 font-semibold text-ink-3">
            {index + 1}
          </span>
          <div className="min-w-0">
            <p className="font-semibold">{title}</p>
            <p className="text-meta text-ink-2">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

function whyNot(cause: unknown): string {
  // Backends from before this could be asked do not know the address.
  if (cause instanceof ApiError && (cause.status === 404 || cause.status === 405)) {
    return 'This backend is older and only looks for engines when it starts. Restart the backend to find new ones.'
  }
  return cause instanceof Error ? cause.message : 'Could not check the engines again.'
}

type Result = { ok: true; text: string } | { ok: false; text: string }

/** Looks for engines again, and says what is different now. */
function CheckAgain({ health, onAdded }: { health: HealthResponse; onAdded: (ids: string[]) => void }) {
  const { state, refresh } = useBackend()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)

  async function check() {
    setBusy(true)
    setResult(null)
    try {
      const { text, added } = whatChanged(health, await refreshEngines())
      await refresh()
      onAdded(added)
      setResult({ ok: true, text })
    } catch (cause) {
      setResult({ ok: false, text: whyNot(cause) })
    }
    setBusy(false)
  }

  const Sign = result?.ok ? CheckIcon : AlertIcon
  return (
    <div>
      <Button variant="dark" busy={busy || state === 'starting'} onClick={() => void check()} className="w-full">
        {busy ? 'Checking the folder' : state === 'starting' ? 'Your computer is starting' : 'Check again'}
      </Button>
      <p role="status" className={`flex items-start gap-1.5 break-words text-meta ${result ? 'mt-2.5' : ''}`}>
        {result && (
          <>
            <Sign strokeWidth={2} className={`mt-px h-4 w-4 ${result.ok ? 'text-good' : 'text-bad'}`} />
            <span className="min-w-0">{result.text}</span>
          </>
        )}
      </p>
    </div>
  )
}

/** How to add an engine, and the folder where it goes when this browser may know it. */
export default function AddEngine({ onAdded }: { onAdded: (ids: string[]) => void }) {
  const { state, health, canManage } = useBackend()
  const problems = health?.engine_problems ?? []
  const known = canManage && state !== 'starting' && health?.engines
  const none = known && !allEngines(health).some((engine) => engine.custom)
  const port = getLocalPort()

  return (
    <>
      {/* First, because the rest needs it. */}
      {state === 'locked' && (
        <Panel title="Unlock">
          <div className="flex flex-col gap-3 px-pad pb-5 short:pb-4">
            <p className="text-ink-2 short:hidden">With the access key you see what is missing, and can add engines.</p>
            <KeyForm />
          </div>
        </Panel>
      )}

      <Panel title="Add your own engine">
        <div className="space-y-4 px-pad pb-5 short:space-y-3 short:pb-4">
          <Steps />
          {canManage && health && (
            <>
              {health.engine_folder && <CodeBlock label="The engines folder" code={health.engine_folder} wrap />}
              <CheckAgain health={health} onAdded={onAdded} />
            </>
          )}
        </div>
      </Panel>

      {problems.length > 0 && (
        <Panel title={problems.length === 1 ? 'Could not be read' : `${problems.length} could not be read`}>
          <ul className="px-pad pb-4">
            {problems.map(({ folder, problem }) => (
              <li key={folder} className="flex items-start gap-2 border-t py-2 first:border-t-0 first:pt-0.5">
                <AlertIcon className="mt-px h-[18px] w-[18px] text-bad" />
                <span className="min-w-0 break-words">
                  <span className="block font-semibold">engines/{folder}</span>
                  <span className="block text-meta text-ink-2">{problem}</span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {none && !problems.length && (
        <Panel title="Try the example">
          <div className="space-y-2.5 px-pad pb-5 short:pb-4">
            <p className="text-ink-2">None is yours yet. This one needs no graphics card.</p>
            <CodeBlock label="In the folder of the app" code="cp -r engines/examples/relief engines/relief" wrap />
          </div>
        </Panel>
      )}

      {state === 'offline' && (
        <Panel title={port === null ? 'Connect your computer' : 'Your computer does not answer'}>
          <div className="space-y-3 px-pad pb-5">
            <p className="text-ink-2">
              {port === null
                ? 'Engines run there. Connect it to see which ones are ready, and to add yours.'
                : `Start the backend again on port ${port}. This page then connects by itself.`}
            </p>
            <ConnectForm />
          </div>
        </Panel>
      )}

      {state === 'local_only' && (
        <Panel title="Locked">
          <p className="px-pad pb-5 text-ink-2">
            This server only accepts its own computer. Open this page there to see the folder and to add engines.
          </p>
        </Panel>
      )}

      <Panel label="Trust and licences" className="lg:flex-1">
        <p className="flex items-start gap-2.5 px-pad py-4 text-meta text-ink-2 short:py-3">
          <InfoIcon className="h-5 w-5" />
          <span className="min-w-0">
            <strong className="font-semibold text-ink">Add only what you trust.</strong> An engine runs with your rights
            on your computer. Its code and its model weights often have different licences.
          </span>
        </p>
        <EngineDrawing />
      </Panel>
    </>
  )
}
