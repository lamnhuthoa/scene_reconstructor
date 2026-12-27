import { ReactNode, SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

function icon(children: ReactNode) {
  return function Icon({ className = 'h-5 w-5', ...props }: IconProps) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
        {...props}
      >
        {children}
      </svg>
    )
  }
}

/** Three overlapping splats: the shape everything in this app is made of. */
export function Logo({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={`shrink-0 ${className}`}>
      <ellipse cx="16" cy="9.5" rx="10.5" ry="5" fill="#d2517b" />
      <ellipse cx="11" cy="19" rx="9" ry="5" transform="rotate(52 11 19)" fill="#1f6b5e" />
      <ellipse cx="21" cy="19" rx="9" ry="5" transform="rotate(-52 21 19)" fill="#6fae9c" />
    </svg>
  )
}

export const PhotosIcon = icon(
  <>
    <rect x="3" y="7" width="14" height="13" rx="2" />
    <path d="M7 7V5.5A1.5 1.5 0 0 1 8.5 4H19a2 2 0 0 1 2 2v9.5a1.5 1.5 0 0 1-1.5 1.5H17" />
    <path d="m3 17 4-4 3 3 2-2 5 4.5" />
  </>,
)

export const CamerasIcon = icon(
  <>
    <path d="M4.5 8H7l1.6-2.5h6.8L17 8h2.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-8A1.5 1.5 0 0 1 4.5 8z" />
    <circle cx="12" cy="13" r="3.5" />
  </>,
)

export const SplatsIcon = icon(
  <>
    <ellipse cx="12" cy="7" rx="8" ry="3.8" />
    <ellipse cx="8.3" cy="14.5" rx="6.5" ry="3.6" transform="rotate(52 8.3 14.5)" />
    <ellipse cx="15.7" cy="14.5" rx="6.5" ry="3.6" transform="rotate(-52 15.7 14.5)" />
  </>,
)

export const OrbitIcon = icon(
  <>
    <circle cx="12" cy="12" r="2.5" />
    <path d="M20.5 9.5c1.7 2.5-1.3 5.3-5.5 6.4M8 16.2C4 15.3 1.6 13 2.6 10.9c1-2.2 5.1-3.7 9.4-3.7 2 0 3.9.3 5.4.8" />
    <path d="m17.5 14 -2.7 2 1.9 2.7" />
  </>,
)

export const ResetIcon = icon(
  <>
    <path d="M4 9a8.5 8.5 0 1 1-.5 4.5" />
    <path d="M3.5 4v5h5" />
  </>,
)

export const ContrastIcon = icon(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" />
  </>,
)

export const AxisIcon = icon(
  <>
    <path d="M12 13V3.5M12 13l-8 5M12 13l8 5" />
    <path d="m9.5 6 2.5-2.5L14.5 6" />
  </>,
)

export const GuidesIcon = icon(
  <>
    <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z" strokeDasharray="3 2.5" />
    <path d="M12 12v.01" strokeWidth={3} />
  </>,
)

export const ExpandIcon = icon(<path d="M9 3.5H3.5V9M15 3.5h5.5V9M9 20.5H3.5V15M15 20.5h5.5V15" />)

export const DownloadIcon = icon(<path d="M12 3.5v11M7.5 10.5 12 15l4.5-4.5M4 19.5h16" />)

export const FileIcon = icon(
  <path d="M3.5 18V6a1.5 1.5 0 0 1 1.5-1.5h4.5l2 2.5H19A1.5 1.5 0 0 1 20.5 8.5V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z" />,
)

export const TrashIcon = icon(
  <path d="M4 6.5h16M9 6.5V4h6v2.5M6 6.5l1 13.5h10l1-13.5M10 10.5v6M14 10.5v6" />,
)

export const CloseIcon = icon(<path d="m6 6 12 12M18 6 6 18" />)

export const KeyIcon = icon(
  <>
    <circle cx="8" cy="15.5" r="4.5" />
    <path d="m11.3 12.2 8.2-8.2M16 7.5l3 3" />
  </>,
)

export const UnpluggedIcon = icon(
  <path d="M8.5 10.5 6 13a4 4 0 0 0 5.6 5.6l2.5-2.5M15.5 13.5 18 11a4 4 0 0 0-5.6-5.6L9.9 7.9M3.5 20.5l3-3M17.5 6.5l3-3M9.5 14.5l1.5-1.5M12.5 11.5 14 10" />,
)

export const AlertIcon = icon(
  <path d="M12 9v4.5M12 17v.01M10.3 4.2 2.9 17a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" />,
)
