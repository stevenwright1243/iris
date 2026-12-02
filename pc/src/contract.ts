// What the PC app sends the phone app: the TypeScript side of the contract.
// The examples in the repo's `contract/` folder show each message; the
// server's tests check its answers against them, and the phone app's tests
// parse the same files.

/** Raise this when an older phone app could no longer understand the PC app. */
export const PROTOCOL_VERSION = 1;

/**
 * Whether a project is running on the PC, however it was started. Later
 * tickets add starting, stopping and failed.
 */
export type ProjectState = 'running' | 'stopped';

/** A project as the phone app sees it. */
export interface ProjectInfo {
  id: string;
  name: string;
  folder: string;
  command: string;
  order: number;
  state: ProjectState;
}

/** Everything the phone app shows, sent whole on every change. */
export interface FullState {
  type: 'fullState';
  protocolVersion: number;
  projects: ProjectInfo[];
}

/** An error, with a code for the phone app and words for the user. */
export interface ErrorMessage {
  type: 'error';
  code: 'refused' | 'notFound';
  message: string;
}

export const REFUSED: ErrorMessage = {
  type: 'error',
  code: 'refused',
  message:
    "This device isn't allowed to use Iris. Only the phone picked in the PC app's settings is let in.",
};
