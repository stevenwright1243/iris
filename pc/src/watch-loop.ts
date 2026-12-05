// The watch loop (part of Iris core): looks that run only while a phone app
// is connected. It owns the timing, so each watch (the AI stack's, the PC
// status's) only says what a look asks and what to do with what it saw:
//
// - the first `want()` looks at once, then every `lookMs` after each look
//   ends, until every caller has released;
// - there's only ever one look under way;
// - what a look saw is dropped if nobody wants it by the time it ends (the
//   last phone app gone, or the loop closed), rather than kept stale;
// - a look that fails is logged, and the next one still runs.

/** What a watch does at each point of the loop. */
export interface WatchSteps<Seen> {
  /** Asks whatever is watched, and answers with what it saw. */
  look(): Promise<Seen>;
  /** Takes in what a look saw. Not called if nobody wants it by then. */
  keep(seen: Seen): void;
  /** The first phone app has connected, before the first look. */
  started?(): void;
  /** The last phone app has gone: what was kept goes stale from here. */
  stopped?(): void;
}

export interface WatchLoop {
  /**
   * A phone app is connected: looks now, then every `lookMs`, until every
   * caller has called the function it got back.
   */
  want(): () => void;
  close(): void;
}

/**
 * Makes a watch loop. `<Seen>` stands for whatever type a look answers
 * with: `keep` is handed the same type. `what` names the look in the log
 * ("Reading the PC's status").
 */
export const createWatchLoop = <Seen>(
  steps: WatchSteps<Seen>,
  lookMs: number,
  what: string,
): WatchLoop => {
  let wanted = 0;
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  // Whether a look is under way.
  let looking = false;
  // Whether the looks are going (a look under way, or the next one waiting):
  // there's only ever one round of them.
  let going = false;

  const round = async () => {
    going = true;
    looking = true;
    try {
      const seen = await steps.look();
      if (!closed && wanted > 0) {
        steps.keep(seen);
      }
    } catch (error) {
      console.error(`${what} went wrong:`, error);
    } finally {
      // `finally` runs whether the look worked or failed.
      looking = false;
    }
    if (!closed && wanted > 0) {
      timer = setTimeout(() => void round(), lookMs);
    } else {
      going = false;
    }
  };

  return {
    want: () => {
      wanted++;
      if (wanted === 1) {
        // `?.()`: called only if the watch gave this step.
        steps.started?.();
      }
      if (!going && !closed) {
        void round();
      }
      let released = false;
      return () => {
        if (released) {
          return;
        }
        released = true;
        wanted--;
        if (wanted === 0) {
          // The next look, if it's waiting, is called off; one under way
          // ends the round itself.
          if (!looking) {
            clearTimeout(timer);
            going = false;
          }
          steps.stopped?.();
        }
      };
    },
    close: () => {
      closed = true;
      clearTimeout(timer);
    },
  };
};
