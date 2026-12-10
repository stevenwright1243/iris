// The speech engine's child process (an Electron utility process,
// speech-engine.ts): loads the speech model, named by its first argument, on
// the processor and answers each piece of speech with its text, one at a
// time. transcribe-cpp (the engine behind the Handy dictation app) isn't
// bundled: it carries native code, like koffi.
import type { FromSpeechChild, ToSpeechChild } from './speech-engine';

// Half the processor's 16 cores: more is hardly faster, and one thread per
// core slows down badly when the PC is busy.
const THREADS = 8;

// Electron gives the child its parent's port here; Node's own types don't
// know it.
const parent = (
  process as unknown as {
    parentPort: {
      on(
        event: 'message',
        listener: (event: { data: ToSpeechChild }) => void,
      ): void;
      postMessage(message: FromSpeechChild): void;
    };
  }
).parentPort;

// Once, at the start: the model takes about 0.4 s to load, while the user
// speaks. `import()`: the engine is an ES module and this file is built as a
// CommonJS one.
const loading = (async () => {
  const { TranscribeModel } = await import('transcribe-cpp');
  const model = await TranscribeModel.load(process.argv[2]!, {
    backend: 'cpu',
  });
  return model.createSession({ nThreads: THREADS });
})();
// A model that can't load is told to each piece of speech asked about (below).
loading.catch(() => {});

// 16-bit numbers to the fractions (-1 to 1) the engine takes.
const samplesOf = (pcm: Uint8Array) => {
  const count = Math.floor(pcm.byteLength / 2);
  const view = new DataView(pcm.buffer, pcm.byteOffset, count * 2);
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    samples[i] = view.getInt16(i * 2, true) / 32_768;
  }
  return samples;
};

const answer = async ({ id, pcm, words }: ToSpeechChild) => {
  try {
    const session = await loading;
    const { text } = await session.run(samplesOf(pcm), {
      vocabulary: [...words],
    });
    parent.postMessage({ id, text });
  } catch (error) {
    parent.postMessage({
      id,
      problem: `The speech engine failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    });
  }
};

// One after another: the engine takes one at a time.
let last: Promise<void> = Promise.resolve();
parent.on('message', ({ data }) => {
  last = last.then(() => answer(data));
});
