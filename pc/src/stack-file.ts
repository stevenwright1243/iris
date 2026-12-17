// The AI stack file (part of Iris core): `C:\AI\ai-stack\stack.json`, the
// user's AI engines and front ends, each listed once, in a repo of its own
// that other projects read too (agreed 2026-12-04; .scratch/ai-stack/). Iris
// only reads it: each engine, and each front end that is an app with a start
// command, becomes an app shortcut on the phone.
import fs from 'node:fs';
import path from 'node:path';
import { readSavedIfWhole } from './app-data';
import { isObject, isText, type Shortcut, type StackPlace } from './settings';

/**
 * How to ask an engine whether it's working on something now, by the kind
 * of answer its address gives (the stack file's `busy`).
 */
export interface BusyCheck {
  how: 'basalt-status' | 'llama-slots' | 'comfyui-queue';
  url: string;
}
const BUSY_HOWS: readonly BusyCheck['how'][] = [
  'basalt-status',
  'llama-slots',
  'comfyui-queue',
];

/**
 * How to ask a GPU engine what it holds on the card (the stack file's
 * `holdsGpu`): Basalt's models loaded (`/v1/models`), or the memory
 * ComfyUI's PyTorch holds (`/system_stats`).
 */
export type GpuCheck =
  | { how: 'basalt-models'; url: string }
  | { how: 'comfyui'; url: string };

/** An engine (not a front end): what Stop AI stops. */
export interface StackEngine {
  /** Its app shortcut: how it's told running, and closed. */
  shortcut: Shortcut & { kind: 'app' };
  /** Where it runs its models (the stack file's `device`). */
  device: 'gpu' | 'cpu';
  busy?: BusyCheck;
  holdsGpu?: GpuCheck;
}

// A GPU engine's check of what it holds, if it has one Iris knows.
const gpuCheckOf = (saved: unknown): { holdsGpu?: GpuCheck } => {
  if (!isObject(saved)) return {};
  if (saved.how === 'basalt-models' && isText(saved.url)) {
    return { holdsGpu: { how: 'basalt-models', url: saved.url } };
  }
  if (saved.how === 'comfyui' && isText(saved.statsUrl)) {
    return { holdsGpu: { how: 'comfyui', url: saved.statsUrl } };
  }
  return {};
};

// What PyTorch holds in ComfyUI with no model loaded (1.1 GB seen,
// 2026-12-04), and a little over: more than this is models.
const COMFY_EMPTY_BYTES = 2 * 1024 ** 3;

/**
 * What a GPU engine holds on the card, in words, from its check's answer;
 * undefined when nothing (or no answer).
 */
export const heldOnGpu = (how: GpuCheck['how'], answer: unknown) => {
  if (how === 'basalt-models') {
    const models =
      isObject(answer) && Array.isArray(answer.data) ? answer.data : [];
    // `flatMap`: each model gives a list (empty, or its id), and the lists
    // are joined into one.
    const held = models.flatMap((model: unknown) => {
      if (!isObject(model) || !isText(model.id) || !isObject(model.status)) {
        return [];
      }
      const { value } = model.status;
      return value === 'loaded'
        ? [model.id]
        : value === 'loading'
          ? [`${model.id} (loading)`]
          : [];
    });
    return held.length > 0 ? held.join(', ') : undefined;
  }
  const device =
    isObject(answer) && Array.isArray(answer.devices)
      ? answer.devices[0]
      : undefined;
  const bytes = isObject(device) ? device.torch_vram_total : undefined;
  return typeof bytes === 'number' && bytes > COMFY_EMPTY_BYTES
    ? `models, ${(bytes / 1024 ** 3).toFixed(1)} GB`
    : undefined;
};

/** What Iris takes from the stack file. */
export interface StackRead {
  /** Its engines and apps, as app shortcuts, engines first, in its order. */
  shortcuts: Shortcut[];
  engines: StackEngine[];
  /** A line for each entry it can't use: which one, and why. */
  unusable: string[];
}

/** No stack file (none named, or none there): nothing from it. */
export const NO_STACK: StackRead = { shortcuts: [], engines: [], unusable: [] };

// An engine's busy check, if it has one Iris knows how to ask.
const busyOf = (saved: unknown): { busy?: BusyCheck } =>
  isObject(saved) &&
  BUSY_HOWS.includes(saved.how as BusyCheck['how']) &&
  isText(saved.url)
    ? { busy: { how: saved.how as BusyCheck['how'], url: saved.url } }
    : {};

/**
 * Whether an engine is working, from its busy address's answer: Basalt's
 * `/status` (busy, or something queued), llama.cpp's `/slots` (a slot
 * processing), ComfyUI's `/queue` (a job running or waiting).
 */
export const isWorking = (how: BusyCheck['how'], answer: unknown) => {
  // Only an explicit idle reply makes it safe to stop an engine.
  switch (how) {
    case 'basalt-status':
      if (!isObject(answer)) return;
      if (
        answer.busy === true ||
        (typeof answer.queued === 'number' && answer.queued > 0)
      )
        return true;
      return answer.busy === false && answer.queued === 0 ? false : undefined;
    case 'llama-slots':
      if (!Array.isArray(answer) || !answer.length) return;
      if (answer.some((slot) => isObject(slot) && slot.is_processing === true))
        return true;
      return answer.every(
        (slot) => isObject(slot) && slot.is_processing === false,
      )
        ? false
        : undefined;
    case 'comfyui-queue':
      if (!isObject(answer)) return;
      const queues = [answer.queue_running, answer.queue_pending];
      if (queues.some((q) => Array.isArray(q) && q.length > 0)) return true;
      return queues.every(Array.isArray) ? false : undefined;
  }
};

// One entry as an app shortcut, or (as text) why it can't be one. An icon
// named by a relative path is in the stack's own folder (`icons/`).
const shortcutOf = (
  entry: Record<string, unknown>,
  stackFolder: string,
): Shortcut | string => {
  const { id, name, folder, start, stop, icon, running, health } = entry;
  if (!isText(id)) return 'no id';
  if (!isText(name)) return 'no name';
  if (!isText(folder)) return 'no folder';
  if (!isText(start)) return 'no start command';
  const processes =
    isObject(running) && isText(running.processes) ? running.processes : folder;
  return {
    id,
    name,
    folder,
    kind: 'app',
    open: start,
    ...(isText(stop) && { close: stop }),
    processes,
    ...(isObject(health) && isText(health.url) && { health: health.url }),
    ...(isText(icon) && { icon: path.resolve(stackFolder, icon) }),
  };
};

/**
 * The stack file's engines and apps. A missing file gives none; one caught
 * mid-write, or not a stack file, gives undefined (keep the last read).
 * A planned entry, and a front end that isn't an app (an agent, a page),
 * is no shortcut and no problem either.
 */
export const readStack = (file: string): StackRead | undefined => {
  if (!fs.existsSync(file)) {
    return NO_STACK;
  }
  const saved = readSavedIfWhole(file);
  if (!saved) {
    return undefined;
  }
  const entries = [
    ...(Array.isArray(saved.engines) ? saved.engines : []),
    ...(Array.isArray(saved.frontEnds)
      ? saved.frontEnds.filter(
          (each: unknown) => isObject(each) && each.kind === 'app',
        )
      : []),
  ];
  const engineCount = Array.isArray(saved.engines) ? saved.engines.length : 0;
  const read: StackRead = { shortcuts: [], engines: [], unusable: [] };
  entries.forEach((entry: unknown, index) => {
    if (!isObject(entry) || entry.planned === true) {
      return;
    }
    const made = shortcutOf(entry, path.dirname(file));
    if (typeof made === 'string') {
      const which = isText(entry.id) ? `"${entry.id}"` : `${index + 1}`;
      read.unusable.push(`entry ${which} can't be used: ${made}`);
    } else if (read.shortcuts.some(({ id }) => id === made.id)) {
      read.unusable.push(
        `entry "${made.id}" has the same id as an earlier one`,
      );
    } else {
      read.shortcuts.push(made);
      if (index < engineCount && made.kind === 'app') {
        read.engines.push({
          shortcut: made,
          device: entry.device === 'cpu' ? 'cpu' : 'gpu',
          ...busyOf(entry.busy),
          ...gpuCheckOf(entry.holdsGpu),
        });
      }
    }
  });
  return read;
};

/**
 * The user's shortcut list: its own shortcuts, with each stack entry it
 * names put at its place (`places`). Only what the list names is shown
 * (the user's rule, 2026-12-05): a stack entry nobody named is no shortcut,
 * and a place naming an entry the stack file hasn't (see `missingFrom`)
 * shows nothing.
 */
export const withStack = (
  handWritten: readonly Shortcut[],
  places: readonly StackPlace[],
  stack: StackRead,
): Shortcut[] => {
  const byId = new Map(stack.shortcuts.map((each) => [each.id, each]));
  // The stack's shortcuts that go just before the list's own shortcut
  // number `at` (or, for `at` past the last, at the end).
  const before = (at: number) =>
    places.flatMap((place) => {
      const found = place.at === at ? byId.get(place.id) : undefined;
      return found ? [found] : [];
    });
  return [
    ...handWritten.flatMap((each, at) => [...before(at), each]),
    ...before(handWritten.length),
  ];
};

/**
 * A line for each place naming an entry the stack file hasn't (or can't
 * use), for the user to see why a shortcut isn't shown.
 */
export const missingFrom = (
  places: readonly StackPlace[],
  stack: StackRead,
): string[] =>
  places
    .filter(({ id }) => !stack.shortcuts.some((each) => each.id === id))
    .map(
      ({ id }) =>
        `shortcut "${id}" can't be shown: the AI stack file has no entry with that id that Iris can use`,
    );
