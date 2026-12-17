import { createHash } from 'node:crypto';
import type { WindowsPort } from './windows-port';
import { Conflict, record, id, modelId, revisionOf } from './agent-values';
import { inventory, hostedCatalog } from './agent-catalog';
import { projectSkills } from './agent-skills';
import type {
  AgentCommand,
  AgentProfile,
  AgentSettings,
  ErrorMessage,
} from './contract';

type Reply =
  | { ok: true; body: AgentSettings }
  | { ok: false; error: ErrorMessage };

export function agentCommandIn(body: unknown): AgentCommand | undefined {
  if (!record(body)) return;
  const {
    type,
    revision,
    role,
    choice,
    engine,
    model,
    projectId,
    provider,
    effort,
  } = body;
  if ('project' in body || (projectId !== undefined && !revisionOf(projectId)))
    return;
  if (type === 'getAgentSettings')
    return { type, projectId, skills: body.skills === true };
  if (
    type === 'setCollection' &&
    projectId &&
    revisionOf(revision) &&
    id(body.pack) &&
    /^[a-z0-9-]+$/.test(body.pack) &&
    typeof body.enabled === 'boolean'
  )
    return {
      type,
      projectId,
      revision,
      pack: body.pack,
      enabled: body.enabled,
    };
  if (type !== 'setAgent' || !revisionOf(revision)) return;
  if (role !== 'reasoner' && role !== 'worker' && role !== 'local-ai') return;
  if (choice === 'clear' && projectId)
    return { type, revision, projectId, role, choice };
  if (role !== 'local-ai') {
    if (choice === 'inherit')
      return { type, revision, projectId, role, choice };
    if (choice === 'hosted' && id(provider) && modelId(model) && id(effort))
      return {
        type,
        revision,
        projectId,
        role,
        choice,
        provider,
        model,
        effort,
      };
    return;
  }
  if (choice === 'unselect') return { type, revision, projectId, role, choice };
  if (choice === 'select' && id(engine) && modelId(model))
    return { type, revision, projectId, role, choice, engine, model };
}

function profile(value: unknown): AgentProfile {
  if (record(value)) {
    if (value.inherit === true) return { inherit: true };
    const { provider, model, effort } = value;
    if (id(provider) && modelId(model) && id(effort))
      return { provider, model, effort };
  }
  throw new Error('Invalid agent profile');
}

function settings(data: unknown, scope: string): AgentSettings {
  if (
    !record(data) ||
    data.scope !== scope ||
    (scope !== 'global' && !Array.isArray(data.overrides)) ||
    !revisionOf(data.revision) ||
    !record(data.profiles)
  )
    throw new Error('Invalid agent settings');
  const { reasoner, worker, tools, 'local-ai': local } = data.profiles;
  if (!record(tools) || tools.kind !== 'deterministic' || !record(local))
    throw new Error('Invalid agent categories');
  const result: AgentSettings = {
    type: 'agentSettings',
    hosted: [],
    projects: [],
    notices: [],
    overrides: Array.isArray(data.overrides)
      ? data.overrides.filter(
          (r: unknown) =>
            r === 'reasoner' || r === 'worker' || r === 'local-ai',
        )
      : [],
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

type Edit = Extract<AgentCommand, { type: 'setAgent' }>;
function changeArgs(edit: Edit): string[] {
  switch (edit.choice) {
    case 'clear':
      return ['clear', edit.role];
    case 'inherit':
      return ['inherit', edit.role];
    case 'hosted':
      return ['set', edit.role, edit.provider, edit.model, edit.effort];
    case 'select':
      return ['local', edit.engine, edit.model];
    case 'unselect':
      return ['unselect-local'];
  }
}

function matches(edit: Edit, data: AgentSettings): boolean {
  const overridden = data.overrides.includes(edit.role);
  if (edit.choice === 'clear') return !overridden;
  if (edit.projectId && !overridden) return false;
  if (edit.role === 'local-ai') {
    return edit.choice === 'unselect'
      ? !data.local
      : data.local?.engine === edit.engine && data.local.model === edit.model;
  }
  const target = data[edit.role];
  if ('inherit' in target) return edit.choice === 'inherit';
  return (
    edit.choice === 'hosted' &&
    target.provider === edit.provider &&
    target.model === edit.model &&
    target.effort === edit.effort
  );
}

type Port = Pick<WindowsPort, 'runRouter' | 'readThreads' | 'readProviders'>;

async function workspace(windows: Port, folder: string, projectId?: string) {
  const shell = await windows.readThreads(folder);
  const roots = (shell.ok ? (shell.projects ?? []) : []).map(
    ({ id, name, root }) => ({
      id: createHash('sha256')
        .update(JSON.stringify([id, root]))
        .digest('hex'),
      name,
      root,
    }),
  );
  const project = roots.find((p) => p.id === projectId);
  if (projectId && !project)
    throw new Conflict(
      'Project unavailable or moved. Refresh the project list.',
    );
  return { project, projects: roots.map(({ id, name }) => ({ id, name })) };
}

export async function agentRouting(
  command: AgentCommand,
  windows: Port,
  folder: string,
): Promise<Reply> {
  try {
    const { projectId } = command;
    const { project, projects } = await workspace(windows, folder, projectId);
    const scope = project?.root ?? 'global';
    const prefix = project ? ['--project', project.root] : [];
    const run = windows.runRouter;
    const show = async () => settings(await run([...prefix, 'show']), scope);
    const [before, catalog, providers] = await Promise.all([
      show(),
      inventory(run),
      windows.readProviders(folder).catch(() => undefined),
    ]);
    const choices = hostedCatalog(providers);
    const reply = (state: AgentSettings): Reply => ({
      ok: true,
      body: { ...state, ...catalog, ...choices, projects, projectId },
    });
    if (
      command.type === 'setCollection' ||
      (command.type === 'getAgentSettings' && command.skills)
    ) {
      const skills = await projectSkills(command, run, scope, prefix);
      return reply({ ...before, skills });
    }
    if (command.type === 'getAgentSettings') return reply(before);
    if (before.revision !== command.revision) throw new Conflict();
    if (command.choice === 'clear' && !before.overrides.includes(command.role))
      throw new Conflict();
    if (
      command.choice === 'hosted' &&
      !choices.hosted.some(
        (m) =>
          m.provider === command.provider &&
          m.model === command.model &&
          m.efforts.includes(command.effort),
      )
    )
      throw new Conflict(
        'T3 cannot confirm that provider, model and effort. Refresh and choose again.',
      );
    if (
      command.choice === 'select' &&
      !catalog.engines.some(
        (e) =>
          e.engine === command.engine &&
          e.status === 'online' &&
          e.models.some((m) => m.id === command.model),
      )
    )
      throw new Conflict(
        'The engine or model is unavailable. Refresh and choose again.',
      );
    const args = [
      ...prefix,
      ...changeArgs(command),
      '--revision',
      command.revision,
    ];
    const preview = await run(args);
    if (
      !record(preview) ||
      preview.applied !== false ||
      preview.revision !== command.revision ||
      !matches(
        command,
        settings({ ...preview, profiles: preview.after }, scope),
      )
    )
      throw new Conflict();
    const saved = await run([...args, '--apply']);
    const after = await show();
    if (
      !record(saved) ||
      saved.applied !== true ||
      saved.revision !== after.revision ||
      !matches(command, after)
    )
      throw new Conflict();
    return reply(after);
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Conflict
          ? {
              type: 'error',
              code: 'agentConflict',
              message:
                err.message ||
                'Settings changed on the PC. Refresh and review before saving.',
            }
          : {
              type: 'error',
              code: 'agentUnavailable',
              message:
                command.type === 'setCollection'
                  ? 'Could not verify the project collection. Refresh Skills before retrying.'
                  : command.type === 'getAgentSettings' && command.skills
                    ? 'Could not read the skill library. Check the project folder and library on the PC.'
                    : command.type === 'setAgent'
                      ? 'Couldn’t confirm the change. Refresh to check the saved choices.'
                      : 'Agent Routing is unavailable on the PC. Check the router and try again.',
            },
    };
  }
}
