import { AgainIcon, CamerasIcon, ClockIcon, ComputerIcon, EnginesIcon, FileIcon, IconType, LightIcon, LogIcon, OverlapIcon, PhotosIcon, WalkIcon } from '../icons'

export interface Tip {
  icon: IconType
  title: string
  text: string
}

export interface Problem {
  /** In the server's words. */
  reason: string
  /** The last lines that a program wrote, which belong to the reason. */
  output: string | null
  /** Where the files of the build are, on the computer that built it. */
  folder: string | null
  tips: Tip[]
  /** Other photos help more than another try with the same ones. */
  photos: boolean
}

const AGAIN: Tip = { icon: AgainIcon, title: 'Build again', text: 'The photos are still there. No upload is needed.' }
const LOG: Tip = { icon: LogIcon, title: 'Read the job log', text: 'Its last lines often name the cause.' }
const OTHER: Tip = { icon: EnginesIcon, title: 'Another engine', text: 'You can choose it when you build again.' }

const LOWER: Tip = { icon: AgainIcon, title: 'A lower quality', text: 'Choose Quick or Standard when you build again.' }

/**
 * What helps, by what the messages of the server have in common. The first match counts. Those with
 * `photos` are not for one photo, and those with `engine` not for an own engine.
 */
const KINDS: { match: RegExp; tips: Tip[]; photos?: boolean; engine?: boolean }[] = [
  {
    match: /restarted before|server was stopped/i,
    tips: [
      AGAIN,
      { icon: ComputerIcon, title: 'Keep it running', text: 'Do not stop the backend or let the computer sleep.' },
      { icon: PhotosIcon, title: 'Your photos are fine', text: 'The reason has nothing to do with them.' },
    ],
  },
  {
    match: /memory/i,
    tips: [
      { icon: ComputerIcon, title: 'Free some memory', text: 'Close games, video and other 3D programs.' },
      LOWER,
      OTHER,
    ],
  },
  {
    match: /no space left|disk (is )?full/i,
    tips: [
      { icon: FileIcon, title: 'Free some space', text: 'A build writes large files on the disk.' },
      { icon: AgainIcon, title: 'Then build again', text: 'The photos are still there.' },
      LOG,
    ],
  },
  {
    match: /overlap|parallax|sparse reconstruction|not place|image pairs/i,
    photos: true,
    tips: [
      { icon: WalkIcon, title: 'Walk around it', text: 'Take 20 to 60 sharp photos. Do not turn on the spot.' },
      { icon: OverlapIcon, title: 'More overlap', text: 'Each photo shares more than half with the last.' },
      { icon: LightIcon, title: 'Same light', text: 'Avoid glass, mirrors, bare walls and things that move.' },
    ],
  },
  {
    match: /not installed|cannot be used|no engine|was not found|no such file/i,
    engine: true,
    tips: [
      { icon: EnginesIcon, title: 'Look at the engines', text: 'The Engines page says what each of them needs.' },
      OTHER,
      LOG,
    ],
  },
]

const OWN: Tip[] = [
  { icon: LogIcon, title: 'Read the job log', text: 'It has everything that your program wrote.' },
  { icon: FileIcon, title: 'Look at the result', text: 'It has to be the file that your engine.toml names.' },
  { icon: EnginesIcon, title: 'Try a built-in engine', text: 'When it works, the photos are fine.' },
]

/** For a build that somebody cancelled. */
export function tipsAfterCancel(onePhoto: boolean): Tip[] {
  return [
    onePhoto
      ? { icon: CamerasIcon, title: 'Another photo', text: 'One object, all of it in the photo, on a plain background.' }
      : { icon: ClockIcon, title: 'Try Quick first', text: 'Few steps show soon whether the photos work.' },
    OTHER,
    onePhoto
      ? { icon: PhotosIcon, title: 'Many photos', text: 'They give a true copy, also of the sides that one photo hides.' }
      : { icon: CamerasIcon, title: 'Cameras are kept', text: 'If they were found already, they are used again.' },
  ]
}

const USUAL: Tip[] = [LOG, OTHER, { icon: CamerasIcon, title: 'Other photos', text: 'Sharp ones, with a lot of overlap.' }]
const USUAL_ONE: Tip[] = [
  LOG,
  OTHER,
  { icon: CamerasIcon, title: 'Another photo', text: 'One object, all of it in the photo, on a plain background.' },
]

/**
 * This one text of the server is set in lines of about 70 letters, which break badly in a narrow
 * panel. Only the breaks inside a sentence go.
 */
const flow = (text: string) => (text.startsWith('COLMAP could not') ? text.replace(/\n(?: {4}|(?=[a-z]))/g, ' ') : text)

/** Takes the message of a failed build apart, and finds what may help. */
export function readProblem(message: string, { onePhoto = false, own = false } = {}): Problem {
  const [text, folder = null] = message.trim().split(/\nFiles so far: /)
  const program = /^(.*failed with exit code -?\d+\.)\n([\s\S]+)$/.exec(text)
  const kind = KINDS.find(({ match, photos, engine }) => match.test(text) && !(photos && onePhoto) && !(engine && own))
  return {
    reason: program ? program[1] : flow(text),
    output: program ? program[2] : null,
    folder,
    // A model from one photo has no quality to choose.
    tips: kind?.tips.map((tip) => (onePhoto && tip === LOWER ? LOG : tip)) ?? (own ? OWN : onePhoto ? USUAL_ONE : USUAL),
    photos: Boolean(kind?.photos),
  }
}

