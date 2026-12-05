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
} from './ai-stack';
import type { EngineUse, ResourcesInfo } from './contract';
import type { ProcessInfo, WindowsPort } from './windows-port';

/** What the watch needs from the rest of Iris core. */
export interface AiWatchHelpers {
  windows: Pick<WindowsPort, 'memoryUse' | 'cpuPercent'>;
  /** The stack file's engines, as last read. */
  engines(): readonly StackEngine[];
  /** An engine's processes, by the latest process list (none: not running). */
  processesOf(engine: StackEngine): readonly ProcessInfo[];
  /** The Stop AI shortcut's id, if there is one. */
  stopAiId(): string | undefined;
  /** Works out the full state again and tells the listeners if it's new. */
  publish(): void;
}

export interface AiWatch {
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
    return response.ok ? ((await response.json()) as unknown) : undefined;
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
  let wanted = 0;
  let timer: NodeJS.Timeout | undefined;
  let looking = false;
  let closed = false;

  // Asks every running engine at once, reads the PC's use, then shows it.
  const look = async () => {
    looking = true;
    const all = helpers.engines();
    const running = all.filter(
      (engine) => helpers.processesOf(engine).length > 0,
    );
    const [answers, memory] = await Promise.all([
      Promise.all(
        running.map(async (engine) => ({
          working: await isEngineWorking(engine),
          holds: await askHeld(engine.holdsGpu),
        })),
      ),
      helpers.windows.memoryUse(),
    ]);
    looking = false;
    // Closed, or the last phone gone while it looked: what it saw is stale.
    if (closed || wanted === 0) return;
    working = running.filter((_, at) => answers[at]!.working).map(doing);
    if (all.length > 0) {
      const cpuPercent = helpers.windows.cpuPercent();
      const stopAi = helpers.stopAiId();
      resources = {
        ...(memory.gpuUsedMiB !== undefined &&
          memory.gpuTotalMiB !== undefined && {
            gpu: { usedMiB: memory.gpuUsedMiB, totalMiB: memory.gpuTotalMiB },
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
        ...(stopAi && { stopAi }),
      };
    }
    helpers.publish();
    if (wanted > 0) {
      timer = setTimeout(() => void look(), lookMs);
    }
  };

  return {
    working: () => working,
    resources: () => resources,
    want: () => {
      wanted += 1;
      if (wanted === 1 && !looking) {
        clearTimeout(timer);
        // The first reading of the processor only starts its count.
        helpers.windows.cpuPercent();
        void look();
      }
      let done = false;
      return () => {
        if (done) return;
        done = true;
        wanted -= 1;
        if (wanted === 0) {
          clearTimeout(timer);
          // Unwatched, what it last saw goes stale: say nothing, so the
          // next phone to connect isn't sent it.
          working = [];
          resources = undefined;
          helpers.publish();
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
