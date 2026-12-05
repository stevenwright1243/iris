// The AI stack file (part of Iris core): `C:\AI\ai-stack\stack.json`, the
// user's AI engines and front ends, each listed once, in a repo of its own
// that other projects read too (agreed 2026-12-04; .scratch/ai-stack/). Iris
// only reads it: each engine, and each front end that is an app with a start
// command, becomes an app shortcut on the phone.
import fs from 'node:fs';
import path from 'node:path';
import { readSavedIfWhole } from './app-data';
import { isObject, isText, type Shortcut } from './settings';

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

/** An engine (not a front end): what Stop AI stops. */
export interface StackEngine {
  /** Its app shortcut: how it's told running, and closed. */
  shortcut: Shortcut & { kind: 'app' };
  busy?: BusyCheck;
}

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
  switch (how) {
    case 'basalt-status':
      return (
        isObject(answer) &&
        (answer.busy === true ||
          (typeof answer.queued === 'number' && answer.queued > 0))
      );
    case 'llama-slots':
      return (
        Array.isArray(answer) &&
        answer.some((slot) => isObject(slot) && slot.is_processing === true)
      );
    case 'comfyui-queue':
      return (
        isObject(answer) &&
        [answer.queue_running, answer.queue_pending].some(
          (list) => Array.isArray(list) && list.length > 0,
        )
      );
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
        read.engines.push({ shortcut: made, ...busyOf(entry.busy) });
      }
    }
  });
  return read;
};

/**
 * The hand-written shortcuts with the stack's: a stack entry with the id of
 * a hand-written one takes its place; the others go after.
 */
export const withStack = (
  handWritten: readonly Shortcut[],
  stack: StackRead,
): Shortcut[] => {
  const byId = new Map(stack.shortcuts.map((each) => [each.id, each]));
  return [
    ...handWritten.map((each) => byId.get(each.id) ?? each),
    ...stack.shortcuts.filter(
      ({ id }) => !handWritten.some((each) => each.id === id),
    ),
  ];
};
