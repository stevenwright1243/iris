// The picture sender's page, in a hidden window (picture-sender.ts opens it
// while a viewer is on `/picture`). It captures the LG at full size with
// the PC's sound, cuts each frame down to the view the viewer asked for,
// and sends both by WebRTC. Its set-up messages go to and from the viewer
// through the main process (`window.picture`, from picture-preload.ts).
// Moved from the picture trial (trials/webrtc-picture/sender.html), which
// the user tried from the phone; the research note
// (research/own-picture-pipeline.md) says why each setting is what it is.
import { pictureFailed } from './contract';
import type { PictureBridge, ToPicturePage } from './picture-bridge';

// `declare global`: tells TypeScript what the preload adds to `window`.
declare global {
  interface Window {
    picture: PictureBridge;
  }
}

// Chromium's "breakout box": a track's frames as a stream, and a stream of
// frames back into a track. TypeScript's own list of web APIs lacks them,
// so here's the little of them this page uses.
declare class MediaStreamTrackProcessor {
  constructor(init: { track: MediaStreamTrack });
  readable: ReadableStream<VideoFrame>;
}
declare class MediaStreamTrackGenerator extends MediaStreamTrack {
  constructor(init: { kind: 'video' });
  writable: WritableStream<VideoFrame>;
}

// The LG's size in real pixels, and its capture id, from main.
const params = new URLSearchParams(location.search);
const LG = {
  width: Number(params.get('width')),
  height: Number(params.get('height')),
};

// The view: the part of the LG shown, as fractions of it (as Hermit Purple
// keeps them), the top-left quarter until the viewer asks for another.
let view = { x: 0, y: 0, width: 0.5, height: 0.5 };

// An even number of pixels: video sizes and places must be even.
const even = (n: number) => Math.floor(n / 2) * 2;
// The view in the LG's real pixels, kept inside the frame.
const rectOfView = () => {
  const width = Math.max(2, even(view.width * LG.width));
  const height = Math.max(2, even(view.height * LG.height));
  return {
    x: Math.min(even(view.x * LG.width), LG.width - width),
    y: Math.min(even(view.y * LG.height), LG.height - height),
    width,
    height,
  };
};
// Every view is sent at one size, half the LG's: the whole LG scaled down,
// a quarter at its own size, closer views scaled up. A size that changed
// with the zoom made the encoder and the phone's decoder start afresh at
// each step: a pinch sent 40 key frames in 25 s, and the phone's delay rose
// from 54 ms to over 500 (the user's try, 2026-12-03). The scaling is the
// frame's display size, which Chromium applies on the way to the encoder.
const SENT = { width: even(LG.width / 2), height: even(LG.height / 2) };

// The picture, cut to the view, and the PC's sound (none if Windows offers
// none), once capturing.
let picture: MediaStreamTrack | undefined;
let sound: MediaStreamTrack | undefined;

// Captures the LG and everything Windows plays (its "loopback"; Chromium
// takes desktop sound only beside a desktop picture), with voice
// processing (echo cancellation and the like) off. The `mandatory` form is
// Chromium's own for a desktop capture id, which the typed form lacks;
// `as MediaStreamConstraints` lets it through.
const capture = async () => {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: 'desktop',
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    },
    video: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: params.get('source'),
        // At full size and up to 60 fps: Chromium's defaults are smaller
        // and 30.
        minWidth: LG.width,
        maxWidth: LG.width,
        minHeight: LG.height,
        maxHeight: LG.height,
        minFrameRate: 30,
        maxFrameRate: 60,
      },
    },
  } as MediaStreamConstraints);
  // `!`: a desktop capture always has its picture.
  const track = stream.getVideoTracks()[0]!;
  console.log(`capturing ${JSON.stringify(track.getSettings())}`);
  sound = stream.getAudioTracks()[0];
  console.log(sound ? 'with the PC sound' : 'with no sound offered');
  // Each frame cut down to the view without copying its pixels: a new
  // VideoFrame showing only `visibleRect` of the old one. The latest
  // captured frame is kept, so a new view can be sent at once, cut from it
  // (`resend`): Windows hands over a new frame only when something on the
  // LG changes, so on a still screen a new view would otherwise wait for
  // the next change.
  const processor = new MediaStreamTrackProcessor({ track });
  const generator = new MediaStreamTrackGenerator({ kind: 'video' });
  let latest: VideoFrame | undefined;
  // Each frame sent must be later than the last (in microseconds).
  let lastSent = 0;
  const cut = (frame: VideoFrame, timestamp: number) => {
    lastSent = timestamp;
    return new VideoFrame(frame, {
      visibleRect: rectOfView(),
      displayWidth: SENT.width,
      displayHeight: SENT.height,
      timestamp,
    });
  };
  const crop = new TransformStream<VideoFrame, VideoFrame>({
    start(controller) {
      resend = () => {
        if (latest) {
          controller.enqueue(cut(latest, lastSent + 1));
          resent++;
        }
      };
    },
    transform(frame, controller) {
      captured++;
      const at = performance.now();
      if (lastCaptured) longestGap = Math.max(longestGap, at - lastCaptured);
      lastCaptured = at;
      latest?.close();
      latest = frame;
      controller.enqueue(cut(frame, Math.max(frame.timestamp, lastSent + 1)));
    },
  });
  // `void`: the frames flow for as long as the window lives.
  void processor.readable.pipeThrough(crop).pipeTo(generator.writable);
  generator.contentHint = 'detail';
  picture = generator;
};

// Sends the view now, cut from the latest frame (set once capturing).
let resend = () => {};

// How many frames Windows handed over, and how many were sent again for a
// new view, since the last count in the log.
let captured = 0;
let resent = 0;
let views = 0;
let logTick = 0;
// The longest wait between two frames from Windows, in milliseconds.
let longestGap = 0;
let lastCaptured = 0;

// H.264 first, its High profile before Main before the rest: Chromium skips
// NVIDIA's encoder for H.264's Constrained Baseline profile.
const codecOrder = () => {
  const codecs = RTCRtpSender.getCapabilities('video')?.codecs ?? [];
  const rank = (codec: RTCRtpCodec) => {
    if (codec.mimeType !== 'video/H264') return 9;
    const profile = /profile-level-id=(..)/.exec(codec.sdpFmtpLine ?? '')?.[1];
    return profile === '64' ? 0 : profile === '4d' ? 1 : 2;
  };
  return [...codecs].sort((a, b) => rank(a) - rank(b));
};

let connection: RTCPeerConnection | undefined;
let videoSender: RTCRtpSender | undefined;

// The sender's limits, which Chromium would otherwise set low: up to 20
// Mbps (2.5 by default) and 60 fps, at the frames' own size, keeping
// sharpness over frame rate.
const applyLimits = async () => {
  const parameters = videoSender?.getParameters();
  const encoding = parameters?.encodings[0];
  if (!videoSender || !parameters || !encoding) return;
  encoding.scaleResolutionDownBy = 1;
  encoding.maxBitrate = 20_000_000;
  encoding.maxFramerate = 60;
  parameters.degradationPreference = 'maintain-resolution';
  await videoSender.setParameters(parameters);
};

// A fresh call for a viewer that has just joined: the picture, and the
// sound in a stream of its own (audio and video in one stream are synced,
// which can hold the picture back).
const startCall = async () => {
  if (!picture) return;
  connection?.close();
  const call = new RTCPeerConnection();
  connection = call;
  const transceiver = call.addTransceiver(picture, {
    direction: 'sendonly',
    sendEncodings: [{ maxBitrate: 20_000_000, maxFramerate: 60 }],
  });
  transceiver.setCodecPreferences(codecOrder());
  videoSender = transceiver.sender;
  if (sound) {
    call.addTransceiver(sound, {
      direction: 'sendonly',
      streams: [new MediaStream([sound])],
    });
  }
  call.onicecandidate = ({ candidate }) => {
    if (candidate && connection === call) {
      window.picture.send({
        type: 'candidate',
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid,
        sdpMLineIndex: candidate.sdpMLineIndex,
      });
    }
  };
  call.onconnectionstatechange = () =>
    console.log(`connection: ${call.connectionState}`);
  await call.setLocalDescription(await call.createOffer());
  window.picture.send({ type: 'offer', sdp: call.localDescription!.sdp });
  await applyLimits();
};

const onMessage = async (message: ToPicturePage) => {
  if (message.type === 'start') {
    await startCall();
  } else if (message.type === 'answer') {
    await connection?.setRemoteDescription({
      type: 'answer',
      sdp: message.sdp,
    });
  } else if (message.type === 'candidate') {
    await connection?.addIceCandidate(message);
  } else if (message.type === 'view') {
    const { x, y, width, height } = message;
    view = { x, y, width, height };
    views++;
    resend();
  }
};
window.picture.onMessage((message) => {
  onMessage(message).catch((error: unknown) =>
    console.log(`${message.type} went wrong: ${String(error)}`),
  );
});

// Once a second while connected: what the encoder is doing, for the phone
// app's readout. Its numbers are counts since the call began, so each
// second's are the difference from the last.
let last:
  | { at: number; frames: number; bytes: number; encodeSeconds: number }
  | undefined;
setInterval(async () => {
  if (connection?.connectionState !== 'connected') {
    last = undefined;
    return;
  }
  const stats = await connection.getStats();
  // `[...stats.values()]`: the report's entries as a plain list.
  const all = [...stats.values()] as Record<string, unknown>[];
  const out = all.find((s) => s.type === 'outbound-rtp' && s.kind === 'video');
  const soundOut = all.find(
    (s) => s.type === 'outbound-rtp' && s.kind === 'audio',
  );
  if (!out) return;
  const soundCodec = soundOut ? stats.get(String(soundOut.codecId)) : undefined;
  const now = {
    at: Number(out.timestamp),
    frames: Number(out.framesEncoded ?? 0),
    bytes: Number(out.bytesSent ?? 0),
    encodeSeconds: Number(out.totalEncodeTime ?? 0),
  };
  const prev = last;
  last = now;
  if (!prev) return;
  const seconds = (now.at - prev.at) / 1000;
  const frames = now.frames - prev.frames;
  const round = (n: number) => Math.round(n * 10) / 10;
  // Every 5 s, for the PC app's log: how often Windows hands over frames
  // (less often while the LG is still), how many were sent again for a new
  // view, and the encoder's frames and key frames.
  if (++logTick % 5 === 0) {
    console.log(
      `5 s: ${captured} captured (longest gap ${Math.round(longestGap)} ms), ${resent} resent for views, ${views} views, ${frames} encoded in the last second, ${String(out.keyFramesEncoded ?? '?')} key frames so far, ${out.frameWidth}x${out.frameHeight}`,
    );
    captured = 0;
    resent = 0;
    views = 0;
    longestGap = 0;
  }
  window.picture.send({
    type: 'senderStats',
    encoder: String(out.encoderImplementation ?? 'unknown'),
    width: Number(out.frameWidth ?? 0),
    height: Number(out.frameHeight ?? 0),
    fps: Math.round(frames / seconds),
    mbps: round(((now.bytes - prev.bytes) * 8) / seconds / 1e6),
    encodeMs: frames
      ? round(((now.encodeSeconds - prev.encodeSeconds) / frames) * 1000)
      : 0,
    limitedBy: String(out.qualityLimitationReason ?? 'none'),
    sound: !soundOut
      ? 'none'
      : /stereo=1/.test(String(soundCodec?.sdpFmtpLine ?? ''))
        ? 'stereo'
        : 'mono',
  });
}, 1000);

capture()
  .then(() => window.picture.send({ type: 'ready' }))
  .catch((error: unknown) => {
    console.log(`capture went wrong: ${String(error)}`);
    window.picture.send(
      pictureFailed(
        `Windows wouldn't let it capture the LG (${String(error)}).`,
      ),
    );
  });
