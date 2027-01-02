import { useId, useState } from 'react'
import { useDesktop, useMedia, useWide } from '../../hooks/useMedia'
import { EngineOption } from '../../types'
import { AlertIcon } from '../icons'
import {
  ButtonLink,
  Check,
  EngineLicence,
  EngineName,
  EnginePicker,
  EngineRow,
  EngineSettingsRow,
  OptionList,
  RowButton,
  Segmented,
  Sheet,
  StateTag,
  TextLink,
} from '../ui'
import AnglePicture from './AnglePicture'
import { CreateChoices, Setting } from './choices'
import { Mode } from './draft'
import MeshPicture from './MeshPicture'

const DRAWING = 'h-auto w-full max-w-40 short:max-w-24'

const chosenOption = ({ options, value }: Setting) => options.find((option) => option.value === value)

/** The licence at the end of a heading, where there is room for its name only. */
function Licence({ setting: { engine } }: { setting: Setting }) {
  if (!engine?.license) return null
  return (
    <span className="min-w-0 text-meta text-ink-2">
      <span className="sr-only">Licence: </span>
      {engine.homepage ? (
        // The link itself is cut when it is long, because a span that does it would also cut its focus ring.
        <TextLink href={engine.homepage} title={`Project page of ${engine.name ?? engine.id}`} className="-my-1 block truncate py-1">
          {engine.license}
        </TextLink>
      ) : (
        engine.license
      )}
    </span>
  )
}

/** Three cells with a small drawing, because the words alone do not say what is meant. */
function PictureCells({ setting, disabled }: { setting: Setting; disabled: boolean }) {
  const name = useId()
  return (
    <div role="radiogroup" aria-label={setting.label} className="grid grid-cols-3">
      {setting.options.map(({ value, label, description }) => {
        const chosen = value === setting.value
        return (
          <label key={value} title={description} className={`relative flex ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
            <input
              type="radio"
              name={name}
              value={value}
              checked={chosen}
              disabled={disabled}
              onChange={() => setting.onChange(value)}
              className="peer absolute inset-0 h-full w-full cursor-[inherit] opacity-0"
            />
            <span
              className={`corner pointer-events-none flex w-full flex-col items-center justify-center gap-2 px-1 py-3 text-center short:gap-0.5 short:py-1.5 transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink ${
                chosen
                  ? 'bg-dark font-semibold text-on-dark'
                  : 'font-medium text-ink-2 peer-enabled:peer-hover:bg-tint peer-enabled:peer-hover:text-ink'
              }`}
            >
              {setting.id === 'angle' ? (
                <AnglePicture angle={value} className={DRAWING} />
              ) : (
                <MeshPicture detail={value} className={DRAWING} />
              )}
              {label}
            </span>
          </label>
        )
      })}
    </div>
  )
}

function SettingBlock({ setting, pictures, notes, disabled }: { setting: Setting; pictures: boolean; notes: boolean; disabled: boolean }) {
  const chosen = chosenOption(setting)
  return (
    <div className="flex flex-col border-t px-pad py-3.5 md:max-lg:odd:border-r lg:flex-1 lg:justify-center short:py-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="shrink-0 font-semibold">{setting.label}</h3>
        <Licence setting={setting} />
      </div>
      <div className="mb-1.5 mt-1.5 short:mb-1 short:mt-1">
        {pictures ? (
          <PictureCells setting={setting} disabled={disabled} />
        ) : setting.options.length > 1 ? (
          <Segmented
            label={setting.label}
            options={setting.options.map((option) => ({ ...option, title: option.description }))}
            value={setting.value}
            onChange={setting.onChange}
            disabled={disabled}
          />
        ) : (
          <p className="font-medium">{chosen?.label}</p>
        )}
      </div>
      {notes && <p className="text-meta text-ink-2">{chosen?.note ?? chosen?.description}</p>}
    </div>
  )
}

/** On phones a setting is one row, and all its options are in a sheet with room to explain them. */
function SettingRow({ setting, pictures, disabled }: { setting: Setting; pictures: boolean; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="border-t">
      <RowButton
        label={setting.label}
        value={chosenOption(setting)?.label}
        disabled={disabled}
        onClick={() => setOpen(true)}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title={setting.label}>
        <OptionList
          label={setting.label}
          value={setting.value}
          onChange={setting.onChange}
          options={setting.options.map(({ value, label, description }) => ({
            value,
            description: pictures ? undefined : description,
            title: pictures ? (
              <>
                {setting.id === 'angle' ? (
                  <AnglePicture angle={value} className="h-14 w-[72px] shrink-0" />
                ) : (
                  <MeshPicture detail={value} className="h-14 w-[72px] shrink-0" />
                )}
                <span className="min-w-0 flex-1 pl-1">
                  {label}
                  <span className="block text-meta font-normal text-ink-2">{description}</span>
                </span>
              </>
            ) : (
              label
            ),
          }))}
        />
        {setting.engine && (
          <p className="border-t px-pad py-3">
            <EngineLicence engine={setting.engine} />
          </p>
        )}
      </Sheet>
    </div>
  )
}

/** The engine first, because it decides about the rest. Then only what it can use. */
export default function Settings({ mode, choices, disabled }: { mode: Mode; choices: CreateChoices; disabled: boolean }) {
  const [picking, setPicking] = useState(false)
  const { engine, engines, settings, chooseEngine, ownValues, chooseOwn, measurable, measure, chooseMeasure } = choices
  // The rows that only some engines and backends have.
  const own = (engine?.options?.length ? 57 : 0) + (measurable ? 61 : 0)
  const wide = useWide()
  const desktop = useDesktop()
  // One photo has few settings, so there is room to draw them.
  const pictures = mode === 'one'
  // The bars, the start cell, the headings and this block itself need 452 px, and then each setting its share.
  const roomy = useMedia(`(min-height: ${452 + own + settings.length * (pictures ? 206 : 118)}px)`)

  // A low window has no room for the lines under the settings. The same words are the tip of each option.
  const notes = !useMedia(`(min-width: 1024px) and (max-height: ${(settings.length > 4 ? 895 : 778) + own}px)`)

  return (
    <>
      {engine && (
        <EngineRow engine={engine} disabled={disabled} onChange={() => setPicking(true)} className="border-t px-pad py-3 short:py-2" />
      )}
      {Boolean(engine?.options?.length) && (
        <div className="border-t">
          <EngineSettingsRow engine={engine} values={ownValues} onChange={chooseOwn} disabled={disabled} />
        </div>
      )}
      <div className="flex flex-col md:max-lg:grid md:max-lg:grid-cols-2 lg:min-h-fit lg:flex-1">
        {settings.map((setting) =>
          wide ? (
            <SettingBlock key={setting.id} setting={setting} pictures={pictures && setting.id !== 'device'} notes={notes} disabled={disabled} />
          ) : (
            <SettingRow key={setting.id} setting={setting} pictures={pictures && setting.id !== 'device'} disabled={disabled} />
          ),
        )}
        {/* On a tablet it takes the place that is free when the number of settings is odd. */}
        {wide && !desktop && settings.length % 2 > 0 && <OwnEngine className="border-t px-pad py-3.5" />}
      </div>
      {measurable && (
        <div className="border-t px-pad pb-2.5 pt-1.5">
          <Check checked={measure} disabled={disabled} onChange={(event) => chooseMeasure(event.target.checked)} className="w-full font-semibold lg:!min-h-7">
            Measure the scene
          </Check>
          <p className="text-meta text-ink-2">With every eighth photo, which the engine does not get.</p>
        </div>
      )}
      {desktop && roomy && <OwnEngine className="border-t px-pad py-4" />}
      <EnginePicker
        open={picking}
        onClose={() => setPicking(false)}
        title={mode === 'many' ? 'Engine for many photos' : 'Engine for one photo'}
        engines={engines}
        value={engine?.id}
        onChange={chooseEngine}
      />
    </>
  )
}

/** What stands in the way when no engine for this way of building is ready. */
export function MissingEngines({ engines }: { engines: EngineOption[] }) {
  return (
    <>
      <ul className="flex flex-1 flex-col">
        {engines.map((engine) => (
          <li key={engine.id} className="flex max-h-44 flex-1 flex-col justify-center border-t px-pad py-3">
            <div className="flex items-center justify-between gap-3">
              <EngineName engine={engine} />
              <StateTag tone="plain" icon={AlertIcon}>
                Not ready
              </StateTag>
            </div>
            {engine.reason && <p className="mt-0.5 break-words text-meta text-ink-2">{engine.reason}</p>}
          </li>
        ))}
        {!engines.length && <li className="border-t px-pad py-3 text-ink-2">None is installed yet.</li>}
      </ul>
      <OwnEngine className="border-t px-pad py-4" />
    </>
  )
}

/** Bringing an own engine is a main feature, so it is said here too when there is room for it. */
function OwnEngine({ className = '' }: { className?: string }) {
  return (
    <div className={className}>
      <h3 className="font-semibold">Your own engine</h3>
      <p className="mb-3 mt-1 text-meta text-ink-2">Any program that turns photos into a PLY or GLB can build here.</p>
      <ButtonLink to="/engines/new" className="w-full">
        Describe an engine
      </ButtonLink>
    </div>
  )
}
