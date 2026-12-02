# Iris

The planning doc is [getting-started.md](getting-started.md). Read its Status section first.

## The PC app: `pc/`

Electron Forge + Vite + TypeScript, set up like Hermit Purple's (`C:\AI\hermit-purple`). Run these in `pc/`:

- `npm start`: run the PC app in development. For a run made by an agent, set `IRIS_DATA_DIR` to a new empty folder in the scratchpad first, and delete it after.
- Checks: `npm run typecheck` (`tsc --noEmit`), `npm run lint` (oxlint, then an oxfmt format check; `npm run lint:fix` fixes both), `npm test` (Vitest, once).

Data: `Documents\Apps\Iris` (`pc/src/app-data.ts`, the `app-data-safety` way). `IRIS_DATA_DIR` points a run elsewhere; every test gets a fresh temporary folder through it (`pc/src/test-data-folder.ts`).

## Git workflow

Follows the user's git workflow in ~/.claude/CLAUDE.md. The checks are the PC app's three above; the Check workflow (`.github/workflows/check.yml`) runs them on a Windows runner after each push.

## Agent skills

### Issue tracker

Issues are local markdown files under `.scratch/<feature>/` in this repo. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default role names (needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix), recorded on a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
