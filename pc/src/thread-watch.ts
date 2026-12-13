// The thread watch (part of Iris core): while it's on, it reads T3 Code's
// threads through the Windows port every few seconds and works out what the
// full state says of them: how many are working, how many wait on the user,
// and the news (each thread that waits on the user, and each that has
// finished or failed since the watch was turned on). The phone app turns
// the news into notifications. Besides, the threads that stopped last,
// whenever they did (`recent`), read afresh from T3 Code at each look, so
// the phone's list is the same after a restart of the PC app (the user's
// ask, 2026-12-12: the app is restarted often, with each update). Iris core owns the setting and hands it in;
// this owns only what it has read.
//
// A thread waits on the user when T3 Code says so; when a helper it started
// does (an approval: the user knows the thread, not its helper, and T3
// Code's own notifications name the thread too); or when it finished on a
// question in plain words, which T3 Code doesn't tell from any other end.
import type { ActiveThread, ThreadNews, ThreadWatchInfo } from './contract';
import { questionAtEnd } from './ending-question';
import type { T3Thread, ThreadsRead, WindowsPort } from './windows-port';

/** What the thread watch needs from the rest of Iris core. */
export interface ThreadWatchHelpers {
  windows: Pick<WindowsPort, 'readThreads' | 'threadMessages'>;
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
// The most threads that stopped it lists, whenever they stopped (a phone
// app shows five, less those the user swiped away).
const MOST_RECENT = 10;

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

// `helper`: a helper of the thread's that waits on the user, if one does.
const judge = (thread: T3Thread, helper: T3Thread | undefined): Judged => {
  // Waiting on the user comes first: T3 Code still calls such a thread
  // running (or finished, while its helper works).
  const request = thread.request ?? helper?.request;
  if (request) {
    return {
      kind: 'waiting',
      key: `waiting:${request.id}`,
      at: request.at,
      ...(!thread.request &&
        helper && { detail: `Its helper "${helper.title}" needs you.` }),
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

// When a thread stopped, as judged; `''` for one that hasn't.
const stoppedAt = (now: Judged) => ('at' in now ? now.at : '');

// The threads that count: each the user started, with the helper of its (or
// of its helpers') that waits on the user, if one does. A helper is
// otherwise its starter's business (which says when the work is done), and
// is only here itself when the thread that started it isn't listed.
const withHelpers = (threads: readonly T3Thread[]) => {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  // The thread at the top of those that started `helper`.
  const topOf = (helper: T3Thread) => {
    let top = helper;
    // `seen`: a loop of threads that started each other would never end.
    const seen = new Set<string>();
    while (top.subagent && top.startedBy && !seen.has(top.id)) {
      seen.add(top.id);
      const starter = byId.get(top.startedBy);
      if (!starter) {
        break;
      }
      top = starter;
    }
    return top;
  };
  const waitingHelpers = new Map<string, T3Thread>();
  for (const thread of threads) {
    if (thread.subagent && thread.request) {
      waitingHelpers.set(topOf(thread).id, thread);
    }
  }
  return threads
    .filter((thread) => !thread.subagent || waitingHelpers.has(thread.id))
    .map((thread) => ({ thread, helper: waitingHelpers.get(thread.id) }));
};

// How many of a thread's latest messages are read to see what it ended on.
// The last one is used, less T3 Code's own (`system`: the `/compact` it
// sends an idle thread by itself).
const MESSAGES_READ = 3;

// What's known of how a finished thread ended: which end (its news's key),
// whether its last message has been read yet, and the question that ends
// it, if one does.
interface Ending {
  key: string;
  read: boolean;
  question?: string;
}

export const createThreadWatch = (
  { windows, settings, publish }: ThreadWatchHelpers,
  lookMs: number,
): ThreadWatch => {
  // How each thread stood at the first look after the watch was turned on
  // (its key, or `''` if it wasn't news then): only what has changed since
  // is news, besides threads that were waiting on the user then, which
  // still are. Undefined until that look.
  let before: Map<string, string> | undefined;
  // How each newly finished thread ended, by thread id.
  const endings = new Map<string, Ending>();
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
        recent: ThreadNews[];
        problem?: string;
      }
    | undefined;
  let closed = false;
  let timer: NodeJS.Timeout | undefined;

  // How the thread that finished with this `key` ended. The first time it's
  // asked, its last message is read: not waited for, so the look isn't held
  // up; the next look finds it.
  const endingOf = (threadId: string, key: string): Ending => {
    const known = endings.get(threadId);
    if (known?.key === key) {
      return known;
    }
    const ending: Ending = { key, read: false };
    endings.set(threadId, ending);
    const read = async () => {
      try {
        const last = (
          await windows.threadMessages(
            settings().t3Folder,
            threadId,
            MESSAGES_READ,
          )
        )?.findLast((message) => message.role !== 'system');
        if (last?.role === 'assistant') {
          ending.question = questionAtEnd(last.text);
        }
      } catch {
        // The port promises not to reject; if it does, it's an end like
        // any other.
      }
      ending.read = true;
    };
    void read();
    return ending;
  };

  // Takes in the threads as just read.
  const takeIn = (threads: readonly T3Thread[]) => {
    const first = withHelpers(threads).map(({ thread, helper }) => ({
      thread,
      now: judge(thread, helper),
    }));
    // `??=`: set only if it isn't yet (the first look).
    before ??= new Map(
      first.map(({ thread, now }) => [
        thread.id,
        'key' in now && now.kind !== 'waiting' ? now.key : '',
      ]),
    );
    const stoodBefore = before;
    // The threads that finished last, whenever that was: what they ended on
    // is read too, so after a restart of the PC app (when they stood as
    // they do at its first look) one that asked a question still waits.
    const lastFinished = new Set(
      first
        .filter(({ thread, now }) => now.kind === 'finished' && !thread.settled)
        .toSorted((a, b) => stoppedAt(b.now).localeCompare(stoppedAt(a.now)))
        .slice(0, MOST_RECENT)
        .map(({ thread }) => thread.id),
    );
    // A thread that has finished since waits on the user if it ended on a
    // question, until it works again or the user settles it.
    const unread = new Set<string>();
    const judged = first.map(({ thread, now }) => {
      if (
        now.kind !== 'finished' ||
        thread.settled ||
        (stoodBefore.get(thread.id) === now.key && !lastFinished.has(thread.id))
      ) {
        return { thread, now };
      }
      const ending = endingOf(thread.id, now.key);
      if (!ending.read) {
        unread.add(thread.id);
      }
      return ending.question
        ? {
            thread,
            now: {
              ...now,
              kind: 'waiting' as const,
              detail: ending.question,
            },
          }
        : { thread, now };
    });
    const keys = new Map<string, string>();
    const news: ThreadNews[] = [];
    for (const { thread, now } of judged) {
      if (!('key' in now) || stoodBefore.get(thread.id) === now.key) {
        continue;
      }
      keys.set(thread.id, now.key);
      // Not told before what it ended on has been read, so it isn't called
      // finished first.
      if (lastKeys.get(thread.id) === now.key && !unread.has(thread.id)) {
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
    // The threads that stopped last, as T3 Code has them now: listed after
    // a restart of the PC app as before it.
    const recent: ThreadNews[] = judged.flatMap(({ thread, now }) =>
      now.kind === 'finished' || now.kind === 'failed'
        ? [
            {
              id: `${thread.id}|${now.key}`,
              threadId: thread.id,
              title: thread.title,
              project: thread.project,
              what: now.kind,
              at: now.at,
              ...(now.detail && { detail: now.detail }),
              ...(thread.link && { link: thread.link }),
            },
          ]
        : [],
    );
    latest = {
      working: working.length,
      waiting: waiting.length,
      active: [...waiting, ...working].slice(0, MOST_ACTIVE),
      // Newest first (ISO times sort as text).
      news: news
        .toSorted((a, b) => b.at.localeCompare(a.at))
        .slice(0, MOST_NEWS),
      recent: recent
        .toSorted((a, b) => b.at.localeCompare(a.at))
        .slice(0, MOST_RECENT),
    };
  };

  // One look: reads the threads if the watch is on, and forgets everything
  // if it's off, so turning it on again starts afresh.
  const look = async () => {
    const { on, t3Folder } = settings();
    if (!on) {
      before = undefined;
      lastKeys = new Map();
      endings.clear();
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
        recent: latest?.recent ?? [],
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
      const { working, waiting, active, news, recent, problem } = latest ?? {
        working: 0,
        waiting: 0,
        active: [],
        news: [],
        recent: [],
      };
      return {
        on: true,
        working,
        waiting,
        active,
        news,
        recent,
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
