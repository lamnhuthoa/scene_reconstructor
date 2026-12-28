import { FormEvent, useState } from 'react'
import { BackendState, useBackend } from '../hooks/useBackend'
import { canUseOwnComputer } from '../services/backend'
import { AlertIcon, KeyIcon, UnpluggedIcon } from './icons'
import { SETUP_URL } from './Layout'
import OwnComputer from './OwnComputer'
import { Button, buttonClass, ButtonLink, Loading, Message } from './ui'

function DemoLink() {
  return (
    <ButtonLink to="/demo" variant="primary">
      Explore the demo scene
    </ButtonLink>
  )
}

function KeyForm() {
  const { unlock } = useBackend()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [rejected, setRejected] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    const accepted = await unlock(key)
    // On success the notice, and this form with it, goes away.
    if (!accepted) {
      setRejected(true)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto flex w-full max-w-sm flex-col gap-3">
      <label htmlFor="access-key" className="text-sm font-medium">
        Access key
      </label>
      <input
        id="access-key"
        type="password"
        autoComplete="off"
        value={key}
        onChange={(event) => {
          setKey(event.target.value)
          setRejected(false)
        }}
        aria-invalid={rejected}
        aria-describedby={rejected ? 'access-key-error' : undefined}
        className="min-h-11 w-full rounded-lg border border-line px-3 text-center"
      />
      {rejected && (
        <p id="access-key-error" role="alert" className="text-sm text-red-700">
          The server did not accept this key.
        </p>
      )}
      <Button type="submit" variant="primary" disabled={busy || !key.trim()}>
        {busy ? 'Checking' : 'Unlock'}
      </Button>
    </form>
  )
}

/** Says why the server cannot be used right now, and what to do instead. */
export default function ServerNotice({ state }: { state: Exclude<BackendState, 'ready'> }) {
  const { health, refresh } = useBackend()

  if (state === 'checking') return <Loading label="Looking for the reconstruction server" />

  if (state === 'locked') {
    return (
      <Message icon={KeyIcon} title="This server is private" actions={<KeyForm />}>
        <p>Enter its access key to upload photos and see its scenes. The demo needs no key.</p>
      </Message>
    )
  }

  if (state === 'local_only') {
    return (
      <Message icon={KeyIcon} title="This server only accepts its own computer" actions={<DemoLink />}>
        <p>To use it from here, its owner has to set an access key on the server.</p>
      </Message>
    )
  }

  if (state === 'starting') return <Loading label="The server is starting. This page will update by itself." />

  if (state === 'cannot_train') {
    return (
      <Message
        icon={AlertIcon}
        title="The server cannot train right now"
        actions={
          <>
            <DemoLink />
            <a href={SETUP_URL} className={buttonClass()}>
              Read the setup guide
            </a>
          </>
        }
      >
        <p>{health?.runtime_error}</p>
      </Message>
    )
  }

  if (canUseOwnComputer()) return <OwnComputer />

  return (
    <Message
      icon={UnpluggedIcon}
      title="No reconstruction server is connected"
      actions={
        <>
          <DemoLink />
          <Button onClick={() => void refresh()}>Check again</Button>
        </>
      }
    >
      <p>
        Start the backend to build from your own photos. The{' '}
        <a href={SETUP_URL} className="font-medium text-jade underline underline-offset-4">
          setup guide
        </a>{' '}
        explains how. The demo works without it.
      </p>
    </Message>
  )
}
