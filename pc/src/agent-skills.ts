import { Conflict, id, record, revisionOf } from './agent-values';
import type { AgentCommand, SkillInventory } from './contract';
import type { WindowsPort } from './windows-port';

function skillList(raw: unknown, scope: string): SkillInventory {
  if (
    !record(raw) ||
    raw.project !== scope ||
    !revisionOf(raw.revision) ||
    !record(raw.packs)
  )
    throw new Error('Invalid inventory');
  const names = (v: unknown): string[] => {
    if (!Array.isArray(v) || !v.every(id))
      throw new Error('Invalid skill names');
    return v;
  };
  return {
    revision: raw.revision,
    globalSkills: names(raw.globalSkills),
    projectSkills: names(raw.projectSkills),
    parked: names(raw.parked),
    manual: names(raw.manual),
    packs: Object.entries(raw.packs).map(([name, pack]) => {
      if (!id(name) || !record(pack) || !id(pack.state))
        throw new Error('Invalid collection');
      return { name, state: pack.state, skills: names(pack.skills) };
    }),
  };
}

export async function projectSkills(
  command: Exclude<AgentCommand, { type: 'setAgent' }>,
  run: WindowsPort['runRouter'],
  scope: string,
  prefix: string[],
): Promise<SkillInventory> {
  const list = async () => skillList(await run([...prefix, 'skills']), scope);
  if (command.type === 'getAgentSettings') return list();
  const { enabled, pack, revision } = command;
  const args = [...prefix, 'collection', enabled ? 'enable' : 'disable', pack];
  const plan = await run(args);
  const desired = enabled ? 'on' : 'off';
  if (
    scope === 'global' ||
    !record(plan) ||
    plan.project !== scope ||
    plan.revision !== revision ||
    plan.pack !== pack ||
    plan.after !== desired ||
    plan.before !== (enabled ? 'off' : 'on')
  )
    throw new Conflict('Collection changed. Refresh and review its contents.');
  const result = skillList(
    await run([...args, '--apply-revision', revision]),
    scope,
  );
  const skills = await list();
  if (
    result.revision !== skills.revision ||
    !skills.packs.some((p) => p.name === pack && p.state === desired)
  )
    throw new Conflict();
  return skills;
}
