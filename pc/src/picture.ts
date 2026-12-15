// The picture: the LG's screen and the PC's sound, sent to the phone app by
// WebRTC (ADR 0002). The PC app's server owns the `/picture` WebSocket and
// the one viewer on it; the picture sender (picture-sender.ts, a hidden
// window) captures and sends. This file is what the two agree on, so the
// server's tests can stand a fake sender in for the real one.
import { APP_CONTROL_READERS } from './apps/app-menus';
import type {
  PictureAppControl,
  PictureFromPc,
  PictureFromPhone,
  PictureKeyName,
  PictureToSender,
  ModifierName,
  ShortcutName,
} from './contract';
import {
  ACTIVE_MONITORS,
  MODIFIERS,
  PICTURE_KEYS,
  SHORTCUTS,
  type ActiveMonitor,
} from './contract';

/** What sends the picture: the real one captures the LG; tests' only record. */
export interface PictureSender {
  /**
   * A viewer has joined (a newer one replacing any other): make it a fresh
   * offer, and from now on hand everything for the viewer to `toViewer`.
   * `monitor`: the monitor to send, by Windows' device name (`\\.\DISPLAY2`,
   * the HP while it's the active monitor); the LG without it.
   */
  start(toViewer: (message: PictureFromPc) => void, monitor?: string): void;
  /** A message from the viewer: its answer or a candidate. */
  fromViewer(message: PictureToSender): void;
  /** The viewer has gone: stop capturing and sending. */
  stop(): void;
}

// The most presses of a key, and notches of the wheel, one message may ask
// for.
const MAX_PRESSES = 200;
const MAX_NOTCHES = 10;

// A number from 0 to 1. (`value is number`: once it says yes, TypeScript
// lets the value be used as a number.)
const isFraction = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 1;

/** Whether a viewer's message is for the picture sender, not a click or key. */
export const isForSender = (
  message: PictureFromPhone,
): message is PictureToSender =>
  message.type === 'answer' || message.type === 'candidate';

/**
 * Whether a viewer's message is one of the controls for the LG's apps: one
 * an app menu reads (apps/app-menus.ts).
 */
export const isAppControl = (
  message: PictureFromPhone,
): message is PictureAppControl =>
  Object.hasOwn(APP_CONTROL_READERS, message.type);

/**
 * The message in a viewer's WebSocket text, or undefined if it isn't one
 * this version knows. Only the message's own fields are kept.
 */
export const pictureMessageIn = (raw: string): PictureFromPhone | undefined => {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }
  const fields = body as Record<string, unknown>;
  const {
    type,
    sdp,
    candidate,
    sdpMid,
    sdpMLineIndex,
    x,
    y,
    button,
    text,
    key,
    times,
    notches,
    stage,
    mode,
    shortcut,
    modifier,
    held,
    on,
    monitor,
  } = fields;
  if (type === 'answer' && typeof sdp === 'string') {
    return { type, sdp };
  }
  if (
    type === 'candidate' &&
    typeof candidate === 'string' &&
    (sdpMid === null || typeof sdpMid === 'string') &&
    (sdpMLineIndex === null || Number.isInteger(sdpMLineIndex))
  ) {
    // `as`: the check above has made sure it's a whole number or null.
    return {
      type,
      candidate,
      sdpMid,
      sdpMLineIndex: sdpMLineIndex as number | null,
    };
  }
  if (
    type === 'click' &&
    isFraction(x) &&
    isFraction(y) &&
    (button === 'left' || button === 'right')
  ) {
    return { type, x, y, button };
  }
  if (type === 'hover' && isFraction(x) && isFraction(y)) {
    return { type, x, y };
  }
  if (type === 'parkCursor' || type === 'watchFocusedApp') {
    return { type };
  }
  if (type === 'text' && typeof text === 'string' && text !== '') {
    return { type, text };
  }
  if (
    type === 'key' &&
    PICTURE_KEYS.includes(key as PictureKeyName) &&
    Number.isInteger(times) &&
    (times as number) >= 1 &&
    (times as number) <= MAX_PRESSES
  ) {
    return { type, key: key as PictureKeyName, times: times as number };
  }
  if (
    type === 'scroll' &&
    isFraction(x) &&
    isFraction(y) &&
    Number.isInteger(notches) &&
    notches !== 0 &&
    Math.abs(notches as number) <= MAX_NOTCHES
  ) {
    return { type, x, y, notches: notches as number };
  }
  if (
    type === 'drag' &&
    (stage === 'start' || stage === 'move' || stage === 'end') &&
    isFraction(x) &&
    isFraction(y)
  ) {
    return { type, stage, x, y };
  }
  if (type === 'lgResolution' && (mode === '4k' || mode === '5k2k')) {
    return { type, mode };
  }
  if (type === 'mic' && typeof on === 'boolean') {
    return { type, on };
  }
  if (
    type === 'setActiveMonitor' &&
    ACTIVE_MONITORS.includes(monitor as ActiveMonitor)
  ) {
    return { type, monitor: monitor as ActiveMonitor };
  }
  if (type === 'shortcut' && SHORTCUTS.includes(shortcut as ShortcutName)) {
    return { type, shortcut: shortcut as ShortcutName };
  }
  if (type === 'modifier' && MODIFIERS.includes(modifier as ModifierName)) {
    return { type, modifier: modifier as ModifierName };
  }
  if (
    type === 'holdModifier' &&
    MODIFIERS.includes(modifier as ModifierName) &&
    typeof held === 'boolean'
  ) {
    return { type, modifier: modifier as ModifierName, held };
  }
  // The app menus' messages: each is read by its own menu's reader.
  if (typeof type === 'string' && Object.hasOwn(APP_CONTROL_READERS, type)) {
    return APP_CONTROL_READERS[type as PictureAppControl['type']](fields);
  }
  return undefined;
};
