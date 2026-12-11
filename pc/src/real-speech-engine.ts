// The real speech engine: speech-engine.ts's, with its child an Electron
// utility process (a Node program of its own, which Electron starts and ends
// with the app) running speech-child.ts on the speech model.
import { utilityProcess } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { createSpeechEngine, type SpeechEngine } from './speech-engine';

// Cohere's Transcribe 2, the best of 16 in noise, measured on this PC
// (.scratch/dictation/bench/results-models.md). Fetched by tools/get-speech-model.ps1; it can
// be fetched again, so it's not in the data folder.
const MODEL = path.join(
  process.env.LOCALAPPDATA ?? '',
  'Iris',
  'models',
  'cohere-transcribe-2.0-Q4_K_M.gguf',
);

/** Makes the real speech engine. Call after the app is ready. */
export const realSpeechEngine = (): SpeechEngine =>
  createSpeechEngine({
    startChild: () => {
      if (!fs.existsSync(MODEL)) {
        throw new Error(
          "The speech model isn't on the PC: run tools\\get-speech-model.ps1 there.",
        );
      }
      // Forge's Vite plugin builds it as `.cjs`, beside main.
      const child = utilityProcess.fork(
        path.join(__dirname, 'speech-child.cjs'),
        [MODEL],
        { serviceName: 'Iris speech engine' },
      );
      return {
        send: (message) => child.postMessage(message),
        onMessage: (listener) => child.on('message', listener),
        onExit: (listener) => child.on('exit', listener),
        kill: () => void child.kill(),
      };
    },
  });
