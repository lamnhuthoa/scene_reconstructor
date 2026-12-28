import { FormEvent, useState } from 'react'
import { SETUP_URL } from '../../lib/links'
import { useBackend } from '../../hooks/useBackend'
import { useMedia } from '../../hooks/useMedia'
import { canUseOwnComputer, DEFAULT_PORT, getLocalPort, isPort, LocalCheck } from '../../services/backend'
import { Button, CopyButton, TextLink } from './button'
import { Input } from './form'
import { CodeBlock, ErrorNote } from './notes'

type Failure = { result: Exclude<LocalCheck, 'ok'>; port: number }

/** Phones and tablets. They cannot run the backend, and this website only asks the device that it is open on. */
const useTouch = () => useMedia('(hover: none) and (pointer: coarse)')

function Problem({ result, port, touch }: Failure & { touch: boolean }) {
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
  if (touch) {
    return (
      <p>
        Nothing answered on port {port} of this device. The backend runs on your computer, so open this website there.
      </p>
    )
  }
  return (
    <p>
      Nothing answered on port {port}. Start the backend, and if your browser asks whether this site may reach
      your local network, allow it. Safari may block this.
    </p>
  )
}

/** Says that the computer is the place for this, and helps to get there. */
function OpenThere() {
  const address = window.location.origin
  return (
    <div className="space-y-2.5">
      <p>
        <strong className="font-semibold">This works on the computer that runs the backend.</strong> Open this website
        there.
      </p>
      {'share' in navigator ? (
        // It also fails when somebody closes the list without a choice.
        <Button size="lg" className="w-full" onClick={() => void navigator.share({ url: address }).catch(() => undefined)}>
          Send the address
        </Button>
      ) : (
        <CopyButton text={address} label="Copy the address" size="lg" className="w-full" />
      )}
    </div>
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
  const touch = useTouch()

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
      {own && touch && <OpenThere />}
      {own ? (
        <form onSubmit={submit} className="flex flex-wrap items-center gap-3">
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
          <Problem {...failure} touch={touch} />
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
