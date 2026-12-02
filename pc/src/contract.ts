// What the PC app sends the phone app: the TypeScript side of the contract.
// The examples in the repo's `contract/` folder show each message; the
// server's tests check its answers against them, and the phone app's tests
// parse the same files.

/** Raise this when an older phone app could no longer understand the PC app. */
export const PROTOCOL_VERSION = 1;

/**
 * Whether a project is running on the PC, however it was started: running
 * or stopped; starting from the start command until it's seen running;
 * failed, when a start didn't work (with the reason); or stopping, from the
 * stop command until it's gone.
 */
export type ProjectState =
  | 'running'
  | 'stopped'
  | 'starting'
  | 'failed'
  | 'stopping';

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

/**
 * What Open Artemis needs, read from the host's config folder: the host's id
 * and its Desktop entry's id, which the `art://launch` link takes; or, when
 * they can't be read, why not, in words for the user. (`|`: one or the
 * other.)
 */
export type ArtemisHandOff =
  | { hostUuid: string; desktopUuid: string }
  | { problem: string };

/** Everything the phone app shows, sent whole on every change. */
export interface FullState {
  type: 'fullState';
  protocolVersion: number;
  projects: ProjectInfo[];
  artemis: ArtemisHandOff;
}

/** Start a project (`POST /commands`). Answered with the new full state. */
export interface StartCommand {
  type: 'start';
  projectId: string;
}

/**
 * Stop a project (`POST /commands`): its windows are asked to close, and
 * whatever's left after a few seconds is ended. Answered with the new full
 * state, the project stopping.
 */
export interface StopCommand {
  type: 'stop';
  projectId: string;
}

/** What the phone app can ask the PC app to do. Later tickets add more. */
export type Command = StartCommand | StopCommand;

/** An error, with a code for the phone app and words for the user. */
export interface ErrorMessage {
  type: 'error';
  code:
    | 'refused'
    | 'notFound'
    | 'badRequest'
    | 'unknownProject'
    | 'alreadyRunning'
    | 'notRunning';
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

export const NOT_RUNNING: ErrorMessage = {
  type: 'error',
  code: 'notRunning',
  message: "That project isn't running, so there's nothing to stop.",
};
