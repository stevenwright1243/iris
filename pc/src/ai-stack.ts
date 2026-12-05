// The AI stack (part of Iris core): everything Iris knows of the user's AI
// engines, behind one interface. It reads the stack file and follows it as
// it changes (`stack-file.ts`), tells which engines run, asks them what
// they're doing while a phone app is connected (`ai-watch.ts`), and stops
// them (Stop AI, `stop-ai.ts`). Iris core holds this one module and gives
// it the process list and a way to close an app.
import fs from 'node:fs';
import path from 'node:path';
import { askBeforeStopping, createAiWatch, inWords } from './ai-watch';
import type { ResourcesInfo } from './contract';
import type { ProcessList } from './process-list';
import type { Shortcut, StackPlace } from './settings';
import type { BuiltInAction } from './shortcuts';
import {
  missingFrom,
  NO_STACK,
  readStack,
  withStack,
  type StackEngine,
} from './stack-file';
import type { ThreadsHelpers } from './pause-threads';
import { stopAi, type StopAiTimings } from './stop-ai';
import type { WindowsPort } from './windows-port';

/** What the AI stack needs from the rest of Iris core. */
export interface AiStackHelpers {
  // `A & B`: everything in both lists (what the AI stack reads itself, and
  // what asking the threads to pause needs).
  windows: Pick<
    WindowsPort,
    'memoryUse' | 'cpuPercent' | 'gpuMemoryByProcess'
  > &
    ThreadsHelpers['windows'];
  /** T3 Code's own folder, from the settings. */
  t3Folder(): string;
  /** What's running on the PC. */
  processList: Pick<ProcessList, 'latest' | 'under' | 'lookNow'>;
  /** Stops an app as its tile's Close does; resolves once it's done. */
  closeApp(shortcut: Shortcut & { kind: 'app' }): Promise<void>;
  /** Works out the full state again and tells the listeners if it's new. */
  publish(): void;
  /**
   * The stack file was read again: a place in the shortcut list may now
   * name an entry it hasn't, or have found one.
   */
  stackChanged(): void;
}

export interface AiStackTimings {
  /** How often the engines are asked, while a phone app is connected. */
  lookMs: number;
  /** How long the stack file is left to settle after a change. */
  settleMs: number;
  stopAi: StopAiTimings;
}

export interface AiStack {
  /**
   * The user's shortcut list: its own shortcuts, with each stack entry it
   * names (`places`) at its place. Nothing from the stack file is a
   * shortcut unless the list names it.
   */
  shortcutsWith(
    handWritten: readonly Shortcut[],
    places: readonly StackPlace[],
  ): Shortcut[];
  /** A line for each place naming an entry the stack file hasn't. */
  missing(places: readonly StackPlace[]): string[];
  /** What the AI holds, by the last look; none while unwatched or no stack. */
  resources(): ResourcesInfo | undefined;
  /** Stop AI, for the shortcut that runs it. */
  stopAi: BuiltInAction;
  /**
   * A phone app is connected: the engines are asked now, then every
   * `lookMs`, until every caller has called the function it got back.
   */
  want(): () => void;
  close(): void;
}

/**
 * The AI stack over the stack file at `stackFile` (none: no engines, and
 * nothing to stop).
 */
export const createAiStack = (
  stackFile: string | undefined,
  helpers: AiStackHelpers,
  { lookMs, settleMs, stopAi: stopAiTimings }: AiStackTimings,
): AiStack => {
  // The stack file's engines and apps, as last read whole.
  let stack = (stackFile && readStack(stackFile)) || NO_STACK;

  // Says in the PC app's log which entries can't be used and why, once
  // each time that changes.
  const logProblems = (before: readonly string[]) => {
    if (stack.unusable.join('\n') !== before.join('\n')) {
      for (const line of stack.unusable) {
        console.warn(`${stackFile}: ${line}`);
      }
    }
  };
  logProblems([]);

  // Watches the stack file's folder rather than the file (git and editors
  // replace the file, which a watch on the file itself would lose track
  // of), reading it again once it settles; one caught mid-write keeps the
  // last read. If the folder can't be watched, changes are read at the next
  // start instead.
  let settle: NodeJS.Timeout | undefined;
  let watcher: fs.FSWatcher | undefined;
  const reread = () => {
    const latest = stackFile && readStack(stackFile);
    if (latest) {
      const before = stack.unusable;
      stack = latest;
      logProblems(before);
      helpers.stackChanged();
      helpers.publish();
    }
  };
  if (stackFile) {
    try {
      watcher = fs.watch(path.dirname(stackFile), (_event, name) => {
        if (name === path.basename(stackFile)) {
          clearTimeout(settle);
          settle = setTimeout(reread, settleMs);
        }
      });
    } catch (error) {
      console.error(`Iris can't watch ${stackFile} for changes:`, error);
    }
  }

  // An engine's processes, by the latest process list (none: not running).
  const processesOf = (engine: StackEngine) =>
    helpers.processList.under(engine.shortcut.processes);

  const watch = createAiWatch(
    {
      windows: helpers.windows,
      processes: helpers.processList.latest,
      engines: () => stack.engines,
      processesOf,
      publish: helpers.publish,
    },
    lookMs,
  );

  return {
    shortcutsWith: (handWritten, places) =>
      withStack(handWritten, places, stack),
    missing: (places) => missingFrom(places, stack),
    resources: watch.resources,
    stopAi: {
      run: (whenIdle) =>
        stopAi(
          {
            engines: () => stack.engines,
            isRunning: (engine) => processesOf(engine).length > 0,
            closeApp: helpers.closeApp,
            lookNow: helpers.processList.lookNow,
            memoryUse: () => helpers.windows.memoryUse(),
            threads: { windows: helpers.windows, t3Folder: helpers.t3Folder },
          },
          whenIdle,
          stopAiTimings,
        ),
      askFirst: () => {
        const running = stack.engines.filter(
          (engine) => processesOf(engine).length > 0,
        );
        if (running.length === 0) {
          return undefined;
        }
        // Until the engines have been asked (a phone app just connected,
        // or none is), a tap could cut short work Iris doesn't know of: so
        // Stop AI asks first (the user's choice, 2026-12-05).
        if (!watch.checked()) {
          const names = inWords(running.map(({ shortcut }) => shortcut.name));
          return `Iris hasn't checked yet whether ${names} ${running.length === 1 ? 'is' : 'are'} working.`;
        }
        return askBeforeStopping(watch.working());
      },
    },
    want: watch.want,
    close: () => {
      watch.close();
      clearTimeout(settle);
      watcher?.close();
    },
  };
};
