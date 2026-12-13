// What every app menu is: the menu Hermit Purple's app button opens for the
// app in focus (GLOSSARY.md's "App menu"), on the PC's side. Each app's
// menu reads its own messages from the phone and acts on them; app-menus.ts
// lists them all, so a message's type is written once, beside its reader.

import type { PictureAppControl, PictureFromPc, Quadrant } from '../contract';
import type { PictureInputs } from '../picture-input';
import type { QuadrantApp } from '../settings';
import type { WindowMove, WindowsPort } from '../windows-port';

/** The longest web address, name or link a message may carry. */
export const MAX_TEXT = 2000;

export const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One message's reader: the message, from the fields the phone sent, or
 * undefined when they don't fit it. Only the message's own fields are kept.
 * Hand-written checks, as ADR 0003 has it.
 */
export type MessageReader<M> = (
  fields: Record<string, unknown>,
) => M | undefined;

/**
 * A reader for each message type in `M`, keyed by the type. TypeScript makes
 * sure each reader builds its own message.
 */
export type Readers<M extends { type: string }> = {
  [T in M['type']]: MessageReader<Extract<M, { type: T }>>;
};

/** What bringing an app forward into a quadrant came to (quadrant-apps.ts). */
export type Brought =
  | { outcome: 'noApp' | 'alreadyStarting' }
  | {
      outcome:
        | WindowMove
        | 'keptFullScreen'
        | 'notStarted'
        | 'didntOpen'
        | 'failed';
      name: string;
    };

/** What the app menus share, given to each as it's made. */
export interface AppMenuContext {
  windows: WindowsPort;
  /** Runs a move in its turn among the viewer's clicks and keys. */
  inTurn: PictureInputs['inTurn'];
  /** Sends the viewer a message. */
  toViewer: (message: PictureFromPc) => void;
  /** Tells the viewer something, as a notice. */
  notify: (message: string) => void;
  /** Runs an action nothing waits on, logging what went wrong rather than losing it. */
  run: (what: string, action: () => Promise<void>) => void;
  /** Brings an app forward into a quadrant, starting it first if it has no window. */
  bringApp: (
    app: QuadrantApp,
    quadrant: Quadrant,
    keepFullScreen: boolean,
  ) => Promise<Brought>;
}

/** An app menu: what it does with each of its own messages. */
export interface AppMenu<M extends PictureAppControl> {
  take(message: M): void;
}
