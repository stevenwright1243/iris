// hear.mjs, for stage 2's "pick by the model's confidence": each wav of a
// folder, with how sure the model was of its answer (the mean of the log of
// its tokens' `p`) and of the least sure tenth of it.
//
//   node m-hear-p.mjs <model.gguf> <out.jsonl> <folder of wavs> [<only those also in this folder>]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const [model, out, wavs, also] = process.argv.slice(2);
const words = [
  'Iris', 'Hermit Purple', 'T3 Code', 'Claude', 'Claude Code', 'Codex',
  'Tailscale', 'Basalt', 'ComfyUI', 'SillyTavern', 'OpenCode', 'TypeScript',
  'Kotlin', 'GitHub', 'qBittorrent', 'Crunchyroll', 'AudioRelay', 'Wispr Flow',
];
const samplesOf = (file) => {
  const bytes = fs.readFileSync(file);
  const at = bytes.indexOf('data', 12) + 8;
  const n = Math.floor((bytes.length - at) / 2);
  return Float32Array.from({ length: n }, (_, i) => bytes.readInt16LE(at + 2 * i) / 32_768);
};
const pc = path.resolve(import.meta.dirname, '../../../pc');
const found = createRequire(path.join(pc, 'package.json')).resolve.paths('x')[0];
const { TranscribeModel } = await import(
  pathToFileURL(path.join(found, 'transcribe-cpp/dist/index.js')).href
);
const loaded = await TranscribeModel.load(model, { backend: 'cpu' });
const session = loaded.createSession({ nThreads: 8 });
fs.writeFileSync(out, '');
let n = 0;
for (const name of fs.readdirSync(wavs)) {
  if (!name.endsWith('.wav') || (also && !fs.existsSync(path.join(also, name)))) continue;
  const heard = await session.run(samplesOf(path.join(wavs, name)), { vocabulary: words, timestamps: 'token' });
  const logs = heard.tokens.map((t) => Math.log(Math.max(t.p, 1e-6))).sort((a, b) => a - b);
  const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
  fs.appendFileSync(
    out,
    `${JSON.stringify({ name: name.slice(0, -4), text: heard.text, sure: mean(logs), least: mean(logs.slice(0, Math.max(1, logs.length / 10))), tokens: logs.length })}\n`,
  );
  if (++n % 100 === 0) console.log(n);
}
console.log(`Finished: ${n}`);
process.exit(0);
