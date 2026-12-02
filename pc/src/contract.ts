// What the PC app sends the phone app: the TypeScript side of the contract.
// The examples in the repo's `contract/` folder show each message; the
// server's tests check its answers against them, and the phone app's tests
// parse the same files.

/** Raise this when an older phone app could no longer understand the PC app. */
export const PROTOCOL_VERSION = 1;

/**
 * Whether a project is running on the PC, however it was started: running
 * or stopped; starting from the start command until it's seen running; or
 * failed, when a start didn't work (with the reason). Ticket 07 adds
 * stopping.
 */
export type ProjectState = 'running' | 'stopped' | 'starting' | 'failed';

/** A project as the phone app sees it. */
export interface ProjectInfo {
  id: string;
  name: string;
  folder: string;
  command: string;
  order: number;
  state: ProjectState;
  /** Why the last start didn't work, in words for the user; only when failed. */
  failure?: string;
}

/** Everything the phone app shows, sent whole on every change. */
export interface FullState {
  type: 'fullState';
  protocolVersion: number;
  projects: ProjectInfo[];
}

/** Start a project (`POST /commands`). Answered with the new full state. */
export interface StartCommand {
  type: 'start';
  projectId: string;
}

/** What the phone app can ask the PC app to do. Later tickets add more. */
export type Command = StartCommand;

/** An error, with a code for the phone app and words for the user. */
export interface ErrorMessage {
  type: 'error';
  code:
    | 'refused'
    | 'notFound'
    | 'badRequest'
    | 'unknownProject'
    | 'alreadyRunning';
  message: string;
}

export const REFUSED: ErrorMessage = {
  type: 'error',
  code: 'refused',
  message:
    "This device isn't allowed to use Iris. Only the phone picked in the PC app's settings is let in.",
};

export const BAD_REQUEST: ErrorMessage = {
  type: 'error',
  code: 'badRequest',
  message: "The PC app couldn't read that command.",
};

export const UNKNOWN_PROJECT: ErrorMessage = {
  type: 'error',
  code: 'unknownProject',
  message: "The PC app doesn't have that project any more.",
};

export const ALREADY_RUNNING: ErrorMessage = {
  type: 'error',
  code: 'alreadyRunning',
  message: 'That project is already running or starting.',
};
