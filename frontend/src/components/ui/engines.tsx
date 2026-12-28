import { ReactNode, useState } from 'react'
import { engineText } from '../../lib/engines'
import { EngineOption } from '../../types'
import { AlertIcon } from '../icons'
import { Button, ButtonLink, DockedAction, TextLink } from './button'
import { Dialog } from './dialog'
import { OptionList } from './form'
import { StateTag, Tag } from './status'

/** The licence of an engine, linked to its project, and a note when it forbids commercial use. */
export function EngineLicence({ engine, className = '' }: { engine: EngineOption; className?: string }) {
  if (!engine.license) return null
  return (
    <span className={`text-meta text-ink-2 ${className}`}>
      Licence:{' '}
      {engine.homepage ? (
        <TextLink href={engine.homepage} title={`Project page of ${engine.name ?? engine.id}`}>
          {engine.license}
        </TextLink>
      ) : (
        engine.license
      )}
      {engine.non_commercial && <strong className="font-semibold text-ink">. For non-commercial use only</strong>}
    </span>
  )
}

/** Its name, and "Yours" when the owner of the computer added it. */
export function EngineName({ engine }: { engine: EngineOption }) {
  const { name } = engineText(engine.id, engine)
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span title={name} className="min-w-0 truncate font-semibold">
        {name}
      </span>
      {engine.custom && <Tag>Yours</Tag>}
    </span>
  )
}

/** The chosen engine as a setting: name, licence, and a word that opens the picker. Give it `px-pad` in a panel. */
export function EngineRow({
  engine,
  label = 'Engine',
  onChange,
  disabled = false,
  action,
  className = '',
}: {
  engine: EngineOption
  label?: string
  /** Opens the picker. Without it there is no button. */
  onChange?: () => void
  disabled?: boolean
  /** Something else instead of the button. */
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <div className="min-w-0 flex-1">
        <p className="sr-only">{label}</p>
        <EngineName engine={engine} />
        <EngineLicence engine={engine} className="block" />
      </div>
      {action ??
        (onChange && (
          <Button variant="word" edge="end" disabled={disabled} aria-haspopup="dialog" onClick={onChange}>
            Change
            <span className="sr-only"> {label.charAt(0).toLowerCase() + label.slice(1)}</span>
          </Button>
        ))}
    </div>
  )
}

/** Every engine for one job. Those that are missing something are listed with the server's reason. */
export function EnginePicker({
  open,
  onClose,
  title = 'Choose an engine',
  description,
  engines,
  value,
  onChange,
}: {
  open: boolean
  onClose: () => void
  title?: string
  description?: string
  engines: EngineOption[]
  value: string | undefined
  onChange: (id: string) => void
}) {
  // The choice counts when it is confirmed, so arrow keys can look around first.
  const [draft, setDraft] = useState<string>()
  const ordered = [...engines].sort((a, b) => Number(b.available) - Number(a.available))
  const chosen = engines.find((engine) => engine.id === (draft ?? value))

  function close() {
    setDraft(undefined)
    onClose()
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title={title}
      description={description}
      footer={
        <ButtonLink to="/engines/new" variant="word" edge="start">
          Describe an engine
        </ButtonLink>
      }
      action={
        <DockedAction
          place="dialog"
          variant="dark"
          disabled={!chosen?.available}
          onClick={() => {
            if (chosen) onChange(chosen.id)
            close()
          }}
        >
          {chosen ? `Use ${engineText(chosen.id, chosen).name}` : 'Use it'}
        </DockedAction>
      }
    >
      <OptionList
        label={title}
        value={draft ?? value}
        onChange={setDraft}
        options={ordered.map((engine) => ({
          value: engine.id,
          disabled: !engine.available,
          title: (
            <>
              {engineText(engine.id, engine).name}
              {engine.custom && <Tag>Yours</Tag>}
              {!engine.available && (
                <StateTag tone="plain" icon={AlertIcon}>
                  Not ready
                </StateTag>
              )}
            </>
          ),
          description: engineText(engine.id, engine).description,
          extra: (
            <>
              {!engine.available && engine.reason && <p className="mb-1 text-ink">{engine.reason}</p>}
              <EngineLicence engine={engine} />
            </>
          ),
        }))}
      />
    </Dialog>
  )
}
