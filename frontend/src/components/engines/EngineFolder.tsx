import { ReactNode } from 'react'
import { EngineFile } from '../../lib/engineToml'
import { FileIcon } from '../icons'
import { CodeBlock } from '../ui'
import { folderName } from './draft'

const SCRIPT = /^[^{}]+\.(py|sh|bat|cmd|ps1|exe|js|mjs|jl|jar)$/i

/** The first file in the command that lies in the folder of the engine. */
function ownScript(command: string[]): string | null {
  const paths = command.map((part) => part.replace(/^\{folder\}[/\\]/, '').replace(/^\.[/\\]/, ''))
  return paths.find((path) => SCRIPT.test(path) && !/^([/\\]|[A-Za-z]:)/.test(path)) ?? null
}

function Item({ name, children }: { name: ReactNode; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-baseline gap-3 py-0.5">
      <span className="break-words font-medium">{name}</span>
      <span className="text-meta text-ink-2">{children}</span>
    </li>
  )
}

/** The folder of the engine, and where it goes on the computer when that is known. */
export default function EngineFolder({ engine, root }: { engine: EngineFile; root?: string | null }) {
  const folder = folderName(engine.id)
  const script = ownScript(engine.command)
  const usesPython = engine.command.some((part) => part.includes('{python}'))
  return (
    <div className="space-y-3">
      <div>
        <p className="flex items-center gap-2 font-semibold">
          <FileIcon className="h-[18px] w-[18px] text-ink-2" />
          <span className="min-w-0 break-words">engines/{folder}</span>
        </p>
        <ul className="pl-[26px] pt-0.5">
          <Item name="engine.toml">this file</Item>
          <Item name={script ?? 'your program'}>{script ? 'your program' : 'unless it is installed elsewhere'}</Item>
          {usesPython && <Item name=".venv">its own Python packages, if it needs any</Item>}
        </ul>
      </div>
      {root && (
        <CodeBlock label="On your computer" code={`${root}${root.includes('\\') ? '\\' : '/'}${folder}`} wrap />
      )}
    </div>
  )
}
