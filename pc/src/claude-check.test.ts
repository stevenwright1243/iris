// Seam 2: the Claude part of the real Windows port, against a made-up
// Claude Code: a small script, run by Node, that notes how it was run and
// what it was asked, and prints an answer as Claude Code does. The user's
// real Claude is never asked.
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { claudeCheck } from './claude-check';

let folder: string;
let script: string;

// The made-up Claude Code: writes what it was given, where it ran and its
// input to `ran.json` beside it, then prints `answer.txt`.
beforeEach(() => {
  // In this test's own temporary folder (test-data-folder.ts), so it's
  // deleted with it.
  folder = path.join(process.env.IRIS_DATA_DIR!, 'claude');
  fs.mkdirSync(folder, { recursive: true });
  script = path.join(folder, 'claude.cjs');
  fs.writeFileSync(
    script,
    [
      "const fs = require('node:fs');",
      "const path = require('node:path');",
      "let asked = '';",
      "process.stdin.on('data', (chunk) => (asked += chunk));",
      "process.stdin.on('end', () => {",
      '  fs.writeFileSync(',
      "    path.join(__dirname, 'ran.json'),",
      '    JSON.stringify({ given: process.argv.slice(2), ranIn: process.cwd(), asked }),',
      '  );',
      "  process.stdout.write(fs.readFileSync(path.join(__dirname, 'answer.txt'), 'utf8'));",
      '});',
    ].join('\n'),
  );
});

const answerWith = (answer: string) =>
  fs.writeFileSync(path.join(folder, 'answer.txt'), answer);
const ran = () =>
  JSON.parse(fs.readFileSync(path.join(folder, 'ran.json'), 'utf8')) as {
    given: string[];
    ranIn: string;
    asked: string;
  };
// Node runs the script: `process.execPath` is the Node running this test.
const claude = () => claudeCheck(process.execPath, [script]);

it('gives the question as input and hands back the answer’s text', async () => {
  answerWith(JSON.stringify({ result: '{"ask": []}', is_error: false }));
  const question = 'Which threads use "ComfyUI"?\nThread 1: rendering';
  expect(await claude().askClaude(question)).toBe('{"ask": []}');
  const { given, ranIn, asked } = ran();
  expect(asked).toBe(question);
  // Its small model, no tools, no MCP servers, none of the user's settings,
  // and no saved session.
  expect(given).toEqual([
    '-p',
    '--model',
    'haiku',
    '--output-format',
    'json',
    '--no-session-persistence',
    '--strict-mcp-config',
    '--tools',
    '',
    '--setting-sources',
    '',
    '--system-prompt',
    'You answer with JSON only.',
  ]);
  // In an empty folder of its own, taken away after.
  expect(path.basename(ranIn)).toMatch(/^iris-claude-/);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fs.existsSync(ranIn)).toBe(false);
});

it("gives none when it can't be had", async () => {
  // An error of Claude Code's own (signed out, say).
  answerWith(JSON.stringify({ result: 'Please log in.', is_error: true }));
  expect(await claude().askClaude('q')).toBeUndefined();
  // Something that isn't its JSON.
  answerWith('claude: command failed');
  expect(await claude().askClaude('q')).toBeUndefined();
  // No Claude Code on this PC.
  expect(
    await claudeCheck(path.join(folder, 'missing.exe')).askClaude('q'),
  ).toBeUndefined();
});
