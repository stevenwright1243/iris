// The only bridge to Agent Routing. Use its lock, backup and revision checks.
// No shell, free-form flags, project overrides, prompts or service controls.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  AgentCommand,
  AgentProfile,
  AgentSettings,
  ErrorMessage,
} from './contract';

const router = 'C:\\AI\\agent-config\\routing.py';
const execute = promisify(execFile);
type Run = (args: string[]) => Promise<unknown>;
type Reply =
  | { ok: true; body: AgentSettings }
  | { ok: false; error: ErrorMessage };

const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const id = (v: unknown): v is string =>
  typeof v === 'string' && /^[\w][\w.@+:-]{0,199}$/.test(v);
const modelId = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[\w][\w .@+:/()-]{0,299}$/.test(v) &&
  !v.includes(':/');
const revisionOf = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);

export function agentCommandIn(body: unknown): AgentCommand | undefined {
  if (!record(body)) return;
  const { type, revision, role, choice, engine, model } = body;
  if (type === 'getAgentSettings') return { type };
  if (type !== 'setAgent' || !revisionOf(revision)) return;
  if (
    (role === 'reasoner' || role === 'worker') &&
    (choice === 'high' || choice === 'low' || choice === 'inherit')
  ) {
    return { type, revision, role, choice };
  }
  if (role !== 'local-ai') return;
  if (choice === 'unselect') return { type, revision, role, choice };
  if (choice === 'select' && id(engine) && modelId(model))
    return { type, revision, role, choice, engine, model };
}

class Conflict extends Error {}

export const runRouter: Run = async (args) => {
  const env = { ...process.env };
  // Every scratch app and test stays isolated even when the router is installed.
  if (env.IRIS_DATA_DIR !== undefined) {
    if (!path.isAbsolute(env.IRIS_DATA_DIR))
      throw new Error('Invalid scratch directory');
    env.AGENT_ROUTING_DATA_DIR = path.join(env.IRIS_DATA_DIR, 'agent-routing');
  }
  try {
    const { stdout } = await execute(
      'python',
      ['-B', '-X', 'utf8', router, ...args],
      {
        env,
        windowsHide: true,
        timeout: 7000,
        maxBuffer: 512 * 1024,
        encoding: 'utf8',
      },
    );
    return JSON.parse(stdout);
  } catch (error) {
    // Never return Python diagnostics (they can include local paths).
    if (
      record(error) &&
      typeof error.stderr === 'string' &&
      /Stale revision|Settings changed/.test(error.stderr)
    )
      throw new Conflict();
    throw error;
  }
};

function profile(value: unknown): AgentProfile {
  if (record(value)) {
    if (value.inherit === true) return { inherit: true };
    const { provider, model, effort } = value;
    if (id(provider) && modelId(model) && id(effort))
      return { provider, model, effort };
  }
  throw new Error('Invalid agent profile');
}

function settings(data: unknown): AgentSettings {
  if (
    !record(data) ||
    data.scope !== 'global' ||
    !revisionOf(data.revision) ||
    !record(data.profiles)
  )
    throw new Error('Invalid agent settings');
  const { reasoner, worker, tools, 'local-ai': local } = data.profiles;
  if (!record(tools) || tools.kind !== 'deterministic' || !record(local))
    throw new Error('Invalid agent categories');
  const result: AgentSettings = {
    type: 'agentSettings',
    revision: data.revision,
    reasoner: profile(reasoner),
    worker: profile(worker),
    tools: 'deterministic',
    engines: [],
  };
  if (local.engine !== null || local.model !== null) {
    if (!id(local.engine) || !modelId(local.model))
      throw new Error('Invalid local choice');
    result.local = { engine: local.engine, model: local.model };
  }
  return result;
}

async function inventory(
  run: Run,
): Promise<Pick<AgentSettings, 'engines' | 'catalogUnavailable'>> {
  try {
    const rows = await run(['catalog']);
    if (!Array.isArray(rows)) throw new Error('No catalog');
    const engines = rows.map((row) => {
      if (
        !record(row) ||
        !id(row.engine) ||
        !id(row.device) ||
        !Array.isArray(row.models)
      )
        throw new Error('Invalid catalog');
      const states = record(row.state) ? row.state : {};
      return {
        engine: row.engine,
        device: row.device,
        status:
          row.status === 'online'
            ? 'online'
            : row.status === 'unreachable'
              ? 'unreachable'
              : 'unknown',
        models: row.models.filter(modelId).map((model) => {
          const state = states[model];
          return { id: model, ...(id(state) ? { state } : {}) };
        }),
      };
    });
    return { engines };
  } catch {
    // A missing engine catalog must not prevent changing a hosted role.
    return { engines: [], catalogUnavailable: true };
  }
}

type Edit = Extract<AgentCommand, { type: 'setAgent' }>;
function changeArgs(edit: Edit): string[] {
  if (edit.role === 'local-ai')
    return edit.choice === 'unselect'
      ? ['unselect-local']
      : ['local', edit.engine, edit.model];
  return edit.choice === 'inherit'
    ? ['inherit', edit.role]
    : ['set', edit.role, 'codex', 'gpt-6.3-astra', edit.choice];
}

// Check both the preview and the reread against the actual tap. A changed
// CLI response must never turn an unfamiliar choice into a successful save.
function matches(edit: Edit, data: AgentSettings): boolean {
  if (edit.role === 'local-ai') {
    return edit.choice === 'unselect'
      ? !data.local
      : data.local?.engine === edit.engine && data.local.model === edit.model;
  }
  const target = data[edit.role];
  if ('inherit' in target) return edit.choice === 'inherit';
  return (
    target.provider === 'codex' &&
    target.model === 'gpt-6.3-astra' &&
    target.effort === edit.choice
  );
}

export async function agentRouting(
  command: AgentCommand,
  run: Run,
): Promise<Reply> {
  try {
    const [raw, catalog] = await Promise.all([run(['show']), inventory(run)]);
    const before = settings(raw);
    if (command.type === 'getAgentSettings')
      return { ok: true, body: { ...before, ...catalog } };
    if (before.revision !== command.revision) throw new Conflict();
    if (
      command.choice === 'select' &&
      !catalog.engines.some(
        (e) =>
          e.engine === command.engine &&
          e.status === 'online' &&
          e.models.some((m) => m.id === command.model),
      )
    ) {
      return {
        ok: false,
        error: {
          type: 'error',
          code: 'agentConflict',
          message:
            'The engine or model is unavailable. Refresh and choose again.',
        },
      };
    }
    const args = [...changeArgs(command), '--revision', command.revision];
    const preview = await run(args);
    if (
      !record(preview) ||
      preview.applied !== false ||
      preview.revision !== command.revision ||
      preview.scope !== 'global' ||
      !matches(command, settings({ ...preview, profiles: preview.after }))
    )
      throw new Conflict();
    const saved = await run([...args, '--apply']);
    const after = settings(await run(['show']));
    if (
      !record(saved) ||
      saved.applied !== true ||
      saved.revision !== after.revision ||
      !matches(command, after)
    )
      throw new Conflict();
    return { ok: true, body: { ...after, ...catalog } };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Conflict
          ? {
              type: 'error',
              code: 'agentConflict',
              message:
                'Settings changed on the PC. Refresh and review before saving.',
            }
          : {
              type: 'error',
              code: 'agentUnavailable',
              message:
                command.type === 'setAgent'
                  ? 'Couldn’t confirm the change. Refresh to check the saved choices.'
                  : 'Agent Routing is unavailable on the PC. Check the router and try again.',
            },
    };
  }
}
