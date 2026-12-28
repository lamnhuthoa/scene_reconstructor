import { Mode } from './draft'
import left from './prints/1.webp'
import front from './prints/2.webp'
import right from './prints/3.webp'

const PRINT = 'corner-lg block w-full border-[6px] border-white bg-white max-sm:border-4 [box-shadow:0_2px_6px_rgb(0_0_0/0.22)]'

/**
 * What to add, shown instead of explained: the demo pagoda from three sides, each photo with a
 * part of the last. Or from one side only.
 */
export default function Prints({ mode, className = '' }: { mode: Mode; className?: string }) {
  if (mode === 'one') {
    return (
      <span aria-hidden="true" className={`block w-48 -rotate-2 sm:w-64 short:w-48 wide:w-80 ${className}`}>
        <img src={front} alt="" width={400} height={300} className={PRINT} />
      </span>
    )
  }
  return (
    <span aria-hidden="true" className={`flex w-full max-w-[540px] items-center short:max-w-[420px] wide:max-w-[700px] ${className}`}>
      {[left, front, right].map((src, index) => (
        <span
          key={src}
          className={`block min-w-0 flex-1 ${['translate-y-[6%] -rotate-6', 'relative z-10 -mx-[5%] scale-[1.12]', 'translate-y-[6%] rotate-6'][index]}`}
        >
          <img src={src} alt="" width={400} height={300} className={PRINT} />
        </span>
      ))}
    </span>
  )
}
