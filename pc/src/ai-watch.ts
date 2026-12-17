// The AI stack at work (part of Iris core): every few seconds, while a phone
// app is connected (`want`), each running engine is asked whether it's
// working (its stack file `busy` address) and, on the GPU, what it holds
// there (`holdsGpu`), and the PC's memory and processor use are read. Stop
// AI asks first before cutting short a render or an answer, and the phone's
// AI row shows what the AI holds (the user's asks, 2026-12-05).
import {
  heldOnGpu,
  isWorking,
  type GpuCheck,
  type StackEngine,
} from './stack-file';
import type { EngineUse, ResourcesInfo } from './contract';
import { activity } from './activity';
import { heavyApps } from './heavy-apps';
import { createWatchLoop } from './watch-loop';
import type { ProcessInfo, WindowsPort } from './windows-port';

/** What the watch needs from the AI stack (`ai-stack.ts`), which makes it. */
export interface AiWatchHelpers {
  windows: Pick<
    WindowsPort,
    'memoryUse' | 'cpuPercent' | 'gpuMemoryByProcess' | 'runRouter'
  >;
  /** Every process on the PC, by the latest process list. */
  processes(): readonly ProcessInfo[];
  /** The stack file's engines, as last read. */
  engines(): readonly StackEngine[];
  /** An engine's processes, by the latest process list (none: not running). */
  processesOf(engine: StackEngine): readonly ProcessInfo[];
  /** Works out the full state again and tells the listeners if it's new. */
  publish(): void;
}

export interface AiWatch {
  /** Whether the engines have been asked since a phone app connected. */
  checked(): boolean;
  /**
   * What the engines are working on, by the last look, in words for the
   * user, in the stack file's order (e.g. "ComfyUI is rendering").
   */
  working(): string[];
  /** What the AI holds, by the last look; none while unwatched or no stack. */
  resources(): ResourcesInfo | undefined;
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

// What an engine at work is doing, in a word; and in a sentence.
const verb = (engine: StackEngine) =>
  engine.busy?.how === 'comfyui-queue' ? 'rendering' : 'answering';
const doing = (engine: StackEngine) =>
  `${engine.shortcut.name} is ${verb(engine)}`;

// An engine's answer at `url` as JSON; undefined if it doesn't answer in
// time or with JSON.
const ask = async (url: string) => {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
    if (!response.ok) {
      // An answer that's refused still has a body: let it go, or its
      // connection stays held and each later ask opens another.
      await response.body?.cancel();
      return undefined;
    }
    return (await response.json()) as unknown;
  } catch {
    return undefined;
  }
};

// What a GPU engine holds on the card now, in words; undefined if nothing.
const askHeld = async (check: GpuCheck | undefined) =>
  check ? heldOnGpu(check.how, await ask(check.url)) : undefined;

export const createAiWatch = (
  helpers: AiWatchHelpers,
  lookMs: number,
): AiWatch => {
  let working: string[] = [];
  let resources: ResourcesInfo | undefined;
  // Whether the engines have been asked since a phone app connected: until
  // then, nothing is known of what they're doing.
  let checked = false;

  // Asks every running engine at once, and reads the PC's memory.
  const look = async () => {
    const all = helpers.engines();
    const running = all.filter(
      (engine) => helpers.processesOf(engine).length > 0,
    );
    const [answers, memory, gpuByProcess, reservations] = await Promise.all([
      Promise.all(
        running.map(async (engine) => ({
          working: (await askEngine(engine)) === 'working',
          holds: await askHeld(engine.holdsGpu),
        })),
      ),
      helpers.windows.memoryUse(),
      helpers.windows.gpuMemoryByProcess(),
      all.length ? activity(helpers.windows) : undefined,
    ]);
    return { all, running, answers, memory, gpuByProcess, reservations };
  };

  // The engine a process belongs to, by name, for the list of heavy apps
  // ("ComfyUI" says more than "python").
  const engineOf = (process: ProcessInfo) =>
    helpers
      .engines()
      .find((engine) =>
        helpers.processesOf(engine).some(({ id }) => id === process.id),
      )?.shortcut.name;

  // The timing (only while a phone app is connected, one look at a time, a
  // late look's finds dropped) is the watch loop's.
  const loop = createWatchLoop(
    {
      look,
      // Shows what a look saw.
      keep: ({ all, running, answers, memory, gpuByProcess, reservations }) => {
        checked = true;
        working = running.filter((_, at) => answers[at]!.working).map(doing);
        for (const engine of running) {
          if (
            reservations?.jobs.some(
              (job) => job.engine === engine.shortcut.id,
            ) &&
            !working.includes(doing(engine))
          )
            working.push(`${engine.shortcut.name} is reserved`);
        }
        if (!reservations && running.length)
          working.push('Job reservations are unavailable');
        if (all.length > 0) {
          const cpuPercent = helpers.windows.cpuPercent();
          resources = {
            ...(memory.gpuUsedMiB !== undefined &&
              memory.gpuTotalMiB !== undefined && {
                gpu: {
                  usedMiB: memory.gpuUsedMiB,
                  totalMiB: memory.gpuTotalMiB,
                },
              }),
            ram: { usedMiB: memory.ramUsedMiB, totalMiB: memory.ramTotalMiB },
            ...(cpuPercent !== undefined && { cpuPercent }),
            engines: running.map((engine, at): EngineUse => {
              const { working: busy, holds } = answers[at]!;
              return {
                id: engine.shortcut.id,
                name: engine.shortcut.name,
                device: engine.device,
                ramMiB: helpers
                  .processesOf(engine)
                  .reduce((sum, { memoryMiB }) => sum + (memoryMiB ?? 0), 0),
                ...(busy && { doing: verb(engine) }),
                ...(holds && { holds }),
              };
            }),
            apps: heavyApps(
              helpers.processes(),
              gpuByProcess,
              memory.gpuTotalMiB,
              engineOf,
            ),
            activity: reservations
              ? {
                  ...reservations,
                  jobs: reservations.jobs.map(
                    ({ engine, owner, workload, project, ramMiB, gpu }) => ({
                      engine,
                      owner,
                      project,
                      workload,
                      ramMiB,
                      gpu,
                    }),
                  ),
                }
              : { jobs: [], unavailable: true },
          };
        }
        helpers.publish();
      },
      // The first reading of the processor only starts its count.
      started: () => void helpers.windows.cpuPercent(),
      stopped: () => {
        // Unwatched, what it last saw goes stale: say nothing, so the next
        // phone to connect isn't sent it.
        checked = false;
        working = [];
        resources = undefined;
        helpers.publish();
      },
    },
    lookMs,
    'Asking the AI engines',
  );

  return {
    checked: () => checked,
    working: () => working,
    resources: () => resources,
    want: loop.want,
    close: loop.close,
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

/**
 * What an engine says when asked at its busy address: working, idle,
 * or silent, when it cannot confirm either state: too
 * loaded to, or stuck.
 */
export const askEngine = async (
  engine: StackEngine,
): Promise<'working' | 'idle' | 'silent'> => {
  if (!engine.busy) return 'silent';
  const answer = await ask(engine.busy.url);
  const working = isWorking(engine.busy.how, answer);
  if (working === undefined) return 'silent';
  return working ? 'working' : 'idle';
};
