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
import { createVoiceLevel, danceOf } from './voice-level';

declare global {
  interface Window {
    dictation: DictationBridge;
  }
}

// The mic goes on this long after the user lets go, so a last word still
// being said isn't cut off.
const LINGER_MS = 300;

// Speech goes to main a 25th of a second at a time: short, so the bars keep
// up with the voice.
const PIECE = SAMPLE_RATE / 25;

const BARS = 9;

const bar = document.querySelector<HTMLElement>('#bar')!;
const levels = document.querySelector<HTMLElement>('#levels')!;
const words = document.querySelector<HTMLElement>('#words')!;
const bars = Array.from({ length: BARS }, (_, n) => {
  const each = document.createElement('i');
  each.style.setProperty('--n', String(n));
  levels.append(each);
  return each;
});

// --- What it shows ---------------------------------------------------------

// The voice's level now (0 to 1).
let level = 0;

// The bars at the voice's level, the middle ones tallest, each dancing by
// itself; drawn every frame while it listens.
const dance = (time: number) => {
  if (bar.dataset.look !== 'listening') {
    return;
  }
  bars.forEach((each, n) => {
    const middle = 1 - Math.abs(n - (BARS - 1) / 2) / BARS;
    each.style.height = `${4 + level * 16 * middle * danceOf(n, time / 1000)}px`;
  });
  requestAnimationFrame(dance);
};

const show = (shown: BarLook) => {
  const was = bar.dataset.look;
  bar.dataset.look = shown.look;
  if (shown.look === 'listening' && was !== 'listening') {
    level = 0;
    requestAnimationFrame(dance);
  }
  words.textContent =
    shown.look === 'says'
      ? shown.text
      : shown.look === 'listening' && shown.handsFree
        ? 'Ctrl+Win when you’re done, Esc to drop it'
        : '';
  if (shown.look !== 'listening') {
    for (const each of bars) {
      each.style.height = '';
    }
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
  const levelOf = createVoiceLevel();
  const flush = () => {
    if (filled === 0) {
      return;
    }
    const piece = new Int16Array(filled);
    let sum = 0;
    for (let i = 0; i < filled; i++) {
      const sample = Math.max(-1, Math.min(1, waiting[i]!));
      sum += sample * sample;
      piece[i] = Math.round(sample * 32_767);
    }
    level = levelOf(Math.sqrt(sum / filled), filled / SAMPLE_RATE);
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
    shut = () => {
      listener.port.onmessage = null;
      source.disconnect();
      stopMic();
      void system.suspend();
    };
    if (closed) {
      shut();
      return;
    }
    listener.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      bar.classList.add('open');
      for (const sample of data) {
        waiting[filled++] = sample;
        if (filled === PIECE) {
          flush();
        }
      }
    };
    source.connect(listener);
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
