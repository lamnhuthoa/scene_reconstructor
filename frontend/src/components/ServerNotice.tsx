import { FormEvent, useState } from 'react'
import { BackendState, useBackend } from '../hooks/useBackend'
import { SETUP_URL } from '../lib/links'
import { AlertIcon, KeyIcon } from './icons'
import OwnComputer from './OwnComputer'
import { Button, ButtonLink, EmptyState, Field, Input, Loading } from './ui'

/** Asks for the access key of a private server. */
export function KeyForm({ className = '' }: { className?: string }) {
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
    <form onSubmit={submit} className={`flex flex-col gap-3 text-left ${className}`}>
      <Field label="Access key" error={rejected && 'The server did not accept this key.'}>
        {(props) => (
          <Input
            type="password"
            autoComplete="off"
            value={key}
            onChange={(event) => {
              setKey(event.target.value)
              setRejected(false)
            }}
            {...props}
            className="!h-11"
          />
        )}
      </Field>
      <Button type="submit" variant="dark" size="lg" busy={busy} disabled={!key.trim()}>
        {busy ? 'Checking' : 'Unlock'}
      </Button>
    </form>
  )
}

const DEMO = (
  <ButtonLink to="/demo" size="lg">
    Explore the demo scene
  </ButtonLink>
)

/** Says why the server cannot be used right now, and what to do instead. Fills the region around it. */
export default function ServerNotice({ state }: { state: Exclude<BackendState, 'ready'> }) {
  const { health } = useBackend()

  switch (state) {
    case 'checking':
      return <Loading label="Looking for the reconstruction server" />

    case 'starting':
      return <Loading label="The server is starting. This page will update by itself." />

    case 'locked':
      return (
        <EmptyState icon={KeyIcon} title="This server is private">
          <p>Enter its access key to upload photos and see its scenes. The demo needs no key.</p>
          <KeyForm className="mx-auto max-w-sm pt-3" />
        </EmptyState>
      )

    case 'local_only':
      return (
        <EmptyState icon={KeyIcon} title="This server only accepts its own computer" actions={DEMO}>
          <p>To use it from here, its owner has to set an access key on the server.</p>
        </EmptyState>
      )

    case 'cannot_train':
      return (
        <EmptyState
          icon={AlertIcon}
          title="Your computer cannot build now"
          actions={
            <>
              <ButtonLink href={SETUP_URL} target="_blank" rel="noreferrer" variant="dark" size="lg">
                Read the setup guide
              </ButtonLink>
              {DEMO}
            </>
          }
        >
          <p>{health?.runtime_error}</p>
        </EmptyState>
      )

    case 'offline':
      return <OwnComputer />
  }
}
