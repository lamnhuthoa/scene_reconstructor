import { useMemo } from 'react'
import { HomeFrame, intoFrame, outOfFrame, View } from '../../lib/framing'

/** What a stage lets others do with its camera. */
export interface CameraController {
  getCamera: () => View
  /** Moves the camera without telling the listeners. */
  applyCamera: (view: View) => void
  /** Reports every move that did not come from `applyCamera`. Returns how to stop. */
  onChange: (listener: (view: View) => void) => () => void
  /** The first view of the scene. */
  getHome: () => HomeFrame
}

/**
 * One camera for several stages: moving one moves the others. It remembers the last view, so a stage
 * that opens later, or takes the place of another one, starts from there.
 */
export class CameraLink {
  private readonly members = new Set<CameraController>()
  private last: View | null = null
  private busy = false

  /** Scenes with cameras in common share a coordinate frame and see exactly the same view. Others
   * are framed on their own and share the direction and the relative distance. */
  constructor(readonly sameFrame: boolean) {}

  /** Lets a stage take part. Returns how to leave. */
  join(member: CameraController): () => void {
    if (this.last) member.applyCamera(this.read(member, this.last))
    else this.last = this.write(member, member.getCamera())
    this.members.add(member)
    const stop = member.onChange((view) => this.follow(member, view))
    return () => {
      stop()
      this.members.delete(member)
    }
  }

  private follow(leader: CameraController, view: View) {
    if (this.busy) return
    this.busy = true
    try {
      this.last = this.write(leader, view)
      for (const member of this.members) {
        if (member !== leader) member.applyCamera(this.read(member, this.last))
      }
    } finally {
      this.busy = false
    }
  }

  private write(member: CameraController, view: View): View {
    return this.sameFrame ? view : intoFrame(member.getHome(), view)
  }

  private read(member: CameraController, view: View): View {
    return this.sameFrame ? view : outOfFrame(member.getHome(), view)
  }
}

/** A shared camera for the stages of one page. */
export function useCameraLink(sameFrame: boolean): CameraLink {
  return useMemo(() => new CameraLink(sameFrame), [sameFrame])
}
