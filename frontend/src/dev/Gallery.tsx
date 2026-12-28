import { ReactNode, useState } from 'react'
import {
  AgainIcon,
  CompareIcon,
  GuidesIcon,
  PhotosIcon,
  ScenesIcon,
  TrashIcon,
} from '../components/icons'
import * as icons from '../components/icons'
import { usePage } from '../components/shell/page'
import {
  BuildSign,
  Button,
  ButtonLink,
  Check,
  CodeBlock,
  ConfirmDialog,
  ConnectForm,
  CopyButton,
  Dialog,
  DockedAction,
  EmptyState,
  EngineLicence,
  EngineName,
  EnginePicker,
  EngineRow,
  ErrorNote,
  FactRows,
  Field,
  IconButton,
  Input,
  LAYOUTS,
  Loading,
  Notice,
  OptionList,
  Panel,
  Region,
  RowButton,
  ScaleMeter,
  SceneTile,
  SearchField,
  Segmented,
  Select,
  Sheet,
  StartRows,
  StateTag,
  StatusTag,
  Steps,
  Tag,
  TextArea,
  TextLink,
  Toolbar,
  Work,
} from '../components/ui'
import { DETAILS } from '../lib/detail'
import { countOf } from '../lib/format'
import { EngineOption, JobStatus, JobSummary } from '../types'

const ENGINES: EngineOption[] = [
  { id: '3dgut', available: true, name: '3DGUT', license: 'Apache-2.0', homepage: 'https://example.com/a' },
  {
    id: 'my_splats',
    available: true,
    custom: true,
    name: 'Lab splats',
    description: 'Our own trainer with depth supervision, from the course project.',
    license: 'CC BY-NC 4.0',
    homepage: 'https://example.com/b',
    non_commercial: true,
  },
  {
    id: 'brush',
    available: false,
    reason: 'Not installed. See docs/setup.md.',
    name: 'Brush',
    license: 'Apache-2.0',
    homepage: 'https://example.com/c',
  },
]

const COLOURS = [
  'desk', 'panel', 'raise', 'well', 'wall', 'stage', 'lit', 'ink', 'ink-2', 'ink-3', 'line', 'strong', 'key', 'key-hi',
  'now', 'now-edge', 'live', 'warn', 'good', 'bad', 'bad-tint', 'tint', 'tint-2', 'dark', 'dark-hi', 'tick', 'rim',
]

const STATUSES: JobStatus[] = ['uploaded', 'posing', 'training', 'ready', 'cancelled', 'failed']

function job(status: JobStatus, name: string, picture: string | null = null): JobSummary {
  return {
    job_id: status,
    status,
    created_at: new Date(Date.now() - 12 * 60_000).toISOString(),
    original_filename: name,
    input_count: 48,
    files: {},
    metrics:
      status === 'ready'
        ? {
            input_count: 48,
            registered_views: 48,
            processing_time_s: 2172,
            iterations: 30000,
            artifact_format: 'ply',
            pipeline_mode: '3dgut',
            device: 'cuda:0',
          }
        : null,
    error: status === 'failed' ? 'COLMAP could not place enough photos. Take more photos with more overlap between them.' : null,
    thumbnail: picture,
    ply_bytes: null,
    has_artifact: status === 'ready',
  }
}

const JOBS = [
  job('ready', 'buddha-head.jpg', '/demo-scene/poster.webp'),
  job('training', 'chateau-courtyard.jpg'),
  job('failed', 'living-room.jpg', '/demo-scene/poster.webp'),
  job('cancelled', 'a-toy-with-a-very-long-file-name-from-my-phone-IMG_20261227_183012.jpg', '/demo-scene/poster.webp'),
]

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t bg-panel px-pad py-5">
      <h2 className="mb-4 text-title">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

const Line = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center gap-3">{children}</div>

function Controls() {
  const [mode, setMode] = useState('many')
  const [quality, setQuality] = useState('high')
  const [filter, setFilter] = useState('all')
  const [what, setWhat] = useState('splats')
  const [detail, setDetail] = useState<string>('balanced')
  const [search, setSearch] = useState('buddha')
  return (
    <>
      <Segmented
        label="What to build from"
        className="max-w-64"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'many', label: 'Many photos' },
          { value: 'one', label: 'One photo' },
        ]}
      />
      <Segmented
        label="Quality"
        className="max-w-sm"
        value={quality}
        onChange={setQuality}
        options={[
          { value: 'quick', label: 'Quick' },
          { value: 'standard', label: 'Standard' },
          { value: 'high', label: 'High quality' },
          { value: 'ultra', label: 'Ultra', disabled: true, title: 'Not on this computer' },
        ]}
      />
      <Segmented
        label="Filter by status"
        fit="content"
        className="max-w-xl"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All', count: 7 },
          { value: 'ready', label: 'Ready', count: 4 },
          { value: 'building', label: 'Building', count: 1 },
          { value: 'cancelled', label: 'Cancelled', count: 1 },
          { value: 'failed', label: 'Failed', count: 1 },
        ]}
      />
      <Segmented
        label="What to show"
        as="tabs"
        className="max-w-64"
        value={what}
        onChange={setWhat}
        options={[
          { value: 'splats', label: 'Splat scene', icon: ScenesIcon },
          { value: 'model', label: 'GLB model', icon: GuidesIcon },
        ]}
      />
      <Segmented
        label="Disabled"
        disabled
        className="max-w-64"
        value="a"
        onChange={() => undefined}
        options={[
          { value: 'a', label: 'Light' },
          { value: 'b', label: 'Dark' },
        ]}
      />
      <div className="max-w-sm">
        <OptionList
          label="GLB model"
          value={detail}
          onChange={setDetail}
          options={DETAILS.map(({ id, name, description }) => ({
            value: id as string,
            title: name,
            description,
            disabled: id === 'detailed',
          }))}
        />
      </div>
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <Field label="Name" hint="Shown on the Create page.">
          {(props) => <Input defaultValue="Lab splats" {...props} />}
        </Field>
        <Field label="Id" error="2 to 40 small letters, digits and underscores">
          {(props) => <Input defaultValue="Lab splats!" {...props} />}
        </Field>
        <Field label="Command" action="One argument per line">
          {(props) => <TextArea placeholder="{python}" {...props} />}
        </Field>
        <Field label="Result">
          {(props) => (
            <Select {...props}>
              <option>A scene from many photos</option>
              <option>A model from one photo</option>
            </Select>
          )}
        </Field>
        <SearchField label="Search scenes" value={search} onChange={setSearch} />
        <SearchField label="Search scenes, empty" value="" onChange={setSearch} placeholder="Search scenes" />
        <Check defaultChecked>Needs an NVIDIA card</Check>
        <Input disabled defaultValue="Disabled" aria-label="Disabled" />
      </div>
    </>
  )
}

function Dialogs() {
  const [open, setOpen] = useState<string | null>(null)
  const [engine, setEngine] = useState('3dgut')
  const [detail, setDetail] = useState<string>('balanced')
  const close = () => setOpen(null)
  const chosen = ENGINES.find(({ id }) => id === engine) ?? ENGINES[0]
  return (
    <>
      <Line>
        {['Dialog', 'Sheet', 'Confirm', 'Confirm with error'].map((name) => (
          <Button key={name} onClick={() => setOpen(name)}>
            {name}
          </Button>
        ))}
      </Line>
      <EngineRow className="max-w-md" engine={chosen} onChange={() => setOpen('Engines')} />
      <EngineRow className="max-w-md" engine={ENGINES[1]} onChange={() => setOpen('Engines')} disabled />
      <div className="max-w-md space-y-1">
        <EngineName engine={ENGINES[1]} />
        <EngineLicence engine={ENGINES[1]} />
      </div>
      <div className="max-w-md">
        <RowButton label="Quality" value="High quality" onClick={() => setOpen('Sheet')} />
        <RowButton label="Photo matching" note="COLMAP" value="Difficult photos with little texture" onClick={() => setOpen('Sheet')} />
        <RowButton label="Not now" value="Disabled" disabled onClick={() => undefined} />
      </div>
      <EnginePicker open={open === 'Engines'} onClose={close} engines={ENGINES} value={engine} onChange={setEngine} />
      <Dialog
        open={open === 'Dialog'}
        onClose={close}
        title="Build again with another engine"
        description="The same photos, as a new scene."
        footer={<span className="text-meta text-ink-2">Uses the cameras of the first scene.</span>}
        action={
          <DockedAction place="dialog" onClick={close}>
            Start building
          </DockedAction>
        }
      >
        <p className="px-pad py-4">The content scrolls when it is longer than the window.</p>
      </Dialog>
      <Sheet open={open === 'Sheet'} onClose={close} title="GLB model">
        <OptionList
          label="GLB model"
          value={detail}
          onChange={setDetail}
          options={DETAILS.map(({ id, name, description }) => ({ value: id as string, title: name, description }))}
        />
      </Sheet>
      <ConfirmDialog
        open={open === 'Confirm' || open === 'Confirm with error'}
        onClose={close}
        title="Cancel the build?"
        confirm="Cancel the build"
        cancel="Keep building"
        onConfirm={close}
        error={open === 'Confirm with error' ? 'The server did not answer. Check that it is running.' : null}
      >
        <p>The work done so far will be lost.</p>
      </ConfirmDialog>
    </>
  )
}

function Docked() {
  const facts = '24 photos, High quality, 3DGUT'
  return (
    <>
      <div className="relative -mx-pad h-64 bg-floor">
        <DockedAction place="stage" to="/demo">
          Explore the demo scene
        </DockedAction>
      </div>
      {/* A cell is as high as its place in the layout, here 108 px. */}
      <div className="-mx-pad grid gap-px sm:grid-cols-2 lg:grid-cols-4 [&>*]:h-[108px] [&>*]:!static">
        <DockedAction place="cell" facts={facts}>
          Start building
        </DockedAction>
        <DockedAction place="cell" busy facts="12 of 24 photos sent">
          Uploading
        </DockedAction>
        <DockedAction place="cell" disabled facts="Add at least 1 more photo">
          Start building
        </DockedAction>
        <DockedAction place="cell" error="The server did not answer. Check that it is running.">
          Try again
        </DockedAction>
      </div>
      <div className="max-w-sm space-y-4">
        <DockedAction place="slab">Start building</DockedAction>
        <DockedAction place="slab" variant="dark" facts="It opens on GitHub" href="https://example.com">
          Read the setup guide
        </DockedAction>
      </div>
    </>
  )
}

/** Every component in every state, at /__gallery while developing. */
export default function Gallery() {
  usePage({ title: 'Gallery', back: { to: '/', label: 'Back to Home' }, hint: 'Only while developing.' })

  return (
    <div className="-mx-pad -my-6">
      <Section title="Type">
        <p className="text-display">Turn your photos into 3D, xoay cảnh vật của bạn</p>
        <p className="text-head">Building in 3D, đang dựng</p>
        <p className="text-name">buddha-head, tượng Phật</p>
        <p className="text-title">Recent scenes</p>
        <p>Body and controls. The photos go straight to your computer. Ảnh đi thẳng tới máy tính của bạn.</p>
        <p className="text-meta text-ink-2">Secondary facts, 67 photos, 36 min 12 s</p>
      </Section>

      <Section title="Colours">
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-9">
          {COLOURS.map((name) => (
            <li key={name} className="text-meta">
              <span className="corner block h-10" style={{ background: `var(--${name})` }} />
              {name}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Buttons">
        {(['key', 'dark', 'tint', 'word', 'danger'] as const).map((variant) => (
          <Line key={variant}>
            <Button variant={variant} size="lg">
              Large {variant}
            </Button>
            <Button variant={variant} size="md">
              Open scene
            </Button>
            <Button variant={variant} size="sm">
              Small
            </Button>
            <Button variant={variant} size="md" disabled>
              Disabled
            </Button>
            <Button variant={variant} size="md" busy>
              Connecting
            </Button>
          </Line>
        ))}
        <Line>
          <ButtonLink to="/demo" variant="dark">
            <PhotosIcon />
            With an icon
          </ButtonLink>
          <CopyButton text="copied" />
          <IconButton label="Build again" icon={AgainIcon} />
          <IconButton label="Compare" icon={CompareIcon} variant="tint" />
          <IconButton label="Compare" icon={CompareIcon} variant="dark" />
          <IconButton label="Delete" icon={TrashIcon} variant="danger" />
          <IconButton label="Delete" icon={TrashIcon} disabled />
          <TextLink to="/jobs">A link in the app</TextLink>
          <TextLink href="https://example.com" alone>
            A link beside a heading
          </TextLink>
        </Line>
      </Section>

      <Section title="Docked actions">
        <Docked />
      </Section>

      <Section title="States">
        <Line>
          {STATUSES.map((status) => (
            <StatusTag key={status} status={status} />
          ))}
        </Line>
        <Line>
          <StateTag tone="good">Ready</StateTag>
          <StateTag tone="warn">Not installed</StateTag>
          <StateTag tone="plain" icon={icons.ComputerIcon}>
            Runs on your computer
          </StateTag>
          <Tag>Yours</Tag>
          {['h-4 w-4', 'h-5 w-5', 'h-7 w-7', 'h-12 w-12'].map((size) => (
            <BuildSign key={size} className={size} />
          ))}
          <BuildSign className="h-12 w-12" still />
        </Line>
        <div className="grid gap-6 sm:grid-cols-2">
          <Steps
            status="training"
            message="Training with 3DGUT for 30,000 steps on 48 of 48 photos..."
            notes={{ 'Prepare photos': 'The photos are on your computer.' }}
          />
          <div className="space-y-6">
            <Steps status="posing" layout="bar" />
            <Steps status="training" layout="line" />
            <Steps status="posing" onePhoto message="Preparing the photo" />
          </div>
        </div>
        <ScaleMeter value={2} />
        <ScaleMeter value={24} />
        <ScaleMeter value={100} />
      </Section>

      <Section title="Choices and fields">
        <Controls />
      </Section>

      <Section title="Dialogs, engines and rows">
        <Dialogs />
      </Section>

      <Section title="Notices">
        <div className="grid max-w-4xl gap-4 sm:grid-cols-2">
          <Notice title="Same photos as buddha-head" action={<Button size="sm">Compare</Button>}>
            Both scenes share one frame, so they can stand side by side.
          </Notice>
          <Notice tone="warn">An engine runs with your rights on your computer. Add only what you trust.</Notice>
          <Notice tone="good">The engines were checked again.</Notice>
          <ErrorNote action={<Button size="sm">Try again</Button>}>The server did not answer. Check that it is running.</ErrorNote>
        </div>
        <CodeBlock
          className="max-w-xl"
          label="engine.toml"
          code={'id = "my_engine"\nname = "My engine"\ncommand = ["{python}", "train.py", "--data", "{dataset}", "--out", "{output}", "--steps", "{steps}"]'}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex">
            <EmptyState icon={ScenesIcon} title="No scenes yet" actions={<Button>Start a build</Button>}>
              <p>Your first one will show up here.</p>
            </EmptyState>
          </div>
          <div className="flex">
            <Loading label="Loading your scenes" />
          </div>
        </div>
      </Section>

      <Section title="Picture tiles">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {JOBS.map((item, index) => (
            <li key={item.job_id}>
              <SceneTile job={item} selected={index === 0} row />
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Icons">
        <ul className="flex flex-wrap gap-4">
          {Object.entries(icons).map(([name, Icon]) => (
            <li key={name} title={name}>
              <Icon className="h-6 w-6" />
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Docked regions">
        <div className="-mx-pad flex h-[760px] flex-col border-y max-lg:h-auto">
          <Work template={LAYOUTS.hub}>
            <Region area="stage" className="min-h-72 bg-floor p-pad">
              <h3 className="text-name">The stage</h3>
            </Region>
            <Panel area="top" title="Start">
              <StartRows />
            </Panel>
            <Panel area="side" half title="Connect your computer">
              <ConnectForm className="px-pad pb-5" />
            </Panel>
            <Panel area="low" title="Recent scenes" action={<TextLink to="/jobs" alone>All {countOf(7, 'scene')}</TextLink>}>
              <p className="px-pad">Tiles</p>
            </Panel>
            <Panel area="end" half title="Details" action={<Button variant="word" edge="end">Clear</Button>}>
              <FactRows
                fill
                rows={[
                  ['Graphics card', 'cuda:0'],
                  ['Photos', 48],
                  ['Left out without a value', null],
                  ['Made with', '3DGUT'],
                ]}
              />
            </Panel>
          </Work>
        </div>
        <Toolbar>
          <span>A toolbar</span>
          <span className="ml-auto" />
          <Button variant="word" edge="end">
            Remove all
          </Button>
        </Toolbar>
      </Section>
    </div>
  )
}
