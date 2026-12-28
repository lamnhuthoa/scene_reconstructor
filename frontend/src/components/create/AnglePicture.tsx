/** The way of the camera around a cup, and where it stands on it, in degrees above the table. */
const HEIGHT: Record<string, number> = { level: 6, above: 28, high: 58 }
const CUP = { x: 82, y: 66 }
const WAY = 58

const at = (degrees: number, distance = WAY) => {
  const angle = (degrees * Math.PI) / 180
  return [CUP.x - distance * Math.cos(angle), CUP.y - distance * Math.sin(angle)].map((value) => value.toFixed(1))
}

/** Shows how high the camera was, seen from the side. The word under it says the same. */
export default function AnglePicture({ angle, className = '' }: { angle: string; className?: string }) {
  const height = HEIGHT[angle] ?? 0
  const [x, y] = at(height)
  const [nearX, nearY] = at(height, WAY - 14)
  const [farX, farY] = at(height, 20)
  return (
    <svg
      viewBox="0 0 120 92"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M6 80h108" className="opacity-50" />
      <path d={`M${at(0).join(' ')}A${WAY} ${WAY} 0 0 1 ${at(84).join(' ')}`} strokeDasharray="1 5" className="opacity-50" />
      <path d={`M${nearX} ${nearY}L${farX} ${farY}`} strokeDasharray="4 5" className="opacity-70" />
      {/* The cup */}
      <path d="M70 56h24v13a10 10 0 0 1-10 10h-4a10 10 0 0 1-10-10z" fill="currentColor" fillOpacity="0.16" />
      <ellipse cx="82" cy="56" rx="12" ry="3.4" fill="currentColor" fillOpacity="0.3" />
      <path d="M94 60h3.5a5 5 0 0 1 0 10H94" />
      {/* The camera looks at the cup. */}
      <g transform={`translate(${x} ${y}) rotate(${height})`}>
        <rect x="-11" y="-7.5" width="17" height="15" rx="2.5" fill="currentColor" stroke="none" />
        <path d="M6 -4h4.5v8H6z" fill="currentColor" strokeWidth="1.5" />
      </g>
    </svg>
  )
}
