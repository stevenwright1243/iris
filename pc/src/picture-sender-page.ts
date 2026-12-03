// The picture sender's page, in a hidden window (picture-sender.ts opens it
// while a viewer is on `/picture`). It captures the LG at full size with
// the PC's sound, cuts each frame down to the view the viewer asked for,
// and sends both by WebRTC. Its set-up messages go to and from the viewer
// through the main process (`window.picture`, from picture-preload.ts).
// Moved from the picture trial (trials/webrtc-picture/sender.html), which
// the user tried from the phone; the research note
// (research/own-picture-pipeline.md) says why each setting is what it is.
import type { View } from './contract';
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

// Each view as fractions of the LG (as Hermit Purple keeps them), and how
// much it's scaled down to send: the whole LG at half size, a quarter at
// full size. `Record<View, ...>`: one entry for every view, no more.
const VIEW_RECTS: Record<
  View,
  { x: number; y: number; w: number; h: number; scale: number }
> = {
  whole: { x: 0, y: 0, w: 1, h: 1, scale: 2 },
  q1: { x: 0, y: 0, w: 0.5, h: 0.5, scale: 1 },
  q2: { x: 0.5, y: 0, w: 0.5, h: 0.5, scale: 1 },
  q3: { x: 0, y: 0.5, w: 0.5, h: 0.5, scale: 1 },
  q4: { x: 0.5, y: 0.5, w: 0.5, h: 0.5, scale: 1 },
};
let view = VIEW_RECTS.q1;

// An even number of pixels: video sizes and places must be even.
const even = (n: number) => Math.floor(n / 2) * 2;
const rectOfView = () => ({
  x: even(view.x * LG.width),
  y: even(view.y * LG.height),
  width: even(view.w * LG.width),
  height: even(view.h * LG.height),
});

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
  // VideoFrame showing only `visibleRect` of the old one.
  const processor = new MediaStreamTrackProcessor({ track });
  const generator = new MediaStreamTrackGenerator({ kind: 'video' });
  const crop = new TransformStream<VideoFrame, VideoFrame>({
    transform(frame, controller) {
      try {
        controller.enqueue(
          new VideoFrame(frame, { visibleRect: rectOfView() }),
        );
      } finally {
        frame.close();
      }
    },
  });
  // `void`: the frames flow for as long as the window lives.
  void processor.readable.pipeThrough(crop).pipeTo(generator.writable);
  generator.contentHint = 'detail';
  picture = generator;
};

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

// The view's scale, and the limits Chromium would otherwise set low: up to
// 20 Mbps (2.5 by default) and 60 fps, keeping sharpness over frame rate.
const applyView = async () => {
  const parameters = videoSender?.getParameters();
  const encoding = parameters?.encodings[0];
  if (!videoSender || !parameters || !encoding) return;
  encoding.scaleResolutionDownBy = view.scale;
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
  await applyView();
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
    view = VIEW_RECTS[message.view];
    await applyView();
    console.log(`view: ${message.view}`);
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
