import { FileOption } from '../../lib/engineOptions'
import { EngineKind, PLACEHOLDERS } from '../../lib/engineToml'
import { ENGINES_URL } from '../../lib/links'
import { TextLink } from '../ui'

/** From engines/README.md. */
const MEANING: Record<string, string> = {
  dataset:
    'A folder with the photos in images/ and a binary COLMAP model in sparse/0/. It is a copy, so you may change it.',
  photo: 'The photo as a PNG file, turned upright.',
  output: 'An empty folder for what your program writes.',
  steps: 'How many training steps were chosen, for example 30000.',
  triangles: 'How many triangles were chosen, for example 50000.',
  python: 'The Python in the .venv of your engine, or that of the backend.',
  folder: 'The folder of your engine. The program also starts there.',
}

/** What each word becomes when the program starts. */
export function ProgramGets({ kind, options }: { kind: EngineKind; options: FileOption[] }) {
  const own = options.filter(({ name }) => name && !(name in MEANING))
  return (
    <table className="w-full text-left text-meta">
      <thead className="sr-only">
        <tr>
          <th scope="col">Word</th>
          <th scope="col">What it becomes</th>
        </tr>
      </thead>
      <tbody>
        {[
          ...PLACEHOLDERS[kind].words.map((word) => [word, MEANING[word]]),
          ...own.map(({ name, label, type, flag }) => [
            name,
            type === 'switch' ? `${flag || 'Its word'} when “${label}” is on, and nothing when it is off.` : `What was chosen for “${label}”.`,
          ]),
        ].map(([word, meaning], index) => (
          <tr key={index} className="border-t align-baseline first:border-t-0">
            <th scope="row" className="w-0 whitespace-nowrap py-2 pl-0 pr-4 font-semibold">{`{${word}}`}</th>
            <td className="py-2 pr-0 text-ink-2">{meaning}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function ProgramWrites({ kind }: { kind: EngineKind }) {
  return (
    <div className="space-y-2 text-meta text-ink-2">
      {kind === 'scene' ? (
        <>
          <p>
            <strong className="font-semibold text-ink">A PLY file of Gaussian splats</strong> with x y z, f_dc_*,
            opacity, scale_* and rot_*. The app makes the GLB from it.
          </p>
          <p>
            Lines like “step: 100 loss: 0.05”, or a tqdm bar as long as {'{steps}'}, count the steps in the job log. With
            a loss they also draw the training error chart.
          </p>
        </>
      ) : (
        <>
          <p>
            <strong className="font-semibold text-ink">A GLB file</strong> with Y up and the front facing +Z.
          </p>
          <p>Give it a material. Colours without a material look almost black.</p>
        </>
      )}
      <p>
        <TextLink href={ENGINES_URL}>All details</TextLink>
      </p>
    </div>
  )
}
