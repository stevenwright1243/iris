// The speech engine: turns recorded speech into text on this PC, on the
// processor alone (the graphics card is left to games and the AI stack).
// The model runs in a child process of its own (speech-child.ts), so a
// crash there, or its 1.6 GB, isn't the PC app's: started when the user
// begins to speak (it's ready in under half a second), ended once nothing
// has been dictated for a while. No Electron in here, so it can be tested;
// main.ts gives it the child.
import {
  tidyDictation,
  wordsWith,
  type Dictated,
  type HowToWrite,
} from './dictation-text';

/** Speech as the halves send it: 16-bit numbers, one channel, this many a second. */
export const SAMPLE_RATE = 16_000;

/** Turns speech into text. */
export interface SpeechEngine {
  /** The user has begun to speak: be ready. */
  warm(): void;
  /**
   * The text of `pcm` (speech at `SAMPLE_RATE`), with `words` listened for.
   * Rejects with an error in words for the user.
   */
  hear(pcm: Uint8Array, words: readonly string[]): Promise<string>;
  close(): void;
}

/** The main process to the child: some speech to turn into text. */
export interface ToSpeechChild {
  id: number;
  pcm: Uint8Array;
  words: readonly string[];
}

/** The child's answer: the text, or what went wrong. */
export type FromSpeechChild =
  | { id: number; text: string }
  | { id: number; problem: string };

/** The child process, as the engine uses it. */
export interface SpeechChild {
  send(message: ToSpeechChild): void;
  onMessage(listener: (message: FromSpeechChild) => void): void;
  onExit(listener: () => void): void;
  kill(): void;
}

// The child is ended after this long with nothing dictated.
const IDLE_MS = 10 * 60_000;

// The longest one dictation may take: five minutes of speech takes about 16 s.
const LIMIT_MS = 60_000;

export interface SpeechEngineOptions {
  /** Starts the child; throws, in words for the user, if it can't. */
  startChild: () => SpeechChild;
  idleMs?: number;
  limitMs?: number;
}

/** The speech engine, on children `startChild` starts. */
export const createSpeechEngine = ({
  startChild,
  idleMs = IDLE_MS,
  limitMs = LIMIT_MS,
}: SpeechEngineOptions): SpeechEngine => {
  interface Waiting {
    resolve(text: string): void;
    reject(error: Error): void;
  }
  let child: SpeechChild | undefined;
  // The dictations it hasn't answered yet, by id.
  const waiting = new Map<number, Waiting>();
  let nextId = 1;
  let idle: ReturnType<typeof setTimeout> | undefined;

  const failAll = (problem: string) => {
    for (const each of waiting.values()) {
      each.reject(new Error(problem));
    }
    waiting.clear();
  };

  const stop = () => {
    clearTimeout(idle);
    const ending = child;
    child = undefined;
    ending?.kill();
  };

  // Counts the idle time afresh. (`unref`: this timer alone doesn't keep
  // the app from quitting.)
  const restIdle = () => {
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (waiting.size === 0) {
        stop();
      }
    }, idleMs);
    idle.unref();
  };

  // The child, started if it isn't running.
  const running = (): SpeechChild => {
    restIdle();
    if (child) {
      return child;
    }
    const started = startChild();
    child = started;
    started.onMessage((message) => {
      const asked = waiting.get(message.id);
      waiting.delete(message.id);
      if ('text' in message) {
        asked?.resolve(message.text);
      } else {
        asked?.reject(new Error(message.problem));
      }
    });
    started.onExit(() => {
      if (child === started) {
        child = undefined;
        failAll('The speech engine stopped. Try again.');
      }
    });
    return started;
  };

  return {
    warm: () => {
      try {
        running();
      } catch {
        // Why it can't start is said when there's speech to hear.
      }
    },
    hear: (pcm, words) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        const late = setTimeout(() => {
          // Stuck: the next dictation gets a new child.
          stop();
          failAll('The speech engine took too long. Try again.');
        }, limitMs);
        // `done` wraps an outcome so the limit's timer goes with it.
        const done =
          <T>(outcome: (value: T) => void) =>
          (value: T) => {
            clearTimeout(late);
            restIdle();
            outcome(value);
          };
        const asked = { resolve: done(resolve), reject: done(reject) };
        try {
          waiting.set(id, asked);
          running().send({ id, pcm, words });
        } catch (error) {
          waiting.delete(id);
          asked.reject(
            error instanceof Error ? error : new Error(String(error)),
          );
        }
      }),
    close: () => {
      stop();
      failAll('Iris is closing.');
    },
  };
};

/**
 * One dictation: what `speech` hears in `pcm`, tidied and written as `how`
 * says. Rejects as `hear` does.
 */
export const dictate = async (
  speech: SpeechEngine,
  pcm: Uint8Array,
  how: HowToWrite,
): Promise<Dictated> =>
  tidyDictation(
    // The engine is given each word as it's written, not what's heard for it.
    await speech.hear(
      pcm,
      wordsWith(how.words).map((word) => word.write),
    ),
    how,
  );
