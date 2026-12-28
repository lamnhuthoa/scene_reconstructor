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
            fill="var(--raise)"
            stroke="var(--tick)"
            strokeWidth="1.6"
            strokeLinejoin="round"
            strokeLinecap="round"
          >
          <g transform="translate(6 34)">
            <path d="M22 0h44v44H34a12 12 0 0 1-12-12z" />
            <path d="M12 9h32a12 12 0 0 1 12 12v32H24a12 12 0 0 1-12-12z" />
            <path d="M0 18h32a12 12 0 0 1 12 12v32H12A12 12 0 0 1 0 50z" />
            <path d="m0 51 12-12 11 11 7-6 14 13" fill="none" />
            <circle cx="30" cy="32" r="3.4" />
          </g>
          <path d="M80 56h20M80 72h20M80 88h20M194 72h22" fill="none" />
          <path d="M103 26h66a22 22 0 0 1 22 22v70h-66a22 22 0 0 1-22-22z" />
          <path d="m131 60 -12 12 12 12M163 60l12 12-12 12M151 54l-8 36" fill="none" strokeWidth="2.4" />
          <g transform="translate(222 34)">
            <path d="m36 4 32 17v36L36 74 4 57V21z" />
            <path d="M4 21l32 17 32-17M36 38v36" fill="none" />
          </g>
        </svg>
        </div>
      </div>
    </div>
  )
}
