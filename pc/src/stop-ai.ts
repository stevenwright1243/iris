// Stop AI (part of Iris core; was Dump VRAM, the user's ask, 2026-12-05):
// stops every AI engine in the stack file (never a front end) and gives back
// what they held, GPU memory and RAM alike, saying how much came back.
// Gracefully, the T3 Code threads using the engines are first asked to
// pause (`pause-threads.ts`), then each engine is stopped once it's idle
// instead of at once.
import { activity } from './activity';
import { askEngine, inWords } from './ai-watch';
import {
  askThreadsToPause,
  stillAtWork,
  type ThreadsAsked,
  type ThreadsHelpers,
} from './pause-threads';
import type { Shortcut } from './settings';
import type { StackEngine } from './stack-file';
import type { MemoryUse } from './windows-port';

/** What Stop AI needs from the AI stack (`ai-stack.ts`), which runs it. */
export interface StopAiHelpers {
  /** The stack file's engines, as last read. */
  engines(): readonly StackEngine[];
  /** Whether an engine's processes are running, by the latest process list. */
  isRunning(engine: StackEngine): boolean;
  /** Stops an app as its tile's Close does; resolves once it's done. */
  closeApp(shortcut: Shortcut & { kind: 'app' }): Promise<void>;
  /** Reads the process list again now. */
  lookNow(): Promise<unknown>;
  memoryUse(): Promise<MemoryUse>;
  /** For asking T3 Code's threads to pause, gracefully. */
  threads: ThreadsHelpers;
}

export interface StopAiTimings {
  /** How long to let the memory come back before measuring it again. */
  settleMs: number;
  /** Gracefully: how often to ask the engines still working. */
  lookMs: number;
  /** Gracefully: how long to wait for an engine to finish. */
  idleLimitMs: number;
  /** Gracefully: how long to wait for the threads asked to pause. */
  threadWaitMs: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// MiB as GB (as Windows counts them: 1024 MiB), with one decimal.
const gb = (mib: number) => (Math.max(0, mib) / 1024).toFixed(1);

// A wait in words: "an hour", "10 minutes", "2 seconds".
const howLong = (ms: number) =>
  ms === 3_600_000
    ? 'an hour'
    : ms >= 60_000
      ? `${Math.round(ms / 60_000)} minutes`
      : `${Math.round(ms / 1000)} seconds`;

// What came back between two readings, in words.
const cameBack = (before: MemoryUse, after: MemoryUse) => {
  const ram = `${gb(before.ramUsedMiB - after.ramUsedMiB)} GB of RAM`;
  return before.gpuUsedMiB !== undefined && after.gpuUsedMiB !== undefined
    ? `${gb(before.gpuUsedMiB - after.gpuUsedMiB)} GB of GPU memory and ${ram}`
    : ram;
};

/**
 * Stops the running engines, at once or (`gently`) each once it's idle,
 * and says what it did, in words for the user.
 */
export const stopAi = async (
  helpers: StopAiHelpers,
  gently: boolean,
  { settleMs, lookMs, idleLimitMs, threadWaitMs }: StopAiTimings,
): Promise<{ ok: boolean; text: string }> => {
  const running = helpers.engines().filter(helpers.isRunning);
  if (running.length === 0) {
    return { ok: true, text: 'No AI engine was running.' };
  }
  const drain = gently ? await helpers.threads.windows.beginDrain() : undefined;
  if (gently && !drain)
    return {
      ok: false,
      text: 'Could not reserve the engines for shutdown. Check Agent Routing. Nothing stopped.',
    };
  try {
    return await stopRunning(helpers, running, drain, {
      settleMs,
      lookMs,
      idleLimitMs,
      threadWaitMs,
    });
  } finally {
    await drain?.release();
  }
};

async function stopRunning(
  helpers: StopAiHelpers,
  running: StackEngine[],
  drain: { active(): boolean } | undefined,
  { settleMs, lookMs, idleLimitMs, threadWaitMs }: StopAiTimings,
) {
  const before = await helpers.memoryUse();
  const stopping: Promise<void>[] = [];
  const stopped: StackEngine[] = [];
  const stop = (engine: StackEngine) => {
    stopped.push(engine);
    stopping.push(helpers.closeApp(engine.shortcut));
  };
  // Left running at the wait's end: still working, or still not answering.
  let leftWorking: StackEngine[] = [];
  let leftSilent: StackEngine[] = [];
  let leftReserved: StackEngine[] = [];
  let ownershipUnavailable = false;
  // Gracefully, the threads using the engines are asked to pause first.
  let threads: ThreadsAsked = { asked: [] };
  if (drain) {
    threads = await askThreadsToPause(helpers.threads, running);
    // Those asked are waited for (an engine idle between two of a thread's
    // jobs would otherwise be stopped under it), for a while: one that
    // carries on regardless doesn't hold the stop up for good.
    const asked = Date.now();
    while (
      threads.asked.length > 0 &&
      Date.now() - asked < threadWaitMs &&
      (await stillAtWork(helpers.threads, threads.asked))
    ) {
      await sleep(lookMs);
    }
    let waiting = running;
    const since = Date.now();
    // `for (;;)`: a loop with no condition of its own; the `break`s end it.
    for (;;) {
      const [states, snapshot] = await Promise.all([
        Promise.all(waiting.map(askEngine)),
        activity(helpers.threads.windows),
      ]);
      ownershipUnavailable = snapshot === undefined || !drain.active();
      if (ownershipUnavailable) {
        leftReserved = waiting;
        break;
      }
      const said = waiting.map((engine, i) =>
        snapshot?.jobs.some((j) => j.engine === engine.shortcut.id)
          ? 'reserved'
          : states[i],
      );
      waiting.filter((_, at) => said[at] === 'idle').forEach(stop);
      // One that doesn't answer may be the one mid-job (too loaded to
      // answer): it's waited on like one working (the user's choice,
      // 2026-12-05), unless its process has ended by itself.
      const busy = waiting
        .map((engine, at) => ({ engine, said: said[at] }))
        .filter(({ said: each }) => each !== 'idle');
      busy
        .filter(({ engine }) => !helpers.isRunning(engine))
        .forEach(({ engine }) => stopped.push(engine));
      const unfinished = busy.filter(({ engine }) => helpers.isRunning(engine));
      waiting = unfinished.map(({ engine }) => engine);
      if (waiting.length === 0) break;
      if (Date.now() - since >= idleLimitMs) {
        const of = (what: 'working' | 'silent' | 'reserved') =>
          unfinished
            .filter(({ said: each }) => each === what)
            .map(({ engine }) => engine);
        leftWorking = of('working');
        leftSilent = of('silent');
        leftReserved = of('reserved');
        break;
      }
      await sleep(lookMs);
    }
  } else {
    running.forEach(stop);
  }
  await Promise.all(stopping);
  await helpers.lookNow();
  await sleep(settleMs);
  const after = await helpers.memoryUse();
  // Asked to stop doesn't mean stopped (a stop command can fail, a process
  // refuse to end): only those gone from the process list count.
  const still = stopped.filter(helpers.isRunning);
  const gone = stopped.filter((engine) => !still.includes(engine));
  const names = (list: readonly StackEngine[]) =>
    inWords(list.map(({ shortcut }) => shortcut.name));
  const isOrAre = (list: readonly unknown[]) =>
    list.length === 1 ? 'is' : 'are';
  const parts = [
    threads.asked.length > 0 &&
      `Asked ${threads.asked.length} ${threads.asked.length === 1 ? 'thread' : 'threads'} to pause (${threads.asked.map(({ title }) => title).join(', ')}).`,
    threads.note,
    gone.length > 0 &&
      `Stopped ${names(gone)}: ${cameBack(before, after)} back.`,
    still.length > 0 && `${names(still)} ${isOrAre(still)} still running.`,
    leftWorking.length > 0 &&
      `${names(leftWorking)} ${leftWorking.length === 1 ? 'was' : 'were'} still working after ${howLong(idleLimitMs)}, so left running.`,
    leftReserved.length > 0 &&
      `${names(leftReserved)} left running. ${ownershipUnavailable ? 'Could not check reservations.' : 'A job still holds a reservation.'}`,
    leftSilent.length > 0 &&
      `${names(leftSilent)} hadn't answered after ${howLong(idleLimitMs)}, so left running.`,
    // `(part): part is string`: tells TypeScript that what's kept is text,
    // dropping the `false`s from parts that don't apply.
  ].filter((part): part is string => typeof part === 'string');
  const allStopped =
    leftReserved.length === 0 &&
    still.length === 0 &&
    leftWorking.length === 0 &&
    leftSilent.length === 0;
  return { ok: allStopped, text: parts.join(' ') };
}
