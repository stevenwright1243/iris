import { activity, type Job } from './activity';
import type { StackEngine } from './stack-file';
import type { T3Thread, WindowsPort } from './windows-port';

/** What asking the threads needs from the rest of Iris core. */
export interface ThreadsHelpers {
  windows: Pick<
    WindowsPort,
    'readThreads' | 'messageThread' | 'runRouter' | 'beginDrain'
  >;
  /** T3 Code's own folder, from the settings. */
  t3Folder(): string;
}

/** The threads asked, and anything that went otherwise, in words. */
export interface ThreadsAsked {
  asked: T3Thread[];
  note?: string;
}

// A thread at work that can be asked: on a run, not waiting on the user,
// and not a helper another thread started (its starter is the one to ask).
// (`thread is ...`: where this passes, TypeScript knows it has a `runId`.)
const isAtWork = (thread: T3Thread): thread is T3Thread & { runId: string } =>
  thread.status === 'running' &&
  thread.runId !== undefined &&
  !thread.request &&
  !thread.subagent;

// What a thread is told. It says who's speaking: the message arrives among
// the user's own.
const request = (engines: readonly StackEngine[]) =>
  `This is Iris (the user's PC hub), not the user typing. The user has asked for the AI engines on this PC to be stopped gracefully: ${engines
    .map(({ shortcut }) => shortcut.name)
    .join(
      ', ',
    )}. A local reservation names this run. Please finish the step you're on, don't start another that needs them, save what you have, then stop and say in a line where you left off. They're stopped once you've stopped and they're idle.`;

/**
 * Asks the threads using `engines` (those about to be stopped) to pause.
 * Never rejects.
 */
export const askThreadsToPause = async (
  { windows, t3Folder }: ThreadsHelpers,
  engines: readonly StackEngine[],
): Promise<ThreadsAsked> => {
  const jobs = (await activity(windows))?.jobs;
  if (!jobs)
    return {
      asked: [],
      note: 'Job ownership unavailable. No pause requests sent.',
    };
  const relevant = jobs.filter((j) =>
    engines.some((e) => e.shortcut.id === j.engine),
  );
  const read = await windows.readThreads(t3Folder());
  if (!read.ok)
    return {
      asked: [],
      note: 'Could not check T3 runs. No pause requests sent.',
    };
  const atWork = read.threads.filter(isAtWork);
  if (!atWork.length && !relevant.length) return { asked: [] };
  const owns = (thread: T3Thread, job: Job) =>
    job.threadId === thread.id && job.runId === thread.runId;
  const named = atWork.filter((thread) =>
    relevant.some((j) => owns(thread, j)),
  );
  const unknown =
    relevant.length === 0 ||
    relevant.some((j) => !named.some((t) => owns(t, j)));
  const told = await Promise.all(
    named.map(async (thread) => ({
      thread,
      sent: await windows.messageThread(
        t3Folder(),
        thread,
        request(
          engines.filter((e) =>
            relevant.some((j) => j.engine === e.shortcut.id && owns(thread, j)),
          ),
        ),
      ),
    })),
  );
  const refused = told.filter(({ sent }) => !sent.ok);
  const note = [
    unknown &&
      'No matching T3 run for some work. Checking reservations and engine status only.',
    refused.length > 0 &&
      'Could not deliver a pause request. Waiting for the job to finish.',
  ]
    .filter(Boolean)
    .join(' ');
  return {
    asked: told.filter(({ sent }) => sent.ok).map(({ thread }) => thread),
    ...(note && { note }),
  };
};

/**
 * Whether any of the threads asked is still on the run it was asked on, by
 * a fresh read. Threads that can't be read count as done: the engines' own
 * wait comes next either way.
 */
export const stillAtWork = async (
  { windows, t3Folder }: ThreadsHelpers,
  asked: readonly T3Thread[],
) => {
  const read = await windows.readThreads(t3Folder());
  return (
    read.ok &&
    asked.some((thread) =>
      read.threads.some(
        (now) =>
          now.id === thread.id && now.runId === thread.runId && isAtWork(now),
      ),
    )
  );
};
