// Push to talk on the PC (pure logic): what holding Ctrl+Win, Wispr Flow's
// keys, means, from looks at which keys are down (pc-dictation.ts takes one
// every 40 ms). Looks rather than a keyboard hook: a hook sits in the way of
// every key typed on the PC, Windows drops it without a word, and games'
// anti-cheats and antivirus programs mind them.
//
// Held: the user speaks, and letting go ends it. Tapped twice: hands-free,
// until the keys are pressed again. Esc drops it, and so does another key
// soon after the two (Ctrl+Win+Left switches desktops).

/** Which keys are down at one look. */
export interface KeysDown {
  /** Ctrl and Win, both. */
  talk: boolean;
  esc: boolean;
  /** Any key but those three (the volume keys don't count). */
  other: boolean;
}

/** What push to talk does. */
export interface TalkActions {
  /** Start recording. */
  start(): void;
  /** Hands-free from here on (said once). */
  handsFree(): void;
  /** The user has finished: write it down. */
  finish(): void;
  /** Never mind. */
  cancel(): void;
}

// Let go sooner than this, it was a tap, not a hold.
const TAP_MS = 300;

// A second tap within this long of the first is hands-free.
const SECOND_TAP_MS = 450;

// Another key within this long of the two makes it some other shortcut.
// Later, it's a slip, or a key the user means.
const OTHER_KEY_MS = 1000;

// Hands-free ends by itself after this long.
const LONGEST_MS = 10 * 60_000;

/**
 * Push to talk. Call `look` with the keys down at each look and the time
 * (ms).
 */
export const createPushToTalk = (actions: TalkActions) => {
  // Where it stands: `idle`; the keys `held`; `tapped` once, perhaps twice;
  // the second tap still down (`arming`) and then `handsFree`; or done, the
  // keys still down (`letGo`). `since`: when that began.
  let at: 'idle' | 'held' | 'tapped' | 'arming' | 'handsFree' | 'letGo' =
    'idle';
  let since = 0;
  let started = 0;
  const go = (to: typeof at, now: number) => {
    at = to;
    since = now;
  };

  return {
    /** Whether it's recording, so the other keys are worth looking at. */
    talking: () => at !== 'idle' && at !== 'letGo',

    look: ({ talk, esc, other }: KeysDown, now: number) => {
      const recording = at !== 'idle' && at !== 'letGo';
      if (
        recording &&
        (esc || (other && at !== 'handsFree' && now - started < OTHER_KEY_MS))
      ) {
        go(talk ? 'letGo' : 'idle', now);
        actions.cancel();
        return;
      }
      switch (at) {
        case 'idle':
          if (talk && !other && !esc) {
            started = now;
            go('held', now);
            actions.start();
          }
          break;
        case 'held':
          if (!talk && now - since < TAP_MS) {
            go('tapped', now);
          } else if (!talk) {
            go('idle', now);
            actions.finish();
          }
          break;
        case 'tapped':
          if (talk) {
            go('arming', now);
            actions.handsFree();
          } else if (now - since > SECOND_TAP_MS) {
            go('idle', now);
            actions.cancel();
          }
          break;
        case 'arming':
          if (!talk) {
            go('handsFree', now);
          }
          break;
        case 'handsFree':
          if (talk || now - since > LONGEST_MS) {
            go(talk ? 'letGo' : 'idle', now);
            actions.finish();
          }
          break;
        case 'letGo':
          if (!talk) {
            go('idle', now);
          }
          break;
      }
    },
  };
};
