import { ReactNode, SVGProps } from 'react'

export type IconProps = SVGProps<SVGSVGElement>
export type IconType = (props: IconProps) => ReactNode

/** One family: a grid of 24, a line of 1.6 and round ends. */
function icon(children: ReactNode) {
  return function Icon({ className = 'h-5 w-5', ...props }: IconProps) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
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

/* Places. The filled ones mark where you are: the same outlines, with what is inside them cut out. */

/** The colour of the tile behind a filled icon. */
const HOLE = 'var(--panel)'

export const HomeIcon = icon(
  <path d="M4 11.2 12 4.5l8 6.7M6.2 9.6v9.9h11.6V9.6M10 19.5v-5h4v5" />,
)

export const HomeFilledIcon = icon(
  <>
    <path d="M4 11.2 12 4.5l8 6.7" />
    <path d="M6.2 9.6 12 4.8l5.8 4.8v9.9H6.2z" fill="currentColor" />
    <path d="M10.6 20.3v-5.2h2.8v5.2z" fill={HOLE} stroke="none" />
  </>,
)

export const CreateIcon = icon(
  <>
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="M12 8.2v7.6M8.2 12h7.6" />
  </>,
)

export const CreateFilledIcon = icon(
  <>
    <rect x="4" y="4" width="16" height="16" rx="3" fill="currentColor" />
    <path d="M12 8.2v7.6M8.2 12h7.6" stroke={HOLE} strokeWidth="2" />
  </>,
)

export const ScenesIcon = icon(
  <>
    <rect x="4" y="4" width="7" height="7" rx="1.6" />
    <rect x="13" y="4" width="7" height="7" rx="1.6" />
    <rect x="4" y="13" width="7" height="7" rx="1.6" />
    <rect x="13" y="13" width="7" height="7" rx="1.6" />
  </>,
)

export const ScenesFilledIcon = icon(
  <g fill="currentColor">
    <rect x="4" y="4" width="7" height="7" rx="1.6" />
    <rect x="13" y="4" width="7" height="7" rx="1.6" />
    <rect x="4" y="13" width="7" height="7" rx="1.6" />
    <rect x="13" y="13" width="7" height="7" rx="1.6" />
  </g>,
)

/** A block with photos going in and one result coming out. */
export const EnginesIcon = icon(
  <>
    <rect x="8" y="5" width="8.5" height="14" rx="2" />
    <path d="M3.5 8.5H8M3.5 12H8M3.5 15.5H8M16.5 12h4" />
    <path d="M12.25 9.8v4.4" />
  </>,
)

export const EnginesFilledIcon = icon(
  <>
    <rect x="8" y="5" width="8.5" height="14" rx="2" fill="currentColor" />
    <path d="M3.5 8.5H8M3.5 12H8M3.5 15.5H8M16.5 12h4" />
    <path d="M12.25 9.8v4.4" stroke={HOLE} strokeWidth="2" />
  </>,
)

export const ViewerIcon = icon(
  <>
    <path d="m12 3.5 5.6 3.1v6.5L12 16.2l-5.6-3.1V6.6z" />
    <path d="m6.4 6.6 5.6 3.1 5.6-3.1M12 9.7v6.5" />
    <path d="M3.5 15.2c.5 3 4 5.3 8.5 5.3s8-2.3 8.5-5.3" />
  </>,
)

export const ViewerFilledIcon = icon(
  <>
    <path d="m12 3.5 5.6 3.1v6.5L12 16.2l-5.6-3.1V6.6z" fill="currentColor" />
    <path d="m7.4 7.2 4.6 2.5 4.6-2.5M12 9.7v5.4" stroke={HOLE} />
    <path d="M3.5 15.2c.5 3 4 5.3 8.5 5.3s8-2.3 8.5-5.3" />
  </>,
)

export const ComputerIcon = icon(
  <>
    <rect x="3.5" y="4.5" width="17" height="11.5" rx="2" />
    <path d="M12 16v3.5M8.5 19.5h7" />
  </>,
)

export const ComputerFilledIcon = icon(
  <>
    <rect x="3.5" y="4.5" width="17" height="11.5" rx="2" fill="currentColor" />
    <path d="M12 16v3.5M8.5 19.5h7" />
  </>,
)

/* Ways to start */

export const PhotosIcon = icon(
  <>
    <rect x="3.5" y="8" width="13.5" height="12" rx="2" />
    <path d="M7.5 8V6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H17" />
    <path d="m3.5 17.2 3.6-3.6 3 3 2-2 4.9 4.4" />
  </>,
)

export const PhotoIcon = icon(
  <>
    <rect x="4" y="4.5" width="16" height="15" rx="2" />
    <path d="m4 16 4.4-4.4 4 4 2.2-2.2 5.4 4.8" />
    <circle cx="15" cy="9" r="1.5" />
  </>,
)

export const FileIcon = icon(
  <path d="M3.5 17.5V6.2a1.7 1.7 0 0 1 1.7-1.7h4.2l2.2 2.6h7.2a1.7 1.7 0 0 1 1.7 1.7v8.7a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z" />,
)

/** A sheet of paper with a small solid on it. */
export const ModelFileIcon = icon(
  <>
    <path d="M6 5.2A1.7 1.7 0 0 1 7.7 3.5h6.1L18.5 8v10.8a1.7 1.7 0 0 1-1.7 1.7H7.7A1.7 1.7 0 0 1 6 18.8z" />
    <path d="M13.5 3.7v4.6h4.8" />
    <path d="m12.25 11 3 1.65v3.2l-3 1.65-3-1.65v-3.2zM9.3 12.7l2.95 1.6 2.95-1.6M12.25 14.3v3" />
  </>,
)

export const DemoIcon = icon(
  <>
    <path d="M3.5 10.6c3.4-.3 6.4-2.4 8.5-6.1 2.1 3.7 5.1 5.8 8.5 6.1z" />
    <path d="M7.5 10.6v4M16.5 10.6v4" />
    <ellipse cx="12" cy="17" rx="8.5" ry="2.8" />
  </>,
)

/* Signs of a state */

export const CheckIcon = icon(<path d="m5.5 12.5 4.3 4.3 8.7-9.3" />)

export const AlertIcon = icon(
  <path d="M12 9.2v4.3M12 16.6v.01M10.4 4.7 3.2 17.1a1.8 1.8 0 0 0 1.6 2.7h14.4a1.8 1.8 0 0 0 1.6-2.7L13.6 4.7a1.85 1.85 0 0 0-3.2 0z" />,
)

export const StopIcon = icon(
  <>
    <circle cx="12" cy="12" r="8" />
    <path d="m6.5 17.5 11-11" />
  </>,
)

export const ClockIcon = icon(
  <>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 7.5V12l3 2" />
  </>,
)

export const InfoIcon = icon(
  <>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 11.5V16M12 8.2v.01" />
  </>,
)

export const KeyIcon = icon(
  <>
    <circle cx="8" cy="15.5" r="4" />
    <path d="m10.9 12.6 8.1-8.1M15.7 7.8l2.8 2.8" />
  </>,
)

/** A plug: something is not connected. */
export const UnpluggedIcon = icon(
  <path d="M9 4v4M15 4v4M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v3.5" />,
)

/* Actions */

export const PlusIcon = icon(<path d="M12 5.5v13M5.5 12h13" />)

export const MinusIcon = icon(<path d="M5.5 12h13" />)

export const CloseIcon = icon(<path d="m7 7 10 10M17 7 7 17" />)

export const SearchIcon = icon(
  <>
    <circle cx="10.8" cy="10.8" r="6.3" />
    <path d="m15.5 15.5 4.5 4.5" />
  </>,
)

export const TrashIcon = icon(
  <path d="M4.5 6.8h15M9.2 6.8V4.5h5.6v2.3M6.3 6.8l.9 12.7h9.6l.9-12.7M10.2 10.5v5.5M13.8 10.5v5.5" />,
)

export const DownloadIcon = icon(<path d="M12 4v10.5M7.8 10.5 12 14.7l4.2-4.2M4.5 19.5h15" />)

export const CopyIcon = icon(
  <>
    <rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2" />
    <path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" />
  </>,
)

export const AgainIcon = icon(
  <>
    <path d="M19.4 8.8a8.2 8.2 0 1 0 .6 4.7" />
    <path d="M19.7 4.3v4.6h-4.6" />
  </>,
)

export const SwapIcon = icon(<path d="M4.5 8.5h14M15 5l3.5 3.5L15 12M19.5 15.5h-14M9 12l-3.5 3.5L9 19" />)

/** Two results next to each other. */
export const CompareIcon = icon(
  <>
    <rect x="3.5" y="5" width="7" height="14" rx="1.6" />
    <rect x="13.5" y="5" width="7" height="14" rx="1.6" />
  </>,
)

export const BackIcon = icon(<path d="M14.5 5.5 8 12l6.5 6.5" />)

export const NextIcon = icon(<path d="M9.5 5.5 16 12l-6.5 6.5" />)

export const DownIcon = icon(<path d="m6 9.5 6 6 6-6" />)

/** Leaves this app. */
export const OutIcon = icon(<path d="M10 5.5H6.2a1.7 1.7 0 0 0-1.7 1.7v10.6a1.7 1.7 0 0 0 1.7 1.7h10.6a1.7 1.7 0 0 0 1.7-1.7V14M13.5 4.5h6v6M19 5l-8 8" />)

export const SunIcon = icon(
  <>
    <circle cx="12" cy="12" r="3.8" />
    <path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M18 6l-1.4 1.4M7.4 16.6 6 18" />
  </>,
)

export const MoonIcon = icon(<path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z" />)

export const GuideIcon = icon(
  <path d="M12 6.8C10 5.3 7.4 4.8 4 5v13c3.4-.2 6 .3 8 1.8 2-1.5 4.6-2 8-1.8V5c-3.4-.2-6 .3-8 1.8zM12 6.8v13" />,
)

export const LogIcon = icon(<path d="M5 7h3M11 7h8M5 12h3M11 12h8M5 17h3M11 17h5" />)

/* Tools of the viewer */

export const OrbitIcon = icon(
  <>
    <circle cx="12" cy="10.5" r="3" />
    <path d="M17.8 8.6c1.7.9 2.7 2.1 2.7 3.4 0 2.9-3.8 5.2-8.5 5.2S3.5 14.9 3.5 12c0-1.3 1-2.5 2.7-3.4" />
    <path d="m9.7 14.9 2.5 2.3-2.5 2.3" />
  </>,
)

export const ResetIcon = icon(
  <>
    <path d="M4.6 8.8a8.2 8.2 0 1 1-.6 4.7" />
    <path d="M4.3 4.3v4.6h4.6" />
  </>,
)

export const AxisIcon = icon(<path d="M12 13V4M8.8 7 12 3.8 15.2 7M12 13l-7.5 4.8M12 13l7.5 4.8" />)

export const GuidesIcon = icon(
  <>
    <path d="m12 3.5 7.5 4.2v8.6L12 20.5l-7.5-4.2V7.7z" strokeDasharray="2.6 2.7" />
    <path d="M12 12v4.5M12 12l3.8-2.2M12 12 8.2 9.8" />
  </>,
)

export const ContrastIcon = icon(
  <>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
  </>,
)

export const TurntableIcon = icon(
  <>
    <ellipse cx="12" cy="11" rx="8.5" ry="4.5" />
    <path d="M12 8.3v.01M12 15.5v4M5.8 14.2l-1.6 3M18.2 14.2l1.6 3" />
  </>,
)

export const ExpandIcon = icon(<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />)

/* Advice for photos */

export const WalkIcon = icon(
  <>
    <ellipse cx="12" cy="15.5" rx="8.5" ry="4" />
    <path d="M12 15.5v-10M9 8.2l3-2.7 3 2.7" />
  </>,
)

export const OverlapIcon = icon(
  <>
    <rect x="3.5" y="6" width="11" height="8.5" rx="1.6" />
    <rect x="9.5" y="9.5" width="11" height="8.5" rx="1.6" />
  </>,
)

export const LightIcon = icon(
  <path d="M9.5 18.5h5M10.2 21h3.6M8.6 15.2a6 6 0 1 1 6.8 0v.8H8.6z" />,
)

export const ShieldIcon = icon(
  <>
    <path d="M12 3.8 5 6.3v5.2c0 4.1 2.8 7 7 8.7 4.2-1.7 7-4.6 7-8.7V6.3z" />
    <path d="m9 9 6 6M15 9l-6 6" />
  </>,
)

/* Names that pages from before the redesign use */

export const CamerasIcon = icon(
  <>
    <path d="M4.5 8H7l1.6-2.5h6.8L17 8h2.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-8A1.5 1.5 0 0 1 4.5 8z" />
    <circle cx="12" cy="13" r="3.5" />
  </>,
)
export const SplatsIcon = ViewerIcon
