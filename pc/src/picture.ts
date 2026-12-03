// The picture: the LG's screen and the PC's sound, sent to the phone app by
// WebRTC (ADR 0002). The PC app's server owns the `/picture` WebSocket and
// the one viewer on it; the picture sender (picture-sender.ts, a hidden
// window) captures and sends. This file is what the two agree on, so the
// server's tests can stand a fake sender in for the real one.
import type { PictureFromPc, PictureFromPhone, View } from './contract';
import { VIEWS } from './contract';

/** What sends the picture: the real one captures the LG; tests' only record. */
export interface PictureSender {
  /**
   * A viewer has joined (a newer one replacing any other): make it a fresh
   * offer, and from now on hand everything for the viewer to `toViewer`.
   */
  start(toViewer: (message: PictureFromPc) => void): void;
  /** A message from the viewer: its answer, a candidate, or a view. */
  fromViewer(message: PictureFromPhone): void;
  /** The viewer has gone: stop capturing and sending. */
  stop(): void;
}

/**
 * The message in a viewer's WebSocket text, or undefined if it isn't one
 * this version knows. Only the message's own fields are kept.
 */
export const pictureMessageIn = (
  text: string,
): PictureFromPhone | undefined => {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }
  const { type, sdp, candidate, sdpMid, sdpMLineIndex, view } = body as Record<
    string,
    unknown
  >;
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
  // `view as View`: the list holds only views, so TypeScript wants the
  // unknown value called one before asking whether it's in the list.
  if (type === 'view' && VIEWS.includes(view as View)) {
    return { type, view: view as View };
  }
  return undefined;
};
