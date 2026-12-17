import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { beginDrain, runRouter } from './router-port';
import type { AgentCommand, AgentSettings } from './contract';
import { example, fake, send, useServerHarness } from './test-server';

const settings = example('agent-settings.json') as AgentSettings;
const revision = settings.revision;
const profiles = {
  reasoner: settings.reasoner,
  worker: settings.worker,
  tools: { kind: 'deterministic' },
  'local-ai': { engine: null, model: null },
};
const show = { revision, scope: 'global', profiles, path: 'private' };
const catalog = [
  {
    engine: 'llama-cpu',
    device: 'cpu',
    status: 'online',
    models: ['example.gguf'],
    state: { 'example.gguf': 'loaded' },
  },
  { engine: 'basalt', device: 'gpu', status: 'unreachable', models: [] },
];
const edit = example('set-agent.json') as AgentCommand;
const local = example('select-local-ai.json') as AgentCommand;

useServerHarness();
const provider = () => ({
  instanceId: 'codex',
  enabled: true,
  installed: true,
  authenticated: true,
  status: 'ready',
  checkedAt: new Date().toISOString(),
  models: [
    {
      slug: 'example-model',
      isCustom: false,
      capabilities: {
        optionDescriptors: [
          {
            id: 'reasoningEffort',
            type: 'select',
            options: [{ id: 'low' }, { id: 'high' }, { id: 'invented' }],
          },
        ],
      },
    },
  ],
});
beforeEach(() => {
  fake.providers = [provider()];
});

describe('Agent Routing', () => {
  it('only returns approved fields from the router and its engine catalog', async () => {
    const run = vi.fn(async ([cmd]: string[]) =>
      cmd === 'show' ? show : catalog,
    );
    fake.runRouter = run;
    expect(await send(example('get-agent-settings.json'))).toEqual({
      status: 200,
      body: settings,
    });
    expect(run.mock.calls).toEqual([[['show']], [['catalog']]]);
  });

  it('keeps hosted roles available when discovery fails', async () => {
    const run = async ([cmd]: string[]) => (cmd === 'show' ? show : null);
    fake.runRouter = run;
    expect(await send(example('get-agent-settings.json'))).toMatchObject({
      status: 200,
      body: { catalogUnavailable: true, engines: [] },
    });
  });

  it('never accepts a script, arbitrary model flag, malformed revision or Tools edit', async () => {
    for (const fields of [
      { role: 'tools' },
      { choice: 'run' },
      { revision: 'bad' },
      {
        role: 'local-ai',
        choice: 'select',
        engine: 'llama-cpu',
        model: '--apply',
      },
    ])
      expect((await send({ ...edit, ...fields })).status).toBe(400);
  });

  it('rejects stale choices and unavailable models before any write', async () => {
    const run = vi.fn(async ([cmd]: string[]) => (cmd === 'show' ? show : []));
    fake.runRouter = run;
    for (const cmd of [local, { ...edit, revision: 'b'.repeat(64) }]) {
      expect(await send(cmd)).toMatchObject({
        status: 409,
        body: { code: 'agentConflict' },
      });
    }
    expect(run.mock.calls.flat(2)).toEqual([
      'show',
      'catalog',
      'show',
      'catalog',
    ]);
  });

  it('requires a fresh read when the revision changed during preview', async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce(show)
      .mockResolvedValueOnce(catalog)
      .mockResolvedValueOnce({
        ...show,
        applied: false,
        revision: 'b'.repeat(64),
      });
    fake.runRouter = run;
    expect(await send(edit)).toMatchObject({
      status: 409,
      body: { code: 'agentConflict' },
    });
    expect(run.mock.calls.at(-1)).toEqual([
      [
        'set',
        'worker',
        'codex',
        'example-model',
        'high',
        '--revision',
        revision,
      ],
    ]);
  });

  it('does not retry a lost reply or expose the router error', async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce(show)
      .mockResolvedValueOnce(catalog)
      .mockResolvedValueOnce({
        ...show,
        applied: false,
        after: { ...profiles, reasoner: { inherit: true } },
      })
      .mockRejectedValueOnce(new Error('private diagnostics'));
    fake.runRouter = run;
    const reply = await send({ ...edit, role: 'reasoner', choice: 'inherit' });
    expect(reply).toMatchObject({
      status: 503,
      body: { code: 'agentUnavailable' },
    });
    expect(JSON.stringify(reply)).not.toContain('private');
    expect(run.mock.calls.at(-1)).toEqual([
      ['inherit', 'reasoner', '--revision', revision, '--apply'],
    ]);
    expect(run).toHaveBeenCalledTimes(4);
  });

  it('previews with the same revision, then applies only the selected local pair and reads back', async () => {
    const selected = { engine: 'llama-cpu', model: 'example.gguf' };
    const next = {
      ...show,
      revision: 'b'.repeat(64),
      profiles: { ...profiles, 'local-ai': selected },
    };
    const run = vi
      .fn()
      .mockResolvedValueOnce(show)
      .mockResolvedValueOnce(catalog)
      .mockResolvedValueOnce({ ...show, applied: false, after: next.profiles })
      .mockResolvedValueOnce({ applied: true, revision: next.revision })
      .mockResolvedValueOnce(next);
    fake.runRouter = run;
    expect(await send(local)).toMatchObject({
      status: 200,
      body: { local: selected },
    });
    const args = [
      'local',
      selected.engine,
      selected.model,
      '--revision',
      revision,
    ];
    expect(run.mock.calls).toEqual([
      [['show']],
      [['catalog']],
      [args],
      [[...args, '--apply']],
      [['show']],
    ]);
  });
});

// This PC has the separate Python tool. CI doesn't. All settings, including
// backups, stay in the fresh per-test IRIS_DATA_DIR.
describe.runIf(fs.existsSync('C:\\AI\\agent-config\\routing.py'))(
  'real router through the phone endpoint',
  () => {
    it('holds a crash-safe shutdown lock until the controlling pipe closes', async () => {
      const lock = await beginDrain();
      expect(lock?.active()).toBe(true);
      try {
        const second = await beginDrain();
        await second?.release();
        expect(second).toBeUndefined();
      } finally {
        await lock?.release();
      }
      const next = await beginDrain();
      await next?.release();
      expect(next).toBeDefined();
    });

    it('previews then reverses a real collection without changing its source or global scope', async () => {
      const base = path.join(fake.folder, 'agent-routing');
      const root = path.join(base, 'project');
      const source = path.join(base, '.agents/library/packs/sample/one');
      fs.mkdirSync(root, { recursive: true });
      fs.mkdirSync(source, { recursive: true });
      fs.writeFileSync(path.join(source, 'SKILL.md'), 'demo');
      fake.threads = {
        ok: true,
        threads: [],
        projects: [{ id: 'p', name: 'Project A', root }],
      };
      fake.runRouter = (args) =>
        args[0] === 'catalog' ? Promise.resolve(catalog) : runRouter(args);
      await runRouter(['init']);
      const global = (await send({ type: 'getAgentSettings' }))
        .body as AgentSettings;
      const projectId = global.projects[0]!.id;
      const get = { ...(example('get-skills.json') as object), projectId };
      const first = (await send(get)).body as AgentSettings;
      const expected = example('agent-skills.json') as AgentSettings;
      expect(first.skills?.packs).toEqual(expected.skills?.packs);
      const change = {
        ...(example('set-collection.json') as object),
        projectId,
        revision: first.skills!.revision,
      };
      const result = (await send(change)).body as AgentSettings;
      expect(result.skills?.projectSkills).toEqual(['one']);
      expect((await send(change)).status).toBe(409);
      expect((await send({ ...change, pack: '../other' })).status).toBe(400);
      const undo = await send({
        ...change,
        enabled: false,
        revision: result.skills!.revision,
      });
      expect(undo.body).toMatchObject({
        skills: first.skills,
        revision: global.revision,
      });
      expect(fs.readFileSync(path.join(source, 'SKILL.md'), 'utf8')).toBe(
        'demo',
      );
    }, 30000);

    it('edits then clears only a confirmed T3 workspace and checks scope on reread', async () => {
      const root = path.join(fake.folder, 'demo');
      fs.mkdirSync(root);
      fake.threads = {
        ok: true,
        threads: [],
        projects: [{ id: 'demo', name: 'Project A', root }],
      };
      fake.runRouter = (args) =>
        args[0] === 'catalog' ? Promise.resolve(catalog) : runRouter(args);
      await runRouter(['init']);
      const get = example('get-agent-settings.json') as AgentCommand;
      const global = (await send(get)).body as AgentSettings;
      const projectId = global.projects[0]!.id;
      expect(JSON.stringify(global)).not.toContain(root);
      const applied = await send({
        ...edit,
        revision: global.revision,
        projectId,
      });
      expect(applied.body).toMatchObject({
        projectId,
        overrides: ['worker'],
        worker: { model: 'example-model' },
      });
      expect((await send(get)).body).toMatchObject({
        worker: global.worker,
        overrides: [],
      });
      const clear = {
        type: 'setAgent',
        revision: (applied.body as AgentSettings).revision,
        projectId,
        role: 'worker',
        choice: 'clear',
      };
      expect((await send(clear)).body).toMatchObject({
        projectId,
        overrides: [],
        worker: global.worker,
      });
      fake.threads.projects![0]!.root = path.join(fake.folder, 'renamed');
      expect((await send({ ...get, projectId })).status).toBe(409);
    }, 30000);

    it('keeps project overrides and rejects replay of the old revision', async () => {
      // Use the real CLI only for settings. The catalog stays simulated.
      fake.runRouter = (args) =>
        args[0] === 'catalog' ? Promise.resolve(catalog) : runRouter(args);
      const folder = path.join(fake.folder, 'agent-routing');
      fs.mkdirSync(folder);
      const projects = { 'C:\\demo': { worker: { inherit: true } } };
      const file = path.join(folder, 'routing.json');
      fs.writeFileSync(
        file,
        JSON.stringify({ version: 1, profiles, projects }),
      );
      const first = await send(example('get-agent-settings.json'));
      expect(first.body).toMatchObject({
        type: 'agentSettings',
        worker: profiles.worker,
      });
      const change = {
        ...edit,
        revision: (first.body as AgentSettings).revision,
      };
      const applied = await send(change);
      expect(applied.body).toMatchObject({ worker: { effort: 'high' } });
      expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
        projects,
        profiles: { worker: { effort: 'high' } },
      });
      const stale = await send(change);
      expect(stale).toMatchObject({
        status: 409,
        body: { code: 'agentConflict' },
      });
      expect(fs.readdirSync(path.join(folder, 'backups'))).toHaveLength(1);
    }, 30000);
  },
);

it('blocks expired, unverified and unsupported selections, including phone-supplied paths', async () => {
  const run = vi.fn(async ([cmd]: string[]) => (cmd === 'show' ? show : []));
  fake.runRouter = run;
  for (const value of [
    undefined,
    [{ ...provider(), status: 'warning' }],
    [{ ...provider(), modelsRetained: true }],
    [{ ...provider(), checkedAt: '2000-01-01' }],
  ]) {
    fake.providers = value;
    expect(await send(edit)).toMatchObject({ status: 409 });
  }
  fake.providers = [{ ...provider(), instanceId: 'other' }];
  expect(await send({ ...edit, provider: 'other' })).toMatchObject({
    status: 409,
  });
  expect(await send({ ...edit, project: 'C:/foo' })).toMatchObject({
    status: 400,
  });
  expect(await send({ ...edit, projectId: 'f'.repeat(64) })).toMatchObject({
    status: 409,
  });
  expect(run.mock.calls.flat(2)).not.toContain('--apply');
});
