import { HomeFrame, intoFrame, outOfFrame, Vec3, View } from '../../lib/framing'

/** What a stage lets others do with its camera. */
export interface CameraController {
  getCamera: () => View
  /** Moves the camera without telling the listeners. */
  applyCamera: (view: View) => void
  /** Reports every move that did not come from `applyCamera`. Returns how to stop. */
  onChange: (listener: (view: View) => void) => () => void
  /** The first view of the scene. */
  getHome: () => HomeFrame
  /** Makes this the front of the scene, where its ring says 0, and goes to its first view. */
  setFront: (front: Vec3) => void
}

/**
 * One camera for several stages: moving one moves the others. It remembers the last view, so a stage
 * that opens later, or takes the place of another one, starts from there.
 */
export class CameraLink {
  private readonly members = new Set<CameraController>()
  private last: View | null = null
  private front: Vec3 | null = null
  private busy = false

  /** Scenes with cameras in common share a coordinate frame and see exactly the same view. Others
   * are framed on their own and share the direction and the relative distance. */
  constructor(readonly sameFrame: boolean) {}

  /** Lets a stage take part. Returns how to leave. */
  join(member: CameraController): () => void {
    if (this.last) {
      // Not every build knows its front, and both rings have to say the same.
      if (this.sameFrame && this.front) member.setFront(this.front)
      member.applyCamera(this.read(member, this.last))
    } else {
      this.last = this.write(member, member.getCamera())
      this.front = member.getHome().axes[2]
    }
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
