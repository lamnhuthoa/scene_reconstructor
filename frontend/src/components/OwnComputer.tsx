import { FormEvent, useState } from 'react'
import { useBackend } from '../hooks/useBackend'
import { DEFAULT_PORT, getLocalPort, isPort, LocalCheck } from '../services/backend'
import { UnpluggedIcon } from './icons'
import { SETUP_URL } from './Layout'
import { Button, ButtonLink, ErrorNote, Message } from './ui'

const LINK = 'font-medium text-jade underline underline-offset-4'

function Problem({ result, port }: { result: Exclude<LocalCheck, 'ok'>; port: number }) {
  if (result === 'not_allowed') {
    return (
      <>
        <p>The backend runs, but does not accept this website yet. Add this line to backend/.env:</p>
        <code className="my-2 block select-all break-all rounded bg-white px-2 py-1 text-xs">
          ALLOWED_ORIGINS={window.location.origin}
        </code>
        <p>
          Then start it again with <code className="text-xs">--env-file .env</code>
        </p>
      </>
    )
  }
  return (
    <p>
      Nothing answered on port {port}. Start the backend, and if your browser asks whether this site may reach
      your local network, allow it. Safari may block this.
    </p>
  )
}

/** Lets a published copy of the app use the backend on the visitor's own computer. */
export default function OwnComputer() {
  const { connectLocal } = useBackend()
  const [port, setPort] = useState(String(getLocalPort() ?? DEFAULT_PORT))
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ result: Exclude<LocalCheck, 'ok'>; port: number } | null>(null)
  const number = Number(port)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setFailure(null)
    const result = await connectLocal(number)
    // On success this form goes away.
    if (result !== 'ok') {
      setFailure({ result, port: number })
      setBusy(false)
    }
  }

  return (
    <Message icon={UnpluggedIcon} title="Connect your computer">
      <p>
        Building in 3D runs on your own computer and graphics card. Your photos go straight there, and never to
        this website.
      </p>
      <p>
        <a href={SETUP_URL} className={LINK}>
          Set up the backend
        </a>{' '}
        once, start it, then connect.
      </p>
      <form onSubmit={submit} className="flex flex-col items-center gap-4 pt-4">
        <label className="flex items-center gap-3 text-sm text-ink">
          Port
          <input
            inputMode="numeric"
            value={port}
            onChange={(event) => setPort(event.target.value.trim())}
            className="min-h-11 w-24 rounded-lg border border-line px-3 text-center"
          />
        </label>
        <div className="flex flex-wrap justify-center gap-3">
          <Button type="submit" variant="primary" disabled={busy || !isPort(number)}>
            {busy ? 'Connecting' : 'Connect'}
          </Button>
          <ButtonLink to="/demo">Explore the demo scene</ButtonLink>
        </div>
        {failure && (
          <ErrorNote>
            <Problem {...failure} />
          </ErrorNote>
        )}
      </form>
    </Message>
  )
}
