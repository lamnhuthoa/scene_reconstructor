declare module '@mkkellogg/gaussian-splats-3d' {
  export const LogLevel: {
    None: number
    Info: number
    Debug: number
  }

  export const RenderMode: {
    Always: number
    OnChange: number
    Never: number
  }

  export const SceneRevealMode: {
    Default: number
    Gradual: number
    Instant: number
  }

  export const SceneFormat: {
    Ply: number
    Splat: number
    KSplat: number
  }

  export interface SplatMesh {
    getSplatCount(): number
    getSplatCenter(index: number, out: import('three').Vector3): void
  }

  /** Only looks like a promise: `then` ignores a second function, so `await` never sees an error. */
  export interface AbortablePromise {
    then(onResolve: () => void): AbortablePromise
    catch(onFail: (error: unknown) => void): AbortablePromise
  }

  export class Viewer {
    constructor(options?: Record<string, unknown>)
    addSplatScene(url: string, options?: Record<string, unknown>): AbortablePromise
    update(): void
    render(): void
    dispose(): Promise<void>
    getSplatMesh(): SplatMesh
    /** Orders the splats for the present camera in a worker. `force` does so even after a small move. */
    runSplatSort(force?: boolean, forceSortAll?: boolean): Promise<boolean>
    sortRunning: boolean
    /** Resolves when the running sort is done. */
    sortPromise: Promise<void> | null
    /** Whether the camera moved or a new order arrived since the last call. */
    shouldRender(): boolean
    renderNextFrame: boolean
  }
}
