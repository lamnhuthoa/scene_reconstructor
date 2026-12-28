import { ReactNode, SVGProps } from 'react'

export type IconProps = SVGProps<SVGSVGElement>
export type IconType = (props: IconProps) => ReactNode

/** The planes of a folded sheet, as outlines on a grid of 24. */
interface Planes {
  /** In the full colour of the text. It carries the meaning alone. */
  lit: string
  /** The side away from the light. */
  shade?: string
  /** The second plane of a place while you are there. */
  key?: string
}

/** One family, cut from paper and folded at 45 degrees like the logo. The rules are in docs/design.md. */
function icon({ lit, shade, key }: Planes) {
  return function Icon({ className = 'h-5 w-5', ...props }: IconProps) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden="true" className={`shrink-0 ${className}`} {...props}>
        {shade && <path d={shade} opacity=".66" />}
        {key && <path d={key} fill="var(--key)" />}
        <path d={lit} />
      </svg>
    )
  }
}

/* Places. The filled ones mark where you are: there the second plane is jade. */

export const HomeIcon = icon({
  lit: 'M12 6L18 12V21H14.25V15H9.75V21H9a3 3 0 0 1 -3 -3V12z',
  shade: 'M12,1.5L22.5,12L18,12L12,6L6,12L1.5,12z',
})

export const HomeFilledIcon = icon({
  lit: 'M12 6L18 12V21H14.25V15H9.75V21H9a3 3 0 0 1 -3 -3V12z',
  key: 'M12,1.5L22.5,12L18,12L12,6L6,12L1.5,12z',
})

export const CreateIcon = icon({
  lit: 'M3 4.5H12V12H19.5V21H7.5a4.5 4.5 0 0 1 -4.5 -4.5zM16.5,1.5L19.5,1.5L19.5,4.5L22.5,4.5L22.5,7.5L19.5,7.5L19.5,10.5L16.5,10.5L16.5,7.5L13.5,7.5L13.5,4.5L16.5,4.5z',
})

export const CreateFilledIcon = icon({
  lit: 'M3 3H16.5a4.5 4.5 0 0 1 4.5 4.5V21H7.5a4.5 4.5 0 0 1 -4.5 -4.5zM10.5,6L13.5,6L13.5,10.5L18,10.5L18,13.5L13.5,13.5L13.5,18L10.5,18L10.5,13.5L6,13.5L6,10.5L10.5,10.5z',
})

export const ScenesIcon = icon({
  lit: 'M3 3H8.25a2.25 2.25 0 0 1 2.25 2.25V10.5H5.25a2.25 2.25 0 0 1 -2.25 -2.25zM3 13.5H8.25a2.25 2.25 0 0 1 2.25 2.25V21H5.25a2.25 2.25 0 0 1 -2.25 -2.25zM13.5 13.5H18.75a2.25 2.25 0 0 1 2.25 2.25V21H15.75a2.25 2.25 0 0 1 -2.25 -2.25z',
  shade: 'M13.5 3H18.75a2.25 2.25 0 0 1 2.25 2.25V10.5H15.75a2.25 2.25 0 0 1 -2.25 -2.25z',
})

export const ScenesFilledIcon = icon({
  lit: 'M3 3H8.25a2.25 2.25 0 0 1 2.25 2.25V10.5H5.25a2.25 2.25 0 0 1 -2.25 -2.25zM3 13.5H8.25a2.25 2.25 0 0 1 2.25 2.25V21H5.25a2.25 2.25 0 0 1 -2.25 -2.25zM13.5 13.5H18.75a2.25 2.25 0 0 1 2.25 2.25V21H15.75a2.25 2.25 0 0 1 -2.25 -2.25z',
  key: 'M12 1.5H19.5a3 3 0 0 1 3 3V12H15a3 3 0 0 1 -3 -3z',
})

/** A paper windmill: fold it yourself, and it does the work. */
export const EnginesIcon = icon({
  lit: 'M12,12L3,3L12,3zM12,12L21,3L21,12zM12,12L21,21L12,21zM12,12L3,21L3,12z',
  shade: 'M12,12L12,3L16.5,7.5L16.5,8.25L12.75,12zM12,12L21,12L16.5,16.5L15.75,16.5L12,12.75zM12,12L12,21L7.5,16.5L7.5,15.75L11.25,12zM12,12L3,12L7.5,7.5L8.25,7.5L12,11.25z',
})

export const EnginesFilledIcon = icon({
  lit: 'M12,12L3,3L12,3zM12,12L21,3L21,12zM12,12L21,21L12,21zM12,12L3,21L3,12z',
  key: 'M12,12L12,3L16.5,7.5L16.5,8.25L12.75,12zM12,12L21,12L16.5,16.5L15.75,16.5L12,12.75zM12,12L12,21L7.5,16.5L7.5,15.75L11.25,12zM12,12L3,12L7.5,7.5L8.25,7.5L12,11.25z',
})

/** A solid over the needle of the turntable. */
export const ViewerIcon = icon({
  lit: 'M3 7.5H15V16.5H6a3 3 0 0 1 -3 -3zM3,6L7.5,1.5L19.5,1.5L15,6zM11.25,18L15.75,22.5L6.75,22.5z',
  shade: 'M15,6L19.5,1.5L19.5,12L15,16.5z',
})

export const ViewerFilledIcon = icon({
  lit: 'M3 7.5H15V16.5H6a3 3 0 0 1 -3 -3zM11.25,18L15.75,22.5L6.75,22.5z',
  key: 'M3,6L7.5,1.5L19.5,1.5L19.5,12L15,16.5L15,6z',
})

export const ComputerIcon = icon({
  lit: 'M3 3H18L6 15a3 3 0 0 1 -3 -3zM9,16.5L15,16.5L18,19.5L18,21L6,21L6,19.5z',
  shade: 'M17.25 3H18a3 3 0 0 1 3 3V15H5.25z',
})

export const ComputerFilledIcon = icon({
  lit: 'M3 3H18a3 3 0 0 1 3 3V15H6a3 3 0 0 1 -3 -3z',
  key: 'M9,16.5L15,16.5L18,19.5L18,21L6,21L6,19.5z',
})

/* Ways to start */

export const PhotosIcon = icon({
  lit: 'M3 7.5H13.5a3 3 0 0 1 3 3V21H6a3 3 0 0 1 -3 -3zM5.25,18L9.75,13.5L14.25,18z',
  shade: 'M7.5 3H18a3 3 0 0 1 3 3V16.5H18V6H7.5z',
})

export const PhotoIcon = icon({
  lit: 'M3 3H16.5a4.5 4.5 0 0 1 4.5 4.5V18L15.75 12.75L13.5 15L9 10.5L3 16.5zM14.25 7.5a1.5 1.5 0 1 1 3 0a1.5 1.5 0 1 1 -3 0z',
  shade: 'M3 16.5L9 10.5L13.5 15L15.75 12.75L21 18V21H7.5a4.5 4.5 0 0 1 -4.5 -4.5z',
})

export const FileIcon = icon({
  lit: 'M3 10.5H21V19.5H6a3 3 0 0 1 -3 -3z',
  shade: 'M3,4.5L9,4.5L12,7.5L21,7.5L21,11.25L3,11.25z',
})

/** A sheet of paper with a small solid on it. */
export const ModelFileIcon = icon({
  lit: 'M4.5 1.5H13.5V7.5H19.5V22.5H7.5a3 3 0 0 1 -3 -3zM7.5,13.5L10.5,10.5L16.5,10.5L16.5,16.5L13.5,19.5L7.5,19.5z',
  shade: 'M13.5,1.5L19.5,7.5L13.5,7.5zM7.5,13.5L10.5,10.5L16.5,10.5L16.5,16.5L13.5,19.5L13.5,13.5z',
})

/* Signs of a state */

export const CheckIcon = icon({
  lit: 'M2.25,10.5L6.75,10.5L9,12.75L16.5,5.25L21,5.25L9,17.25z',
})

export const AlertIcon = icon({
  lit: 'M12,1.5L1.5,12L10.5,21L21,10.5zM10.5 6H13.5V12H10.5zM10.5 13.5H13.5V16.5H10.5z',
  shade: 'M20.25,9.75L22.5,12L12,22.5L9.75,20.25z',
})

/** The build was cancelled. */
export const StopIcon = icon({
  lit: 'M8.25,3L15.75,3L21,8.25L21,15.75L15.75,21L8.25,21L3,15.75L3,8.25zM9,6L15.75,6L6,15.75L6,9zM18,8.25L18,15L15,18L8.25,18z',
})

export const ClockIcon = icon({
  lit: 'M3 12a9 9 0 1 1 18 0a9 9 0 1 1 -18 0zM10.5 6H13.5V10.5H17.25V13.5H10.5z',
})

export const InfoIcon = icon({
  lit: 'M3 3H16.5a4.5 4.5 0 0 1 4.5 4.5V15H15V21H7.5a4.5 4.5 0 0 1 -4.5 -4.5zM9 6H12V9H9zM9 10.5H12V18H9z',
  shade: 'M15,15L21,15L15,21z',
})

export const KeyIcon = icon({
  lit: 'M1.5 6H9a4.5 4.5 0 0 1 4.5 4.5V18H6a4.5 4.5 0 0 1 -4.5 -4.5zM4.5 9H8.25a2.25 2.25 0 0 1 2.25 2.25V15H6.75a2.25 2.25 0 0 1 -2.25 -2.25zM13.5 10.5H22.5V13.5H13.5z',
  shade: 'M19.5 12.75H22.5V18H19.5zM15 12.75H18V16.5H15z',
})

/** A plug: something is not connected. */
export const UnpluggedIcon = icon({
  lit: 'M7.5,1.5L10.5,1.5L10.5,7.5L13.5,7.5L13.5,1.5L16.5,1.5L16.5,7.5L19.5,7.5L19.5,12L15,16.5L9,16.5L4.5,12L4.5,7.5L7.5,7.5z',
  shade: 'M10.5 18H13.5V22.5H10.5z',
})

/* Actions */

export const PlusIcon = icon({
  lit: 'M10.5,4.5L13.5,4.5L13.5,10.5L19.5,10.5L19.5,13.5L13.5,13.5L13.5,19.5L10.5,19.5L10.5,13.5L4.5,13.5L4.5,10.5L10.5,10.5z',
})

export const CloseIcon = icon({
  lit: 'M4.5,4.5L6.75,4.5L12,9.75L17.25,4.5L19.5,4.5L19.5,6.75L14.25,12L19.5,17.25L19.5,19.5L17.25,19.5L12,14.25L6.75,19.5L4.5,19.5L4.5,17.25L9.75,12L4.5,6.75z',
})

export const SearchIcon = icon({
  lit: 'M1.5 1.5H10.5a4.5 4.5 0 0 1 4.5 4.5V15H6a4.5 4.5 0 0 1 -4.5 -4.5zM4.5 4.5H9.75a2.25 2.25 0 0 1 2.25 2.25V12H6.75a2.25 2.25 0 0 1 -2.25 -2.25zM15,12.75L22.5,20.25L22.5,22.5L20.25,22.5L12.75,15L15,15z',
})

export const TrashIcon = icon({
  lit: 'M4.5 9H19.5V21H7.5a3 3 0 0 1 -3 -3zM9 12H10.5V18H9zM13.5 12H15V18H13.5z',
  shade: 'M9,3L15,3L15,4.5L21,4.5L21,7.5L3,7.5L3,4.5L9,4.5z',
})

export const DownloadIcon = icon({
  lit: 'M10.5,1.5L13.5,1.5L13.5,7.5L19.5,7.5L12,15L4.5,7.5L10.5,7.5z',
  shade: 'M3 18H21V21H3z',
})

export const CopyIcon = icon({
  lit: 'M9 9H18a3 3 0 0 1 3 3V21H12a3 3 0 0 1 -3 -3z',
  shade: 'M3 3H12a3 3 0 0 1 3 3V7.5H7.5V15H6a3 3 0 0 1 -3 -3z',
})

export const AgainIcon = icon({
  lit: 'M4.5,9L4.5,7.5L9,3L15,3L19.5,7.5L19.5,9L22.5,9L18,13.5L13.5,9L16.5,9L16.5,8.25L14.25,6L9.75,6L7.5,8.25L7.5,9zM19.5,15L19.5,16.5L15,21L9,21L4.5,16.5L4.5,15L1.5,15L6,10.5L10.5,15L7.5,15L7.5,15.75L9.75,18L14.25,18L16.5,15.75L16.5,15z',
})

export const SwapIcon = icon({
  lit: 'M3,4.5L16.5,4.5L16.5,1.5L21,6L16.5,10.5L16.5,7.5L3,7.5zM21,19.5L7.5,19.5L7.5,22.5L3,18L7.5,13.5L7.5,16.5L21,16.5z',
})

/** Two results next to each other. */
export const CompareIcon = icon({
  lit: 'M10.5 4.5V19.5H6a3 3 0 0 1 -3 -3V4.5z',
  shade: 'M13.5 4.5H18a3 3 0 0 1 3 3V19.5H13.5z',
})

export const BackIcon = icon({
  lit: 'M17.25,4.5L13.5,4.5L6,12L13.5,19.5L17.25,19.5L9.75,12z',
})

export const NextIcon = icon({
  lit: 'M6.75,4.5L10.5,4.5L18,12L10.5,19.5L6.75,19.5L14.25,12z',
})

export const DownIcon = icon({
  lit: 'M4.5,6.75L4.5,10.5L12,18L19.5,10.5L19.5,6.75L12,14.25z',
})

/** Leaves this app. */
export const OutIcon = icon({
  lit: 'M10.5,3L21,3L21,13.5L17.25,9.75L12,15L9,12L14.25,6.75z',
  shade: 'M3 6H9V9H6V18H15V15H18V21H6a3 3 0 0 1 -3 -3z',
})

export const SunIcon = icon({
  lit: 'M7.5 12a4.5 4.5 0 1 1 9 0a4.5 4.5 0 1 1 -9 0zM10.5 1.5H13.5V5.25H10.5zM10.5 18.75H13.5V22.5H10.5zM1.5 10.5H5.25V13.5H1.5zM18.75 10.5H22.5V13.5H18.75z',
  shade: 'M17.25,17.25L19.5,17.25L19.5,19.5L17.25,19.5zM17.25,6.75L19.5,6.75L19.5,4.5L17.25,4.5zM6.75,17.25L4.5,17.25L4.5,19.5L6.75,19.5zM6.75,6.75L4.5,6.75L4.5,4.5L6.75,4.5z',
})

export const MoonIcon = icon({
  lit: 'M9.69 3.3A9 9 0 1 0 20.7 14.31A8 8 0 0 1 9.69 3.3z',
})

export const LogIcon = icon({
  lit: 'M9 4.5H21V7.5H9zM9 10.5H21V13.5H9zM9 16.5H16.5V19.5H9z',
  shade: 'M3 4.5H6V7.5H3zM3 10.5H6V13.5H3zM3 16.5H6V19.5H3z',
})

/* Tools of the viewer */

export const OrbitIcon = icon({
  lit: 'M6 1.5H12a3 3 0 0 1 3 3V10.5H9a3 3 0 0 1 -3 -3zM1.5,9L4.5,9L4.5,12L7.5,15L16.5,15L16.5,10.5L22.5,16.5L16.5,22.5L16.5,18L6,18L1.5,13.5z',
})

export const ResetIcon = icon({
  lit: 'M1.5,7.5L7.5,1.5L7.5,6L16.5,6L21,10.5L21,16.5L16.5,21L6,21L6,18L15,18L18,15L18,12L15,9L7.5,9L7.5,13.5z',
})

export const AxisIcon = icon({
  lit: 'M12,1.5L18,7.5L13.5,7.5L13.5,12L10.5,12L10.5,7.5L6,7.5z',
  shade: 'M7.5,13.5L11.25,13.5L5.25,19.5L1.5,19.5zM16.5,13.5L12.75,13.5L18.75,19.5L22.5,19.5z',
})

export const GuidesIcon = icon({
  lit: 'M7.5 6H18V16.5H7.5zM3 7.5H4.5V15H3zM1.5 6H6V7.5H1.5zM1.5 15H6V16.5H1.5zM9 19.5H16.5V21H9zM7.5 18H9V22.5H7.5zM16.5 18H18V22.5H16.5z',
  shade: 'M7.5,6L12,1.5L22.5,1.5L22.5,12L18,16.5L17.25,16.5L17.25,6.75L7.5,6.75z',
})

export const ContrastIcon = icon({
  lit: 'M12 3a9 9 0 0 1 0 18z',
  shade: 'M12 3a9 9 0 0 0 0 18z',
})

export const TurntableIcon = icon({
  lit: 'M1.5,7.5L4.5,7.5L7.5,10.5L7.5,13.5L6,13.5L1.5,9zM22.5,7.5L19.5,7.5L16.5,10.5L16.5,13.5L18,13.5L22.5,9zM9 10.5H15V13.5H9zM12,15L18,21L6,21z',
  shade: 'M1.5,7.5L1.5,6L6,1.5L18,1.5L22.5,6L22.5,7.5L19.5,7.5L16.5,4.5L7.5,4.5L4.5,7.5z',
})

export const ExpandIcon = icon({
  lit: 'M3 3H10.5V6H6V10.5H3zM21 21H13.5V18H18V13.5H21z',
  shade: 'M13.5 3H18a3 3 0 0 1 3 3V10.5H18V6H13.5zM10.5 21H6a3 3 0 0 1 -3 -3V13.5H6V18H10.5z',
})

/* Advice for photos */

export const WalkIcon = icon({
  lit: 'M3 12a4.5 4.5 0 0 1 4.5 -4.5H10.5V16.5H4.5L3 13.5zM21 6a4.5 4.5 0 0 0 -4.5 -4.5H13.5V10.5H19.5L21 7.5z',
  shade: 'M4.5 18H10.5V19.5a3 3 0 0 1 -6 0zM19.5 12H13.5V13.5a3 3 0 0 0 6 0z',
})

export const OverlapIcon = icon({
  lit: 'M6 6H18V18H6z',
  shade: 'M1.5 3H15a3 3 0 0 1 3 3H6V18a4.5 4.5 0 0 1 -4.5 -4.5zM18 6H19.5a3 3 0 0 1 3 3V21H9a3 3 0 0 1 -3 -3H18z',
})

export const LightIcon = icon({
  lit: 'M10.5,1.5L13.5,1.5L13.5,4.5L15,4.5L21,10.5L21,13.5L3,13.5L3,10.5L9,4.5L10.5,4.5z',
  shade: 'M6,15L9.75,15L4.5,20.25L.75,20.25zM18,15L14.25,15L19.5,20.25L23.25,20.25zM10.5 15H13.5V21H10.5z',
})

export const ShieldIcon = icon({
  lit: 'M12 2.25H3V13.5L12 22.5zM12 8.25L9.75 6L7.5 6L7.5 8.25L9.75 10.5L7.5 12.75L7.5 15L9.75 15L12 12.75z',
  shade: 'M12 2.25H21V13.5L12 22.5zM12 8.25L14.25 6L16.5 6L16.5 8.25L14.25 10.5L16.5 12.75L16.5 15L14.25 15L12 12.75z',
})

export const CamerasIcon = icon({
  lit: 'M3 6H18a3 3 0 0 1 3 3V21H6a3 3 0 0 1 -3 -3zM7.5 13.5a4.5 4.5 0 1 1 9 0a4.5 4.5 0 1 1 -9 0z',
  shade: 'M7.5,6.75L7.5,6L10.5,3L13.5,3L16.5,6L16.5,6.75zM9.75 13.5a2.25 2.25 0 1 1 4.5 0a2.25 2.25 0 1 1 -4.5 0z',
})
