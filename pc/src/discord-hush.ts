// Discord hushed while the user dictates (the user's ask, 2026-12-10), so the
// people in their voice call don't hear it: muted as a dictation begins, if
// they're in a call and not muted already, and unmuted once it's over. One
// they muted themselves stays muted.
import type { WindowsPort } from './windows-port';

// The user is heard in Discord a moment after they speak (the phone's mic
// comes over the network), so the last word would slip out if it unmuted
// at once.
const LINGER_MS = 400;

/** Hushes Discord while the user dictates. */
export interface DiscordHush {
  /** A dictation begins; call what it answers once it's over (again does nothing). */
  begin(): () => void;
  /** Iris is closing: unmutes Discord if it muted it. */
  close(): void;
}

/** Makes it; `lingerMs` is how long after a dictation it unmutes. */
export const createDiscordHush = (
  windows: Pick<WindowsPort, 'hushDiscord' | 'unhushDiscord'>,
  lingerMs = LINGER_MS,
): DiscordHush => {
  // The dictations under way (the phone's and the PC's can overlap).
  const under = new Set<object>();
  // Whether Discord is muted because of them.
  let muted = false;
  // One thing is asked of Discord at a time, in order, so a short
  // dictation's unmute can't come before its mute.
  let last: Promise<void> = Promise.resolve();
  const settle = () => {
    last = last.then(async () => {
      try {
        if (under.size > 0 && !muted) {
          muted = await windows.hushDiscord();
          if (muted) {
            console.log('Discord: muted while the user dictates');
          }
        } else if (under.size === 0 && muted) {
          muted = false;
          await windows.unhushDiscord();
          console.log('Discord: unmuted, the dictation over');
        }
      } catch (error) {
        console.error("Discord couldn't be hushed for dictation:", error);
      }
    });
  };
  return {
    begin: () => {
      const dictation = {};
      under.add(dictation);
      settle();
      return () => {
        if (under.delete(dictation)) {
          setTimeout(settle, lingerMs);
        }
      };
    },
    close: () => {
      under.clear();
      settle();
    },
  };
};
