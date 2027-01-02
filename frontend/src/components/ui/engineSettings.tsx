import { useRef, useState } from 'react'
import { numberText, readNumber, settingsOf, settingsSummary, valueProblem, valuesFor } from '../../lib/engineOptions'
import { engineText } from '../../lib/engines'
import { EngineOption, EngineSetting, EngineValue, EngineValues } from '../../types'
import { Button, DockedAction } from './button'
import { Dialog } from './dialog'
import { Check, Field, Input, Segmented, Select } from './form'
import { RowButton } from './panel'

const ROW = 'border-t px-pad py-3.5 first:border-t-0'
const isNumber = ({ type }: EngineSetting) => type === 'integer' || type === 'number'

/** Short words stand side by side, longer ones in a list. */
const fitsInARow = ({ choices = [] }: EngineSetting) => choices.length <= 4 && choices.join('').length <= 26

/** What is in a field. Numbers are text until they are read, or "0." could not be typed. */
const asText = (value: EngineValue) => (typeof value === 'number' ? numberText(value) : value)
const asValue = (setting: EngineSetting, text: string | boolean): unknown =>
  isNumber(setting) && typeof text === 'string' ? readNumber(text) : text

function SettingField({
  setting,
  value,
  error,
  onChange,
}: {
  setting: EngineSetting
  value: string | boolean
  error?: string
  onChange: (value: string | boolean) => void
}) {
  const { label, description, type, choices = [], default: usual } = setting

  if (type === 'switch') {
    return (
      <div className={ROW}>
        <Check checked={value === true} onChange={(event) => onChange(event.target.checked)} className="-my-1.5 font-medium">
          {label}
        </Check>
        {description && <p className="mt-1.5 text-meta text-ink-2">{description}</p>}
      </div>
    )
  }
  if (type === 'choice' && fitsInARow(setting)) {
    return (
      <div className={ROW}>
        <h3 className="mb-1.5 font-medium">{label}</h3>
        <Segmented
          label={label}
          options={choices.map((choice) => ({ value: choice, label: choice }))}
          value={String(value)}
          onChange={onChange}
        />
        {description && <p className="mt-1.5 text-meta text-ink-2">{description}</p>}
      </div>
    )
  }
  if (type === 'choice') {
    return (
      <div className={ROW}>
        <Field label={label} hint={description}>
          {(props) => (
            <Select {...props} value={String(value)} onChange={(event) => onChange(event.target.value)}>
              {choices.map((choice) => (
                <option key={choice}>{choice}</option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    )
  }
  return (
    <div className={ROW}>
      <Field
        label={label}
        action={`${numberText(setting.min ?? 0)} to ${numberText(setting.max ?? 0)}`}
        hint={[description, `Usually ${asText(usual)}.`].filter(Boolean).join(' ')}
        error={error}
      >
        {(props) => (
          <Input
            {...props}
            // A phone shows no minus beside its digits.
            inputMode={(setting.min ?? 0) < 0 ? 'text' : type === 'integer' ? 'numeric' : 'decimal'}
            autoComplete="off"
            value={String(value)}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </Field>
    </div>
  )
}

function SettingsDialog({
  engine,
  values,
  onChange,
  onClose,
}: {
  engine: EngineOption
  values: EngineValues
  onChange: (values: EngineValues) => void
  onClose: () => void
}) {
  const settings = settingsOf(engine)
  const fill = (from: EngineValues) => Object.fromEntries(settings.map(({ name }) => [name, asText(from[name])]))
  const [texts, setTexts] = useState<Record<string, string | boolean>>(() => fill(values))
  // Nobody has to read errors while typing.
  const [checked, setChecked] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const problems = settings.map((setting) => valueProblem(setting, asValue(setting, texts[setting.name])))

  function use() {
    if (problems.some(Boolean)) {
      setChecked(true)
      // The fields are marked after the next render.
      setTimeout(() => list.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus())
      return
    }
    onChange(Object.fromEntries(settings.map((setting) => [setting.name, asValue(setting, texts[setting.name]) as EngineValue])))
    onClose()
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Engine settings"
      description={`Only ${engineText(engine.id, engine).name} has these.`}
      footer={
        <Button variant="word" edge="start" onClick={() => setTexts(fill(valuesFor(settings)))}>
          Usual values
        </Button>
      }
      action={
        <DockedAction place="dialog" variant="dark" onClick={use}>
          Use them
        </DockedAction>
      }
    >
      <div
        ref={list}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.type === 'text') use()
        }}
      >
        {settings.map((setting, index) => (
          <SettingField
            key={setting.name}
            setting={setting}
            value={texts[setting.name]}
            error={checked ? problems[index] : undefined}
            onChange={(value) => setTexts((before) => ({ ...before, [setting.name]: value }))}
          />
        ))}
      </div>
    </Dialog>
  )
}

/** The settings that an engine has of its own, as one row that opens them. Nothing for other engines. */
export function EngineSettingsRow({
  engine,
  values,
  onChange,
  disabled,
}: {
  engine: EngineOption | undefined
  values: EngineValues
  onChange: (values: EngineValues) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const settings = settingsOf(engine)
  if (!engine || !settings.length) return null
  return (
    <>
      <RowButton label="Engine settings" value={settingsSummary(settings, values)} disabled={disabled} onClick={() => setOpen(true)} />
      {open && <SettingsDialog engine={engine} values={values} onChange={onChange} onClose={() => setOpen(false)} />}
    </>
  )
}
