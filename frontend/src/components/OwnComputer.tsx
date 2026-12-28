import { canUseOwnComputer } from '../services/backend'
import NoticeFrame from './create/NoticeFrame'
import { UnpluggedIcon } from './icons'
import { ButtonLink, ConnectForm } from './ui'

/** Asks for the backend: on the visitor's own computer, or on the server of this copy of the app. */
export default function OwnComputer({ demo = true }: { demo?: boolean }) {
  const own = canUseOwnComputer()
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
