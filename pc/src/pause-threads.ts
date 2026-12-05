// Threads asked to pause (part of the AI stack; the user's idea, 2026-12-05):
// before a graceful Stop AI stops the engines, the T3 Code threads that are
// using them are asked to finish their step and stop there, so the stop
// doesn't pull an engine out from under an agent mid-job.
//
// Which threads use the engines is a judgement, so Claude makes it: it's
// shown the engines about to stop and each thread at work (its title, its
// project and its latest messages), and names the ones to ask. The titles
// and those messages go to Claude for that, on the user's own subscription
// (the user's choice). If Claude can't be asked, nobody is.
import type { StackEngine } from './stack-file';
import type { T3Thread, WindowsPort } from './windows-port';

/** What asking the threads needs from the rest of Iris core. */
export interface ThreadsHelpers {
  windows: Pick<
    WindowsPort,
    'readThreads' | 'threadMessages' | 'messageThread' | 'askClaude'
  >;
  /** T3 Code's own folder, from the settings. */
  t3Folder(): string;
}

/** The threads asked, and anything that went otherwise, in words. */
export interface ThreadsAsked {
  asked: T3Thread[];
  note?: string;
}

// How many of a thread's latest messages Claude is shown, and how much of
// each: enough to tell what it's doing now.
const MESSAGES_SHOWN = 3;
const MESSAGE_LETTERS = 600;

// A thread at work that can be asked: on a run, not waiting on the user,
// and not a helper another thread started (its starter is the one to ask).
// (`thread is ...`: where this passes, TypeScript knows it has a `runId`.)
const isAtWork = (thread: T3Thread): thread is T3Thread & { runId: string } =>
  thread.status === 'running' &&
  thread.runId !== undefined &&
  !thread.request &&
  !thread.subagent;

// What Claude is asked: the engines, then the threads by number.
const question = (
  engines: readonly StackEngine[],
  threads: readonly { thread: T3Thread; latest: string[] }[],
) =>
  [
    `These AI engines on the user's PC are about to be stopped: ${engines
      .map(
        ({ shortcut, busy }) =>
          `${shortcut.name}${busy ? ` (at ${new URL(busy.url).host})` : ''}`,
      )
      .join(', ')}.`,
    '',
    'These coding-agent threads are working right now. For each, decide whether it is using one of those engines now (generating with it, waiting on a job it queued there, or about to in the step it is on), so that it should be asked to finish its current step and pause before the engines stop. A thread that only edits code, runs tests or builds is not using them.',
    '',
    ...threads.map(
      ({ thread, latest }, at) =>
        `Thread ${at + 1}: "${thread.title}" (project: ${thread.project || 'none'}). Its latest messages:\n${
          latest.length > 0
            ? latest.map((text) => `  - ${text}`).join('\n')
            : '  (none could be read)'
        }`,
    ),
    '',
    'Answer with JSON only, no other text: {"ask": [{"thread": <its number>, "why": "<a few words>"}]}. An empty list if none uses them.',
  ].join('\n');

// The thread numbers in Claude's answer; undefined if it isn't the JSON
// asked for (text around the JSON is let pass).
const numbersIn = (answer: string): number[] | undefined => {
  const from = answer.indexOf('{');
  const to = answer.lastIndexOf('}');
  if (from < 0 || to < from) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(answer.slice(from, to + 1)) as { ask?: unknown };
    if (!Array.isArray(parsed.ask)) {
      return undefined;
    }
    return parsed.ask
      .map((each: unknown) =>
        typeof each === 'object' && each !== null
          ? (each as { thread?: unknown }).thread
          : undefined,
      )
      .filter((each): each is number => typeof each === 'number');
  } catch {
    return undefined;
  }
};

// What a thread is told. It says who's speaking: the message arrives among
// the user's own.
const request = (engines: readonly StackEngine[]) =>
  `This is Iris (the user's PC hub), not the user typing. The user has asked for the AI engines on this PC to be stopped gracefully: ${engines
    .map(({ shortcut }) => shortcut.name)
    .join(
      ', ',
    )}. You look to be using one. Please finish the step you're on, don't start another that needs them, save what you have, then stop and say in a line where you left off. They're stopped once you've stopped and they're idle.`;

/**
 * Asks the threads using `engines` (those about to be stopped) to pause.
 * Never rejects.
 */
export const askThreadsToPause = async (
  { windows, t3Folder }: ThreadsHelpers,
  engines: readonly StackEngine[],
): Promise<ThreadsAsked> => {
  const read = await windows.readThreads(t3Folder());
  if (!read.ok) {
    return {
      asked: [],
      note: `The threads couldn't be read (${read.problem}), so none was asked to pause.`,
    };
  }
  const atWork = read.threads.filter(isAtWork);
  if (atWork.length === 0) {
    return { asked: [] };
  }
  const shown = await Promise.all(
    atWork.map(async (thread) => ({
      thread,
      latest: (
        (await windows.threadMessages(t3Folder(), thread.id, MESSAGES_SHOWN)) ??
        []
      ).map(({ text }) => text.slice(0, MESSAGE_LETTERS)),
    })),
  );
  const answer = await windows.askClaude(question(engines, shown));
  const numbers = answer === undefined ? undefined : numbersIn(answer);
  if (!numbers) {
    return {
      asked: [],
      note: "Claude couldn't be asked which threads use the engines, so none was asked to pause.",
    };
  }
  // Each thread named, once (`new Set`), if its number is one of those shown.
  const named = [...new Set(numbers)]
    .map((number) => atWork[number - 1])
    .filter((thread) => thread !== undefined);
  const told = await Promise.all(
    named.map(async (thread) => ({
      thread,
      sent: await windows.messageThread(t3Folder(), thread, request(engines)),
    })),
  );
  const refused = told.filter(({ sent }) => !sent.ok);
  return {
    asked: told.filter(({ sent }) => sent.ok).map(({ thread }) => thread),
    ...(refused.length > 0 && {
      note: `${refused.map(({ thread }) => `"${thread.title}"`).join(', ')} couldn't be asked to pause (${
        refused[0]!.sent.ok ? '' : refused[0]!.sent.problem
      }).`,
    }),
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
