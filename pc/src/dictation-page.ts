// The dictation bar's page (dictation-bar.html): records Windows' default mic
// while the user dictates on the PC, handing the speech to the main process
// (pc-dictation.ts), and shows how it's going. The mic is open only
// meanwhile.
import type {
  BarLook,
  DictationBridge,
  ToDictationPage,
} from './dictation-bridge';
import { SAMPLE_RATE } from './speech-engine';
import { createVoiceBars } from './voice-bars';
import { drawVoice } from './voice-drawing';

declare global {
  interface Window {
    dictation: DictationBridge;
  }
}

// The mic goes on this long after the user lets go, so a last word still
// being said isn't cut off.
const LINGER_MS = 300;

// Speech goes to main a tenth of a second at a time.
const PIECE = SAMPLE_RATE / 10;

const bar = document.querySelector<HTMLElement>('#bar')!;
const canvas = document.querySelector<HTMLCanvasElement>('#levels')!;
const words = document.querySelector<HTMLElement>('#words')!;

// --- What it shows ---------------------------------------------------------

// The voice bars' pitch bands: where each starts and the last ends, in Hz.
const BAND_EDGES = [100, 180, 280, 430, 660, 1000, 1500, 2250, 3300, 5000];

// The longest a frame counts as having taken, in seconds: after a pause the
// bars go on from where they were.
const LONGEST_FRAME = 0.05;

let look: BarLook['look'] = 'none';
let bars = createVoiceBars();
// Tells the mic's pitches apart, while it's open.
let analyser: AnalyserNode | undefined;
let lastFrame: number | undefined;

const pen = canvas.getContext('2d')!;

// How loud each band of the mic's sound is now, 0 to 1.
const bandsNow = () => {
  if (!analyser) {
    return [];
  }
  const spectrum = new Float32Array(analyser.frequencyBinCount);
  // In decibels, one number for every `hz` of pitch.
  analyser.getFloatFrequencyData(spectrum);
  const hz = analyser.context.sampleRate / analyser.fftSize;
  return BAND_EDGES.slice(0, -1).map((from, b) => {
    const band = spectrum.subarray(
      Math.floor(from / hz),
      Math.ceil(BAND_EDGES[b + 1]! / hz),
    );
    return 10 ** (Math.max(...band) / 20);
  });
};

// Draws a frame of the bars, the pill glowing and swelling with them, and
// asks for the next while they're on show.
const frame = (time: number) => {
  const moving = look === 'listening' || look === 'working';
  if (!moving) {
    lastFrame = undefined;
    return;
  }
  const dt = Math.min(LONGEST_FRAME, (time - (lastFrame ?? time)) / 1000);
  lastFrame = time;
  if (look === 'working') {
    bars.work(dt);
  } else {
    bars.hear(bandsNow(), dt);
  }
  const live = look === 'working' || bar.classList.contains('open');
  drawVoice(pen, bars, canvas.width, canvas.height, live);
  bar.style.setProperty('--energy', bars.energy().toFixed(3));
  bar.style.setProperty('--turn', `${bars.turn().toFixed(3)}rad`);
  requestAnimationFrame(frame);
};

const show = (shown: BarLook) => {
  const was = look;
  look = shown.look;
  bar.dataset.look = look;
  words.textContent =
    shown.look === 'says'
      ? shown.text
      : shown.look === 'listening' && shown.handsFree
        ? 'Ctrl+Win: done. Esc: drop it.'
        : '';
  if (look === 'listening' && was !== 'listening') {
    bars = createVoiceBars();
    // As sharp as the screen it's on is.
    canvas.width = canvas.clientWidth * window.devicePixelRatio;
    canvas.height = canvas.clientHeight * window.devicePixelRatio;
  }
  // Moving already: the frames go on by themselves.
  if (look !== was && was !== 'listening' && was !== 'working') {
    requestAnimationFrame(frame);
  }
};

// --- The mic -----------------------------------------------------------------

// The worklet: code the browser runs beside the sound, which only hands
// over each bit of it (128 samples).
const WORKLET = `
  registerProcessor('listener', class extends AudioWorkletProcessor {
    process([input]) {
      if (input[0]) this.port.postMessage(input[0].slice());
      return true;
    }
  });
`;

// The sound system, at the speech engine's rate (Chromium converts): made
// once, at the first dictation.
let context: Promise<AudioContext> | undefined;
const soundSystem = () =>
  (context ??= (async () => {
    const made = new AudioContext({ sampleRate: SAMPLE_RATE });
    const source = URL.createObjectURL(
      new Blob([WORKLET], { type: 'text/javascript' }),
    );
    await made.audioWorklet.addModule(source);
    return made;
  })());

// The dictation now, while there is one: `close` shuts its mic, which may
// not be open yet.
let now: { id: number; close: () => void; flush: () => void } | undefined;

const start = async (id: number) => {
  now?.close();
  let closed = false;
  let shut = () => {};
  let waiting = new Float32Array(PIECE);
  let filled = 0;
  const flush = () => {
    if (filled === 0) {
      return;
    }
    const piece = new Int16Array(filled);
    for (let i = 0; i < filled; i++) {
      const sample = Math.max(-1, Math.min(1, waiting[i]!));
      piece[i] = Math.round(sample * 32_767);
    }
    filled = 0;
    window.dictation.send({
      type: 'speech',
      id,
      pcm: new Uint8Array(piece.buffer),
    });
  };
  now = {
    id,
    flush,
    close: () => {
      closed = true;
      bar.classList.remove('open');
      shut();
    },
  };
  bar.classList.remove('open');
  try {
    // Plain sound, only made louder if it's quiet: the engine copes with
    // noise better than with what's left once it's filtered.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: true,
      },
    });
    const stopMic = () => stream.getTracks().forEach((track) => track.stop());
    shut = stopMic;
    if (closed) {
      stopMic();
      return;
    }
    const system = await soundSystem();
    await system.resume();
    const source = system.createMediaStreamSource(stream);
    const listener = new AudioWorkletNode(system, 'listener', {
      numberOfOutputs: 0,
    });
    // For the bars: a 30th of a second at a time, hardly smoothed, so
    // they're quick.
    const pitches = new AnalyserNode(system, {
      fftSize: 512,
      smoothingTimeConstant: 0.2,
    });
    shut = () => {
      listener.port.onmessage = null;
      if (analyser === pitches) {
        analyser = undefined;
      }
      source.disconnect();
      stopMic();
      void system.suspend();
    };
    if (closed) {
      shut();
      return;
    }
    listener.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (!bar.classList.contains('open')) {
        bar.classList.add('open');
        analyser = pitches;
        bars.burst();
      }
      for (const sample of data) {
        waiting[filled++] = sample;
        if (filled === PIECE) {
          flush();
        }
      }
    };
    source.connect(listener);
    source.connect(pitches);
  } catch (error) {
    if (!closed) {
      window.dictation.send({
        type: 'noMic',
        id,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
};

const take = (message: ToDictationPage) => {
  switch (message.type) {
    case 'show':
      show(message);
      break;
    case 'start':
      void start(message.id);
      break;
    case 'drop':
      if (now?.id === message.id) {
        now.close();
        now = undefined;
      }
      break;
    case 'stop': {
      const ending = now;
      if (ending?.id !== message.id) {
        break;
      }
      setTimeout(() => {
        ending.flush();
        ending.close();
        if (now === ending) {
          now = undefined;
        }
        window.dictation.send({ type: 'ended', id: message.id });
      }, LINGER_MS);
      break;
    }
  }
};

window.dictation.onMessage(take);
