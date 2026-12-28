import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { usePage } from '../components/shell/page'
import { Column, DockedAction, Work } from '../components/ui'
import { AboutScene, BuildOwn, LookAround } from '../components/viewer/DemoDock'
import { OpenedFile, openFile } from '../components/viewer/file'
import FileDrop from '../components/viewer/FileDrop'
import ViewerStage, { STAGE_ROWS } from '../components/viewer/ViewerStage'
import { SCENE_FILES, takePickedFile } from '../lib/pickedFile'

/** As the layout `tool`, with the main action under the column. */
const TEMPLATE = '"bar side" var(--tool) "main side" minmax(0,1fr) "main end" minmax(var(--action-low),auto) / minmax(0,1fr) var(--side)'

const FOLDER = `${import.meta.env.BASE_URL}demo-scene/`
const DEMO = { url: `${FOLDER}pagoda-detailed.splat`, bytes: 13_663_136 }
const LIGHT_DEMO = { url: `${FOLDER}pagoda.splat`, bytes: 5_872_448 }

/** Phones and slow connections get the smaller file. */
function demoFile() {
  const { saveData } = (navigator as { connection?: { saveData?: boolean } }).connection ?? {}
  return window.matchMedia('(min-width: 1024px)').matches && !saveData ? DEMO : LIGHT_DEMO
}

export default function DemoPage() {
  const { key } = useLocation()
  const [demo] = useState(demoFile)
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<OpenedFile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(0)

  usePage({
    title: file?.name ?? 'Demo scene',
    hint: 'You can also drop a 3D file anywhere on this page. Nothing is uploaded.',
  })

  useEffect(() => {
    if (!file) return
    return () => URL.revokeObjectURL(file.url)
  }, [file])

  const show = useCallback(async (picked: File) => {
    const request = ++latest.current
    const opened = await openFile(picked)
    if (request !== latest.current) {
      if ('url' in opened) URL.revokeObjectURL(opened.url)
      return
    }
    if ('problem' in opened) setError(opened.problem)
    else {
      setFile(opened)
      setError(null)
    }
  }, [])

  const showDemo = useCallback(() => {
    latest.current += 1
    setFile(null)
    setError(null)
  }, [])

  // A file that was chosen on another page. Without one, a link to this page leads to the demo.
  const arrived = useRef<string | null>(null)
  useEffect(() => {
    if (arrived.current === key) return
    const first = arrived.current === null
    arrived.current = key
    const picked = takePickedFile()
    if (picked) void show(picked)
    else if (!first) showDemo()
  }, [key, show, showDemo])

  return (
    <Work template={TEMPLATE} rows={STAGE_ROWS.alone} className="viewer-demo">
      <ViewerStage
        // A file of the same kind can be another scene, so nothing of the old one may stay.
        key={file?.url ?? 'demo'}
        label={file?.name ?? 'Demo scene'}
        scene={
          file
            ? { url: file.url, format: file.format }
            : { url: demo.url, format: 'splat', manifestUrl: `${FOLDER}scene_manifest.json`, useManifestCamera: true, autoRotate: true }
        }
      />
      <Column>
        <AboutScene file={file} demo={demo} onBack={showDemo} />
        <LookAround file={file !== null} />
        <BuildOwn />
      </Column>
      <DockedAction place="cell" area="end" error={error} facts="PLY, SPLAT, KSPLAT or GLB" onClick={() => input.current?.click()}>
        {file ? 'Open another 3D file' : 'Open a 3D file'}
      </DockedAction>
      <input
        ref={input}
        type="file"
        accept={SCENE_FILES}
        aria-label="Choose a 3D file"
        className="hidden"
        onChange={(event) => {
          const picked = event.target.files?.[0]
          // The same file can be chosen again.
          event.target.value = ''
          if (picked) void show(picked)
        }}
      />
      <FileDrop onFile={(picked) => void show(picked)} />
    </Work>
  )
}
