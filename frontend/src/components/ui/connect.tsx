import { FormEvent, useState } from 'react'
import { SETUP_URL } from '../../lib/links'
import { useBackend } from '../../hooks/useBackend'
import { canUseOwnComputer, DEFAULT_PORT, getLocalPort, isPort, LocalCheck } from '../../services/backend'
import { Button, TextLink } from './button'
import { Input } from './form'
import { CodeBlock, ErrorNote } from './notes'

type Failure = { result: Exclude<LocalCheck, 'ok'>; port: number }

function Problem({ result, port }: Failure) {
  if (result === 'not_allowed') {
    return (
      <div className="space-y-2">
        <p>
          The backend runs, but does not accept this website yet. Add this line, then start it again with --env-file
          .env
        </p>
        <CodeBlock label="In backend/.env" code={`ALLOWED_ORIGINS=${window.location.origin}`} wrap />
      </div>
    )
  }
  return (
    <p>
      Nothing answered on port {port}. Start the backend, and if your browser asks whether this site may reach
      your local network, allow it. Safari may block this.
    </p>
  )
}

/** For a copy of the app that has a fixed server: it can only look again. */
function CheckAgain() {
  const { refresh } = useBackend()
  const [busy, setBusy] = useState(false)

  async function check() {
    setBusy(true)
    await refresh()
    setBusy(false)
  }

  return (
    <Button variant="dark" size="lg" busy={busy} onClick={() => void check()} className="w-full">
      {busy ? 'Checking' : 'Check again'}
    </Button>
  )
}

/**
 * Port and Connect, with what went wrong. On success the page around it changes by
 * itself. `long` adds the notes about the setup and the browser.
 */
export function ConnectForm({ long = true, className = '' }: { long?: boolean; className?: string }) {
  const { connectLocal } = useBackend()
  const [port, setPort] = useState(String(getLocalPort() ?? DEFAULT_PORT))
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const number = Number(port)
  const own = canUseOwnComputer()

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setFailure(null)
    const result = await connectLocal(number)
    setBusy(false)
    if (result !== 'ok') setFailure({ result, port: number })
  }

  return (
    <div className={`flex flex-col gap-3 text-left ${className}`}>
      {own ? (
        <form onSubmit={submit} className="flex items-center gap-3">
          <label className="flex items-center gap-3 font-medium">
            Port
            <Input
              inputMode="numeric"
              autoComplete="off"
              value={port}
              onChange={(event) => setPort(event.target.value.trim())}
              className="!h-11 !w-20 text-center"
            />
          </label>
          <Button type="submit" variant="dark" size="lg" busy={busy} disabled={!isPort(number)} className="flex-1">
            {busy ? 'Connecting' : 'Connect'}
          </Button>
        </form>
      ) : (
        <CheckAgain />
      )}
      {failure && (
        <ErrorNote>
          <Problem {...failure} />
        </ErrorNote>
      )}
      {long && (
        <p className="text-meta text-ink-2">
          <TextLink href={SETUP_URL}>Set up the backend</TextLink> once and start it, then{' '}
          {own ? 'connect on that same computer. If the browser asks to reach your local network, allow it.' : 'check again.'}
        </p>
      )}
    </div>
  )
}
