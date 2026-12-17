import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { runRouter } from './agent-routing';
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
    expect(await send({ ...edit, project: 'C:\\demo' })).toMatchObject({
      status: 409,
      body: { code: 'agentConflict' },
    });
    expect(run.mock.calls.at(-1)).toEqual([
      [
        'set',
        'worker',
        'codex',
        'gpt-6.3-astra',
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
