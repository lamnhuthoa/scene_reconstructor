import { useState } from 'react'
import { DETAILS } from '../../lib/detail'
import { Detail } from '../../types'
import { Dialog, DockedAction, ErrorNote, OptionList } from '../ui'
import { makeGlb, useModel } from './model'

interface ModelDialogProps {
  jobId: string
  open: boolean
  onClose: () => void
  /** There is a model already. */
  exists: boolean
  /** How many triangles that one has. */
  detail?: Detail | null
}

/** Makes the GLB of a scene, or makes it again with another number of triangles. It goes on when the dialog is closed. */
export default function ModelDialog({ open, ...props }: ModelDialogProps) {
  return open ? <OpenModelDialog {...props} /> : null
}

function OpenModelDialog({ jobId, onClose, exists, detail }: Omit<ModelDialogProps, 'open'>) {
  const last = useModel(jobId)
  const [chosen, setChosen] = useState<Detail>(last.detail ?? detail ?? 'balanced')
  return (
    <Dialog
      open
      onClose={onClose}
      title={exists ? 'Make the GLB again' : 'Make the GLB model'}
      description={
        exists
          ? 'With another number of triangles. The new model replaces the one that is there now, and the splat scene stays as it is.'
          : 'A mesh with a texture, for Three.js, Blender and game engines. It is made from the splat scene, which stays as it is.'
      }
      footer={<p className="text-meta text-ink-2">This takes up to a few minutes.</p>}
      action={
        <DockedAction
          place="dialog"
          onClick={() => {
            void makeGlb(jobId, chosen, exists)
            onClose()
          }}
        >
          {exists ? 'Make it again' : 'Make it'}
        </DockedAction>
      }
    >
      {last.error && (
        <div className="px-pad py-3">
          <ErrorNote>{last.error}</ErrorNote>
        </div>
      )}
      <OptionList
        label="Triangles"
        options={DETAILS.map(({ id, name, description }) => ({ value: id, title: name, description }))}
        value={chosen}
        onChange={setChosen}
      />
    </Dialog>
  )
}
