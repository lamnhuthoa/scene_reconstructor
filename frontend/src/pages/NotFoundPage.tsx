import { UnpluggedIcon } from '../components/icons'
import { ButtonLink, Message } from '../components/ui'

export default function NotFoundPage() {
  return (
    <Message
      icon={UnpluggedIcon}
      title="There is no page at this address"
      actions={
        <ButtonLink to="/" variant="primary">
          Go to the home page
        </ButtonLink>
      }
    />
  )
}
