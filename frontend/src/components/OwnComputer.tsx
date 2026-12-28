import { canUseOwnComputer, getLocalPort } from '../services/backend'
import NoticeFrame from './create/NoticeFrame'
import { UnpluggedIcon } from './icons'
import { ButtonLink, ConnectForm } from './ui'

/** Asks for the backend: on the visitor's own computer, or on the server of this copy of the app. */
export default function OwnComputer({ demo = true }: { demo?: boolean }) {
  const own = canUseOwnComputer()
  const port = getLocalPort()
  if (port !== null) {
    return (
      <NoticeFrame
        icon={UnpluggedIcon}
        title="Your computer does not answer"
        text={`Start the backend again on port ${port}. This page then connects by itself, and your scenes are still there.`}
      >
        <ConnectForm long={false} />
        {demo && <ButtonLink to="/demo">Explore the demo scene</ButtonLink>}
      </NoticeFrame>
    )
  }
  return (
    <NoticeFrame
      icon={UnpluggedIcon}
      title={own ? 'Connect your computer' : 'No reconstruction server is connected'}
      text={
        own
          ? 'Building in 3D runs on your own graphics card. Your photos go straight there, and never to this website.'
          : 'Start the backend to build from your own photos.'
      }
    >
      <ConnectForm />
      {demo && <ButtonLink to="/demo">Explore the demo scene</ButtonLink>}
    </NoticeFrame>
  )
}
