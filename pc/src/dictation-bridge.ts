// What the dictation bar's page (dictation-page.ts) and the main process
// (pc-dictation.ts) say to each other, over the bridge dictation-preload.ts
// makes.

/** The IPC channels, one each way. */
export const DICTATION_CHANNELS = {
  toPage: 'dictation:toPage',
  fromPage: 'dictation:fromPage',
} as const;

/** What the bar shows: nothing, its work, or words. */
export type BarLook =
  | { look: 'none' }
  /** Listening, or (until the mic is open) about to; hands-free says how to stop. */
  | { look: 'listening'; handsFree: boolean }
  | { look: 'working' }
  | { look: 'says'; text: string };

/**
 * Main to the page: open the mic for dictation `id`; close it, sending
 * what's left of it first (`stop`) or not (`drop`); or show something.
 */
export type ToDictationPage =
  | { type: 'start'; id: number }
  | { type: 'stop'; id: number }
  | { type: 'drop'; id: number }
  | ({ type: 'show' } & BarLook);

/**
 * The page to main: some speech of dictation `id` (16-bit numbers); its end,
 * once stopped; or why the mic wouldn't open.
 */
export type FromDictationPage =
  | { type: 'speech'; id: number; pcm: Uint8Array }
  | { type: 'ended'; id: number }
  | { type: 'noMic'; id: number; reason: string };

/** The page's `window.dictation`. */
export interface DictationBridge {
  send(message: FromDictationPage): void;
  onMessage(listener: (message: ToDictationPage) => void): void;
}
