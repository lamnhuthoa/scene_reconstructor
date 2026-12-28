import { BackendState } from '../../hooks/useBackend'

/**
 * The state of the computer in words, the same everywhere. `short` is for the narrow rail, and
 * `said` is a whole sentence for people who do not see the sign beside it.
 */
export const COMPUTER_WORDS: Record<BackendState, { long: string; short: string; said: string }> = {
  checking: { long: 'Checking', short: 'Checking', said: 'Looking for your computer' },
  offline: { long: 'Not connected', short: 'Offline', said: 'Your computer is not connected' },
  starting: { long: 'Starting', short: 'Starting', said: 'Your computer is starting' },
  locked: { long: 'Locked', short: 'Locked', said: 'Your computer is locked' },
  local_only: { long: 'Locked', short: 'Locked', said: 'Your computer is locked' },
  cannot_train: { long: 'Cannot build', short: 'Problem', said: 'Your computer cannot build now' },
  ready: { long: 'Computer ready', short: 'Ready', said: 'Your computer is ready' },
}
