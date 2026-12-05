// The AI stack's engines at work (part of Iris core): every few seconds,
// while a phone app is connected (`want`), each running engine is asked
// whether it's working (its stack file `busy` address), so Stop AI can ask
// first before stopping a render or an answer (the user's ask, 2026-12-05).
import { isWorking, type StackEngine } from './ai-stack';

/** What the watch needs from the rest of Iris core. */
export interface AiWatchHelpers {
  /** The stack file's engines, as last read. */
  engines(): readonly StackEngine[];
  /** Whether an engine's processes are running, by the latest process list. */
  isRunning(engine: StackEngine): boolean;
  /** Works out the full state again and tells the listeners if it's new. */
  publish(): void;
}

export interface AiWatch {
  /**
   * What the engines are working on, by the last look, in words for the
   * user, in the stack file's order (e.g. "ComfyUI is rendering").
   */
  working(): string[];
  /**
   * A phone app is connected: looks now, then every `lookMs`, until every
   * caller has called the function it got back.
   */
  want(): () => void;
  close(): void;
}

// How long an engine may take to answer: they're on this PC, so a slow one
// is stuck rather than far.
const ASK_TIMEOUT_MS = 2000;

// What an engine at work is doing, in words.
const doing = (engine: StackEngine) =>
  `${engine.shortcut.name} is ${engine.busy?.how === 'comfyui-queue' ? 'rendering' : 'answering'}`;

// The engine's answer to its busy address as JSON; undefined if it doesn't
// answer in time or with JSON.
const ask = async (url: string) => {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
    return response.ok ? ((await response.json()) as unknown) : undefined;
  } catch {
    return undefined;
  }
};

export const createAiWatch = (
  helpers: AiWatchHelpers,
  lookMs: number,
): AiWatch => {
  let working: string[] = [];
  let wanted = 0;
  let timer: NodeJS.Timeout | undefined;
  let looking = false;
  let closed = false;

  // Asks every running engine at once, then shows what they said.
  const look = async () => {
    looking = true;
    const engines = helpers
      .engines()
      .filter((engine) => engine.busy && helpers.isRunning(engine));
    const answers = await Promise.all(engines.map(isEngineWorking));
    looking = false;
    if (closed) return;
    working = engines.filter((_, at) => answers[at]).map(doing);
    helpers.publish();
    if (wanted > 0) {
      timer = setTimeout(() => void look(), lookMs);
    }
  };

  return {
    working: () => working,
    want: () => {
      wanted += 1;
      if (wanted === 1 && !looking) {
        clearTimeout(timer);
        void look();
      }
      let done = false;
      return () => {
        if (done) return;
        done = true;
        wanted -= 1;
        if (wanted === 0) {
          clearTimeout(timer);
          // Unwatched, what it last saw goes stale: say nothing.
          working = [];
        }
      };
    },
    close: () => {
      closed = true;
      clearTimeout(timer);
    },
  };
};

/** Names in a sentence: "A", "A and B", "A, B and C". */
export const inWords = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/**
 * What Stop AI would cut short, for the phone to ask about first, or
 * undefined when nothing is at work: "ComfyUI is rendering."
 */
export const askBeforeStopping = (working: readonly string[]) =>
  working.length === 0 ? undefined : `${inWords(working)}.`;

/** Whether an engine is working now, by its busy address (no check: no). */
export const isEngineWorking = async (engine: StackEngine) =>
  engine.busy ? isWorking(engine.busy.how, await ask(engine.busy.url)) : false;
