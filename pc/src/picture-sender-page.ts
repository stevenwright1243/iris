// The picture sender's page, in a hidden window (picture-sender.ts opens it
// while a viewer is on `/picture`). It captures the LG at full size with
// the PC's sound and sends both by WebRTC, the whole LG at a steady 60
// frames a second (the phone app zooms it). Its set-up messages go to and
// from the viewer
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

// An even number of pixels: video sizes must be even.
const even = (n: number) => Math.floor(n / 2) * 2;

// The whole LG is sent, always at one size, and the phone app zooms and
// moves its view of it itself, as Hermit Purple's page did: so moving the
// view never waits on the network. (Cut to the view on the PC, each move
// went to the PC and back, and each new zoom changed the frame's size,
// making the encoder and the phone's decoder start afresh: a pinch sent 40
// key frames in 25 s and the phone's delay rose from 54 ms to over 500;
// the user's tries, 2026-12-03.) At most 4096 pixels across, the widest
// NVIDIA's H.264 encoder takes: a 4K LG goes at its own size, a 5K2K one
// scaled to 4096 x 1728. The scaling is the frame's display size, which
// Chromium applies on the way to the encoder.
const MOST_WIDTH = 4096;
const SENT =
  LG.width <= MOST_WIDTH
    ? { width: even(LG.width), height: even(LG.height) }
    : {
        width: MOST_WIDTH,
        height: even((LG.height * MOST_WIDTH) / LG.width),
      };

// Windows hands over a frame only when something on the LG changes; while
// it's still, the latest is sent again this often, so the phone's view of
// it moves smoothly (it can't keep a frame to draw again itself).
const REPEAT_MS = 1000 / 60;

// The picture and the PC's sound (none if Windows offers none), once
// capturing.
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
  // Each frame passed on at the size sent (a new VideoFrame over the same
  // pixels, no copy), timed by one clock so each is later than the last;
  // the latest is kept, to send again while the LG is still.
  const processor = new MediaStreamTrackProcessor({ track });
  const generator = new MediaStreamTrackGenerator({ kind: 'video' });
  let latest: VideoFrame | undefined;
  let lastSentAt = 0;
  const sized = (frame: VideoFrame) => {
    lastSentAt = performance.now();
    return new VideoFrame(frame, {
      displayWidth: SENT.width,
      displayHeight: SENT.height,
      // In microseconds.
      timestamp: Math.round(lastSentAt * 1000),
    });
  };
  const pass = new TransformStream<VideoFrame, VideoFrame>({
    start(controller) {
      setInterval(() => {
        if (latest && performance.now() - lastSentAt >= REPEAT_MS) {
          controller.enqueue(sized(latest));
          repeated++;
        }
      }, REPEAT_MS);
    },
    transform(frame, controller) {
      captured++;
      const at = performance.now();
      if (lastCaptured) longestGap = Math.max(longestGap, at - lastCaptured);
      lastCaptured = at;
      latest?.close();
      latest = frame;
      controller.enqueue(sized(frame));
    },
  });
  // `void`: the frames flow for as long as the window lives.
  void processor.readable.pipeThrough(pass).pipeTo(generator.writable);
  // 'motion': moving video, so the encoder keeps the frame rate up. (A
  // screen's usual 'detail' tells it a slideshow will do.)
  generator.contentHint = 'motion';
  picture = generator;
};

// The encoder's counts since the call began, at one look (see the stats
// below): its frames, bytes sent, seconds spent encoding and key frames;
// and the phone's asks for a key frame, its asks to resend lost packets,
// and the packets it lost.
interface Counts {
  at: number;
  frames: number;
  bytes: number;
  encodeSeconds: number;
  keyFrames: number;
  keyAsks: number;
  resends: number;
  lost: number;
}

// How many frames Windows handed over, and how many were sent again while
// the LG was still, since the last count in the log.
let captured = 0;
let repeated = 0;
let logTick = 0;
// What held the encoder back at each look since the last count in the log
// ('none', 'bandwidth', 'cpu'), and how many times.
let limits: Record<string, number> = {};
// The counts (since the call began) at the last count in the log.
let logged: Counts | undefined;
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

// The most data a second the picture may take: Moonlight's default for 4K
// at 60 fps. 20 Mbps (2026-12-03) made the encoder skip frames to keep
// under it. Where the network carries less (mobile data), WebRTC sends
// less by itself.
const MAX_BITRATE = 80_000_000;

// The sender's limits, which Chromium would otherwise set low: up to
// MAX_BITRATE (2.5 Mbps by default) and 60 fps, at the frames' own size,
// keeping sharpness over frame rate.
const applyLimits = async () => {
  const parameters = videoSender?.getParameters();
  const encoding = parameters?.encodings[0];
  if (!videoSender || !parameters || !encoding) return;
  encoding.scaleResolutionDownBy = 1;
  encoding.maxBitrate = MAX_BITRATE;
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
    sendEncodings: [{ maxBitrate: MAX_BITRATE, maxFramerate: 60 }],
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
let last: Counts | undefined;
setInterval(async () => {
  if (connection?.connectionState !== 'connected') {
    last = undefined;
    logged = undefined;
    limits = {};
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
  const limitedBy = String(out.qualityLimitationReason ?? 'none');
  limits[limitedBy] = (limits[limitedBy] ?? 0) + 1;
  const soundCodec = soundOut ? stats.get(String(soundOut.codecId)) : undefined;
  // What the phone reports back about the picture it gets.
  const back = all.find(
    (s) => s.type === 'remote-inbound-rtp' && s.kind === 'video',
  );
  const pair = all.find(
    (s) =>
      s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded',
  );
  const now: Counts = {
    at: Number(out.timestamp),
    frames: Number(out.framesEncoded ?? 0),
    bytes: Number(out.bytesSent ?? 0),
    encodeSeconds: Number(out.totalEncodeTime ?? 0),
    keyFrames: Number(out.keyFramesEncoded ?? 0),
    keyAsks: Number(out.pliCount ?? 0) + Number(out.firCount ?? 0),
    resends: Number(out.nackCount ?? 0),
    lost: Number(back?.packetsLost ?? 0),
  };
  const prev = last;
  last = now;
  if (!prev) return;
  const seconds = (now.at - prev.at) / 1000;
  const frames = now.frames - prev.frames;
  const round = (n: number) => Math.round(n * 10) / 10;
  // Every 5 s, for the PC app's log: how often Windows hands over frames
  // (less often while the LG is still) and how many were sent again
  // meanwhile; what the encoder made of them (frames a second, Mbps, ms a
  // frame, size) and what held it back at each look; and what the phone
  // reported: its asks for a key frame (after a loss or a decoder fault),
  // its asks for lost packets again, packets lost, and how much WebRTC
  // reckons the network carries.
  if (++logTick % 5 === 0) {
    const since = logged ?? prev;
    const span = (now.at - since.at) / 1000;
    const spanFrames = now.frames - since.frames;
    const held = Object.entries(limits)
      .map(([reason, count]) => `${reason} ${count}`)
      .join(', ');
    const carries = Number(pair?.availableOutgoingBitrate ?? 0) / 1e6;
    console.log(
      `5 s: ${captured} captured (longest gap ${Math.round(longestGap)} ms), ${repeated} repeated; ` +
        `encoded ${round(spanFrames / span)} fps, ${round(((now.bytes - since.bytes) * 8) / span / 1e6)} Mbps, ` +
        `${spanFrames ? round(((now.encodeSeconds - since.encodeSeconds) / spanFrames) * 1000) : 0} ms a frame, ${out.frameWidth}x${out.frameHeight}, held back by: ${held}; ` +
        `${now.keyFrames - since.keyFrames} key frames (phone asked ${now.keyAsks - since.keyAsks}), ` +
        `${now.resends - since.resends} resend asks, ${now.lost - since.lost} packets lost, network carries ${round(carries)} Mbps`,
    );
    captured = 0;
    repeated = 0;
    longestGap = 0;
    limits = {};
    logged = now;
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
    limitedBy,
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
