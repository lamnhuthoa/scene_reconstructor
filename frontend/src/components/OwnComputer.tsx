import { canUseOwnComputer } from '../services/backend'
import { UnpluggedIcon } from './icons'
import { ButtonLink, ConnectForm, EmptyState } from './ui'

/** Asks for the backend: on the visitor's own computer, or on the server of this copy of the app. */
export default function OwnComputer() {
  const own = canUseOwnComputer()
  return (
    <EmptyState icon={UnpluggedIcon} title={own ? 'Connect your computer' : 'No reconstruction server is connected'}>
      <p className="mx-auto max-w-sm">
        {own
          ? 'Building in 3D runs on your own computer and graphics card. Your photos go straight there, and never to this website.'
          : 'Start the backend to build from your own photos.'}
      </p>
      <div className="mx-auto max-w-sm pt-3">
        <ConnectForm />
      </div>
      <div className="mx-auto max-w-sm border-t pt-4">
        <ButtonLink to="/demo" className="w-full">
          Explore the demo scene
        </ButtonLink>
      </div>
    </EmptyState>
  )
}
