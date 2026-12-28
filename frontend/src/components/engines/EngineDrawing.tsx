import Turntable from '../stage/Turntable'

/** Photos go into a program and a solid comes out: what an engine is. It fills the height that is left. */
export default function EngineDrawing() {
  return (
    <div className="engine-drawing min-h-0 flex-1 basis-0 max-lg:hidden">
      <div className="h-full place-items-center bg-floor">
        {/* The ring and what stands on it keep their places in a box with a fixed shape. */}
        <div className="relative aspect-[9/5] w-[min(100cqw,180cqh)]">
          <div className="absolute inset-x-0 bottom-0 top-[42%]">
            <Turntable numbers={false} className="!bg-none" room="0 14% 6%" />
          </div>
          <svg
            viewBox="0 0 300 130"
            aria-hidden="true"
            className="absolute bottom-[31%] left-[14%] w-[72%] overflow-visible"
          >
            {/* Two prints lie behind the first one, each further from the light. */}
            <g transform="translate(0 26)">
              <path d="M24 0h32a14 14 0 0 1 14 14v36H38a14 14 0 0 1-14-14z" fill="var(--rim)" />
              <path d="M12 10h32a14 14 0 0 1 14 14v36H26a14 14 0 0 1-14-14z" fill="var(--tick)" />
              <path d="M0 20h32a14 14 0 0 1 14 14v36H14A14 14 0 0 1 0 56z" fill="var(--ink)" />
              <path d="m4 58 13-13 8 8 5-5 12 12v6H14A10 10 0 0 1 4 58z" fill="var(--raise)" />
            </g>
            <path d="m84 58 14 14-14 14zM202 58l14 14-14 14z" fill="var(--tick)" />
            {/* The program, with the windmill of the engines. */}
            <path d="M106 26h64a22 22 0 0 1 22 22v70h-64a22 22 0 0 1-22-22z" fill="var(--key)" />
            <g transform="translate(149 72) scale(2.7) translate(-12 -12)" fill="var(--on-key)">
              <path d="M12 12V3l4.5 4.5v.75L12.75 12zM12 12h9l-4.5 4.5h-.75L12 12.75zM12 12v9l-4.5-4.5v-.75L11.25 12zM12 12H3l4.5-4.5h.75L12 11.25z" opacity=".6" />
              <path d="M12 12 3 3h9zM12 12l9-9v9zM12 12l9 9h-9zM12 12l-9 9v-9z" />
            </g>
            {/* The solid, folded like the one of the Viewer. */}
            <g transform="translate(230 26)">
              <path d="M0 18 18 0h52L52 18z" fill="var(--tick)" />
              <path d="m52 18 18-18v52L52 70z" fill="var(--rim)" />
              <path d="M0 20h50v50H12A12 12 0 0 1 0 58z" fill="var(--ink)" />
            </g>
          </svg>
        </div>
      </div>
    </div>
  )
}
