import { FormEvent, useState } from 'react'
import { BackendState, useBackend } from '../hooks/useBackend'
import { SETUP_URL } from '../lib/links'
import { getLocalPort } from '../services/backend'
import NoticeFrame from './create/NoticeFrame'
import { AlertIcon, KeyIcon } from './icons'
import OwnComputer from './OwnComputer'
import { Button, ButtonLink, Field, Input } from './ui'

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

/** Says why the computer cannot be used right now, and what to do instead. Fills the region around it. */
export default function ServerNotice({
  state,
  demo = true,
}: {
  state: Exclude<BackendState, 'ready'>
  /** Leave the way to the demo out when the page has one of its own. */
  demo?: boolean
}) {
  const { health, disconnectLocal } = useBackend()
  const explore = demo && <ButtonLink to="/demo">Explore the demo scene</ButtonLink>
  // A computer that does not let this browser in can be left again.
  const leave = getLocalPort() !== null && <Button onClick={disconnectLocal}>Disconnect</Button>

  switch (state) {
    case 'checking':
      return <NoticeFrame status title="Looking for your computer" text="This takes a moment." />

    case 'starting':
      return (
        <NoticeFrame
          status
          title="Your computer is starting"
          text="It looks for its graphics card and engines. This page changes by itself."
        />
      )

    case 'locked':
      return (
        <NoticeFrame
          icon={KeyIcon}
          title="This server is private"
          text="Enter its access key to upload photos and see its scenes. The demo needs no key."
        >
          <KeyForm />
          {leave}
          {explore}
        </NoticeFrame>
      )

    case 'local_only':
      return (
        <NoticeFrame
          icon={KeyIcon}
          title="This server only accepts its own computer"
          text="To use it from here, its owner has to set an access key on the server."
        >
          {leave}
          {explore}
        </NoticeFrame>
      )

    case 'cannot_train':
      return (
        <NoticeFrame
          icon={AlertIcon}
          title="Your computer cannot build now"
          text={health?.runtime_error ?? 'The setup guide says what it needs.'}
        >
          <ButtonLink href={SETUP_URL} target="_blank" rel="noreferrer" variant="dark" size="lg">
            Read the setup guide
          </ButtonLink>
          <ButtonLink to="/engines">See what each engine needs</ButtonLink>
          {explore}
        </NoticeFrame>
      )

    case 'offline':
      return <OwnComputer demo={demo} />
  }
}
