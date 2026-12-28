import { useEffect, useRef } from 'react'
import { EngineEntry, FilePart, fileText } from '../../lib/engineToml'
import { useDesktop } from '../../hooks/useMedia'
import { CopyButton, Panel } from '../ui'

/** Keys quieter than what they are set to. */
function Line({ text }: { text: string }) {
  if (text.startsWith('#')) return <span className="text-ink-3">{text}</span>
  const [, key, value] = /^([\w-]+ =)([^]*)$/.exec(text) ?? []
  return key ? (
    <>
      <span className="text-ink-2">{key}</span>
      {value}
    </>
  ) : (
    text
  )
}

/** The file as it will be saved. The lines of the field with the focus are marked. */
export default function EngineFileView({ parts, marked }: { parts: FilePart[]; marked: EngineEntry | null }) {
  const box = useRef<HTMLPreElement>(null)
  const desktop = useDesktop()

  useEffect(() => {
    if (!desktop || !marked) return
    const line = box.current?.querySelector<HTMLElement>(`[data-line="${marked}"]`)
    if (!line || !box.current) return
    // Not `scrollIntoView`, which would also move the page around it.
    const { offsetTop: top, offsetHeight: height } = line
    const { scrollTop, clientHeight } = box.current
    if (top < scrollTop) box.current.scrollTop = top
    else if (top + height > scrollTop + clientHeight) box.current.scrollTop = top + height - clientHeight + 12
  }, [marked, desktop])

  return (
    <Panel
      title="engine.toml"
      area="file"
      // On phones the slab at the bottom copies it.
      action={
        desktop && (
          <CopyButton text={fileText(parts)} variant="word" size="md" edge="end" />
        )
      }
    >
      <pre
        ref={box}
        tabIndex={0}
        aria-label="The file"
        className="corner relative mx-pad mb-5 min-h-32 flex-1 overflow-auto whitespace-pre-wrap break-words bg-well py-2.5 font-sans leading-5 focus-visible:-outline-offset-4"
      >
        <code className="font-sans">
          {parts.map((part, index) => (
            <span
              key={part.entry ?? index}
              data-line={part.entry}
              className={`block px-3 transition-colors ${marked && part.entry === marked ? 'bg-tint-2' : ''}`}
            >
              <Line text={part.text} />
            </span>
          ))}
        </code>
      </pre>
    </Panel>
  )
}
