// Asking Claude one question (part of the real Windows port): through Claude
// Code's command on this PC, signed in as the user, so it's their own
// subscription that answers (the user's choice, 2026-12-05). Used to pick
// which T3 Code threads to ask to pause before a graceful Stop AI
// (`pause-threads.ts`).
//
// It runs with nothing but the question: its small model, no tools, no MCP
// servers, none of the user's settings, hooks or CLAUDE.md, no saved
// session, in an empty folder of its own. About 3 seconds, and next to
// nothing of the plan (tried against Claude Code 2.1.310, 2026-12-05).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { WindowsPort } from './windows-port';

// How long Claude may take: it answers in about 3 seconds, so much longer
// means it's stuck (signed out and asking, or no internet).
const ANSWER_MS = 30_000;

// Where Claude Code's installer puts its command.
const CLAUDE = path.join(os.homedir(), '.local', 'bin', 'claude.exe');

const ARGUMENTS = [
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
];

/**
 * The Claude part of the real Windows port. `command` is Claude Code's
 * program, and `first` what it's given before the rest (the tests run a
 * made-up one: Node, with a script).
 */
export const claudeCheck = (
  command = CLAUDE,
  first: readonly string[] = [],
): Pick<WindowsPort, 'askClaude'> => ({
  askClaude: (prompt) =>
    new Promise<string | undefined>((resolve) => {
      if (!fs.existsSync(command)) {
        resolve(undefined);
        return;
      }
      // An empty folder of its own, so no project's CLAUDE.md is read;
      // taken away after.
      let folder: string | undefined;
      const tidy = () => {
        if (folder) {
          fs.rm(folder, { recursive: true, force: true }, () => {});
        }
      };
      try {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-claude-'));
        const child = execFile(
          command,
          [...first, ...ARGUMENTS],
          { cwd: folder, windowsHide: true, timeout: ANSWER_MS },
          (error, stdout) => {
            tidy();
            if (error) {
              resolve(undefined);
              return;
            }
            // Its JSON has the answer's text as `result`.
            try {
              const said = JSON.parse(stdout) as {
                result?: unknown;
                is_error?: unknown;
              };
              resolve(
                typeof said.result === 'string' && said.is_error !== true
                  ? said.result
                  : undefined,
              );
            } catch {
              resolve(undefined);
            }
          },
        );
        // The question goes in as its input (`stdin`), not on the command
        // line, where its quotes and line breaks would need escaping.
        child.stdin?.end(prompt);
      } catch {
        // It couldn't even be started.
        tidy();
        resolve(undefined);
      }
    }),
});
