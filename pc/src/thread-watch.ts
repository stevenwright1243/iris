// The thread watch (part of Iris core): while it's on, it reads T3 Code's
// threads through the Windows port every few seconds and works out what the
// full state says of them: how many are working, how many wait on the user,
// and the news (each thread that has finished, failed or begun waiting on
// the user since the watch was turned on). The phone app turns the news
// into notifications. Iris core owns the setting and hands it in; this owns
// only what it has read.
import type { ActiveThread, ThreadNews, ThreadWatchInfo } from './contract';
import type { T3Thread, ThreadsRead, WindowsPort } from './windows-port';

/** What the thread watch needs from the rest of Iris core. */
export interface ThreadWatchHelpers {
  windows: Pick<WindowsPort, 'readThreads'>;
  /** Whether the watch is on, and T3 Code's own folder, as the settings say. */
  settings(): { on: boolean; t3Folder: string };
  /** Works out the full state again and tells the listeners if it's new. */
  publish(): void;
}

export interface ThreadWatch {
  /** What the full state says of the watch, from the latest look. */
  info(): ThreadWatchInfo;
  /**
   * Looks at the threads now (if the watch is on), then every `lookMs`
   * until closed.
   */
  watch(): void;
  /** Looks now, without waiting for the next turn: the switch was turned. */
  lookNow(): Promise<void>;
  close(): void;
}

// The most news the full state carries: the latest few are what a phone
// app would still tell.
const MOST_NEWS = 20;
// The most working or waiting threads it lists (the counts count them all).
const MOST_ACTIVE = 20;

// T3 Code's words for a thread that's working, or about to.
const WORKING = new Set([
  'preparing',
  'queued',
  'starting',
  'running',
  'waiting',
]);

// Where a thread is, as the watch sees it: working; stopped in a way that's
// news (with a `key` that tells this stop from the thread's earlier ones);
// or quiet (never run, or stopped by the user), which is neither.
type Judged =
  | { kind: 'working' | 'quiet' }
  | {
      kind: ThreadNews['what'];
      key: string;
      at: string;
      detail?: string;
    };

const judge = (thread: T3Thread): Judged => {
  // Waiting on the user comes first: T3 Code still calls such a thread
  // running.
  if (thread.request) {
    return {
      kind: 'waiting',
      key: `waiting:${thread.request.id}`,
      at: thread.request.at,
    };
  }
  if (WORKING.has(thread.status) || thread.moreToCome) {
    return { kind: 'working' };
  }
  if (thread.status === 'completed') {
    return {
      kind: 'finished',
      key: `finished:${thread.runId ?? ''}`,
      at: thread.endedAt ?? '',
    };
  }
  if (thread.status === 'failed') {
    // The error's first line with text, cut to fit a notification.
    const detail = thread.error
      ?.split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line !== '')
      ?.slice(0, 200);
    return {
      kind: 'failed',
      key: `failed:${thread.runId ?? ''}`,
      at: thread.endedAt ?? '',
      // `...(a && { b })`: adds the field only when there's a value for it.
      ...(detail && { detail }),
    };
  }
  // Interrupted or cancelled (the user stopped it), idle, or a word this
  // version doesn't know.
  return { kind: 'quiet' };
};

export const createThreadWatch = (
  { windows, settings, publish }: ThreadWatchHelpers,
  lookMs: number,
): ThreadWatch => {
  // How each thread stood at the first look after the watch was turned on
  // (its key, or `''` if it wasn't news then): only what has changed since
  // is news. Undefined until that look.
  let before: Map<string, string> | undefined;
  // The news each thread would be at the last look, by thread id: a thread
  // is news only once two looks running say the same, so one that goes
  // straight on to its next turn is never called finished.
  let lastKeys = new Map<string, string>();
  // What the latest look found; undefined while the watch is off.
  let latest:
    | {
        working: number;
        waiting: number;
        active: ActiveThread[];
        news: ThreadNews[];
        problem?: string;
      }
    | undefined;
  let closed = false;
  let timer: NodeJS.Timeout | undefined;

  // Takes in the threads as just read.
  const takeIn = (threads: readonly T3Thread[]) => {
    // A helper thread is its parent's business: the parent says when the
    // work is done.
    const judged = threads
      .filter((thread) => !thread.subagent)
      .map((thread) => ({ thread, now: judge(thread) }));
    const keyOf = (now: Judged) => ('key' in now ? now.key : '');
    // `??=`: set only if it isn't yet (the first look).
    before ??= new Map(
      judged.map(({ thread, now }) => [thread.id, keyOf(now)]),
    );
    const keys = new Map<string, string>();
    const news: ThreadNews[] = [];
    for (const { thread, now } of judged) {
      if (!('key' in now) || before.get(thread.id) === now.key) {
        continue;
      }
      keys.set(thread.id, now.key);
      if (lastKeys.get(thread.id) === now.key) {
        news.push({
          id: `${thread.id}|${now.key}`,
          threadId: thread.id,
          title: thread.title,
          project: thread.project,
          what: now.kind,
          at: now.at,
          ...(now.detail && { detail: now.detail }),
          ...(thread.link && { link: thread.link }),
        });
      }
    }
    lastKeys = keys;
    // The threads working or waiting now, as they're listed: those waiting
    // on the user first, each kind in T3 Code's own order.
    const activeOf = (what: ActiveThread['what']) =>
      judged
        .filter(({ now }) => now.kind === what)
        .map(({ thread }) => ({
          threadId: thread.id,
          title: thread.title,
          project: thread.project,
          what,
          ...(thread.link && { link: thread.link }),
        }));
    const waiting = activeOf('waiting');
    const working = activeOf('working');
    latest = {
      working: working.length,
      waiting: waiting.length,
      active: [...waiting, ...working].slice(0, MOST_ACTIVE),
      // Newest first (ISO times sort as text).
      news: news
        .toSorted((a, b) => b.at.localeCompare(a.at))
        .slice(0, MOST_NEWS),
    };
  };

  // One look: reads the threads if the watch is on, and forgets everything
  // if it's off, so turning it on again starts afresh.
  const look = async () => {
    const { on, t3Folder } = settings();
    if (!on) {
      before = undefined;
      lastKeys = new Map();
      latest = undefined;
      return;
    }
    let read: ThreadsRead;
    try {
      read = await windows.readThreads(t3Folder);
    } catch (error) {
      // The port promises not to reject; a problem all the same if it does.
      read = {
        ok: false,
        problem: `Iris couldn't read T3 Code's threads: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    // Turned off, or closed, while T3 Code was asked: what it said is dropped.
    if (closed || !settings().on) {
      return;
    }
    if (read.ok) {
      takeIn(read.threads);
    } else {
      // What was last read stays, beside the problem: T3 Code closed for a
      // moment (an update) shouldn't take the news back.
      latest = {
        working: latest?.working ?? 0,
        waiting: latest?.waiting ?? 0,
        active: latest?.active ?? [],
        news: latest?.news ?? [],
        problem: read.problem,
      };
    }
  };

  // The looks run one after another, never two at once: each waits for the
  // one before (`then`), whether that's the regular one or `lookNow`'s.
  let queue = Promise.resolve();
  const lookInTurn = () => {
    queue = queue.then(look).then(() => {
      if (!closed) {
        publish();
      }
    });
    return queue;
  };

  return {
    info: () => {
      if (!settings().on) {
        return { on: false };
      }
      const { working, waiting, active, news, problem } = latest ?? {
        working: 0,
        waiting: 0,
        active: [],
        news: [],
      };
      return {
        on: true,
        working,
        waiting,
        active,
        news,
        ...(problem && { problem }),
      };
    },
    watch: () => {
      const round = async () => {
        await lookInTurn();
        if (!closed) {
          timer = setTimeout(() => void round(), lookMs);
        }
      };
      // `void`: runs for as long as Iris core does; nothing waits for it.
      void round();
    },
    lookNow: lookInTurn,
    close: () => {
      closed = true;
      clearTimeout(timer);
    },
  };
};
