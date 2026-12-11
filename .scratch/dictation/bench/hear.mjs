// The dictation bench: has one speech model write down the bench's wavs
// (corpus.py), with Iris's own engine and settings (pc/src/speech-child.ts:
// the processor alone, 8 threads, the app's list of words).
//
//   node hear.mjs <model.gguf> <out.jsonl> [--wavs <folder>] [--cond <a,b>]
//     [--language en] [--style clean] [--manifest <file in the bench folder>]
//     [--sets <a,b>] [--no-words] [--threads 8] [--pad <ms>] [--limit <n>]
//
// A line per wav in <out.jsonl>: {name, text, ms}; the last line has the
// model's memory and load time. Carries on where it stopped.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const [model, out, ...rest] = process.argv.slice(2);
const option = (name, otherwise) => {
  const at = rest.indexOf(`--${name}`);
  return at < 0 ? otherwise : rest[at + 1];
};
const DATA = path.join(process.env.LOCALAPPDATA, 'Iris', 'bench');
const wavs = option('wavs', path.join(DATA, 'wav'));
const conds = option('cond')?.split(',');
const sets = option('sets')?.split(',');
const threads = Number(option('threads', 8));
const language = option('language');
const style = option('style');
const manifest = option('manifest', 'manifest.jsonl');
const pad = Math.round((Number(option('pad', 0)) / 1000) * 16_000);
const words = rest.includes('--no-words')
  ? []
  : [
      'Iris', 'Hermit Purple', 'T3 Code', 'Claude', 'Claude Code', 'Codex',
      'Tailscale', 'Basalt', 'ComfyUI', 'SillyTavern', 'OpenCode',
      'TypeScript', 'Kotlin', 'GitHub', 'qBittorrent', 'Crunchyroll',
      'AudioRelay', 'Wispr Flow',
    ];

const samplesOf = (file) => {
  const bytes = fs.readFileSync(file);
  const at = bytes.indexOf('data', 12) + 8;
  const n = Math.floor((bytes.length - at) / 2);
  const samples = new Float32Array(n + 2 * pad);
  for (let i = 0; i < n; i++) {
    samples[pad + i] = bytes.readInt16LE(at + 2 * i) / 32_768;
  }
  return samples;
};

const pc = path.resolve(import.meta.dirname, '../../../pc');
const found = createRequire(path.join(pc, 'package.json')).resolve.paths('x')[0];
const { TranscribeModel } = await import(
  pathToFileURL(path.join(found, 'transcribe-cpp/dist/index.js')).href
);
const began = performance.now();
const loaded = await TranscribeModel.load(model, { backend: 'cpu' });
const session = loaded.createSession({ nThreads: threads });
const loadMs = performance.now() - began;
const knows = loaded.supports('vocabulary');
console.log(`${path.basename(model)}: loaded in ${loadMs.toFixed(0)} ms, takes words: ${knows}`);

const done = new Set();
if (fs.existsSync(out)) {
  for (const line of fs.readFileSync(out, 'utf8').split('\n')) {
    if (line) done.add(JSON.parse(line).name);
  }
}
const asked = fs
  .readFileSync(path.join(DATA, manifest), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))
  .filter((each) => !conds || conds.includes(each.cond))
  .filter((each) => !sets || sets.includes(each.set))
  .filter((each) => !done.has(each.name))
  .slice(0, Number(option('limit', Infinity)));
let heard = 0;
let failed = 0;
let secs = 0;
let spent = 0;
for (const each of asked) {
  const file = path.join(wavs, `${each.name}.wav`);
  if (!fs.existsSync(file)) continue;
  const samples = samplesOf(file);
  const from = performance.now();
  let text = '';
  let problem;
  try {
    ({ text } = await session.run(samples, {
      ...(knows && { vocabulary: words }),
      ...(language && { language }),
      ...(style && { transcriptStyle: style }),
    }));
  } catch (error) {
    problem = String(error.message ?? error);
    text = error.partialResult?.text ?? '';
    if (++failed > 20) throw error;
  }
  const ms = performance.now() - from;
  secs += samples.length / 16_000;
  spent += ms / 1000;
  fs.appendFileSync(out, `${JSON.stringify({ name: each.name, text, ms: Math.round(ms), ...(problem && { problem }) })}\n`);
  if (++heard % 100 === 0) {
    console.log(`${heard} of ${asked.length}, ${(secs / spent).toFixed(0)}x real time`);
  }
}
const memory = {
  name: '_memory',
  model: path.basename(model),
  loadMs: Math.round(loadMs),
  peakMB: Math.round(process.resourceUsage().maxRSS / 1024),
  rssMB: Math.round(process.memoryUsage().rss / 1e6),
  realTime: Math.round(secs / spent),
  knows,
};
if (heard) fs.appendFileSync(out, `${JSON.stringify(memory)}\n`);
console.log(`Finished: ${heard} heard, ${JSON.stringify(memory)}`);
process.exit(0);
