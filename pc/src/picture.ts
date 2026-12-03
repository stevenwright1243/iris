// The picture: the LG's screen and the PC's sound, sent to the phone app by
// WebRTC (ADR 0002). The PC app's server owns the `/picture` WebSocket and
// the one viewer on it; the picture sender (picture-sender.ts, a hidden
// window) captures and sends. This file is what the two agree on, so the
// server's tests can stand a fake sender in for the real one.
import type {
  PictureFromPc,
  PictureFromPhone,
  PictureKeyName,
  PictureToSender,
} from './contract';
import { PICTURE_KEYS } from './contract';

/** What sends the picture: the real one captures the LG; tests' only record. */
export interface PictureSender {
  /**
   * A viewer has joined (a newer one replacing any other): make it a fresh
   * offer, and from now on hand everything for the viewer to `toViewer`.
   */
  start(toViewer: (message: PictureFromPc) => void): void;
  /** A message from the viewer: its answer, a candidate, or a view. */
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

// The smallest view: a sixteenth of the LG across (the zoom pad goes to an
// eighth). Give or take rounding at the LG's right and bottom edges.
const SMALLEST_VIEW = 1 / 16;
const NEARLY = 1e-9;
const isSpan = (start: unknown, size: unknown) =>
  isFraction(start) &&
  isFraction(size) &&
  size >= SMALLEST_VIEW &&
  start + size <= 1 + NEARLY;

/** Whether a viewer's message is for the picture sender, not a click or key. */
export const isForSender = (
  message: PictureFromPhone,
): message is PictureToSender =>
  message.type === 'answer' ||
  message.type === 'candidate' ||
  message.type === 'view';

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
  const {
    type,
    sdp,
    candidate,
    sdpMid,
    sdpMLineIndex,
    x,
    y,
    width,
    height,
    button,
    text,
    key,
    times,
    notches,
    stage,
    mode,
  } = body as Record<string, unknown>;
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
  // `as number`: `isSpan` has checked they're numbers.
  if (type === 'view' && isSpan(x, width) && isSpan(y, height)) {
    return {
      type,
      x: x as number,
      y: y as number,
      width: width as number,
      height: height as number,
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
  return undefined;
};
