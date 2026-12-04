// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests tap the shortcuts: switches, apps and actions. The setup is in
// test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  aProcess,
  example,
  fake,
  PHONE,
  PROJECTS,
  polls,
  restart,
  send,
  shortcutsIn,
  url,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

// One shortcut as the full state shows it, once Iris core has looked at the
// process list again.
const shortcutNow = async (id: string) => {
  await polls();
  const response = await fetch(url('/state'));
  const state = (await response.json()) as {
    shortcuts: { id: string; state: string; outcome?: object }[];
  };
  // Pulls `id` out, keeping the rest (`...shown`).
  const { id: _id, ...shown } = state.shortcuts.find((each) => each.id === id)!;
  return shown;
};

// Resolves once the shortcut shows `state`, looking at most 200 times.
const waitUntil = async (id: string, state: string) => {
  for (let i = 0; i < 200; i++) {
    if ((await shortcutNow(id)).state === state) return;
  }
  throw new Error(`${id} never became ${state}`);
};

// Saves these shortcuts (with the usual projects) and restarts the PC app,
// so they're read at once.
const useShortcuts = async (shortcuts: object[]) => {
  writeSettings({ allowedPhone: PHONE, projects: PROJECTS, shortcuts });
  await restart();
};

describe('a switch', () => {
  it('is on while its file is there, and off once it has gone', async () => {
    expect(await shortcutNow('autopilot')).toMatchObject({ state: 'on' });
    fs.rmSync(path.join(fake.folder, 'autopilot.on'));
    expect(await shortcutNow('autopilot')).toMatchObject({ state: 'off' });
  });

  it('runs its off command in its folder when on, busy until it ends', async () => {
    const answer = await send({
      type: 'shortcut',
      shortcutId: 'autopilot',
      do: 'off',
    });
    expect(answer.status).toBe(200);
    expect(fake.starts).toMatchObject([
      {
        command: 'autopilot off',
        folder: fake.folder,
        logFile: path.join(fake.folder, 'logs', 'shortcut-autopilot.log'),
      },
    ]);
    expect(await shortcutNow('autopilot')).toMatchObject({ state: 'busy' });
    // The command does its job, then ends.
    fs.rmSync(path.join(fake.folder, 'autopilot.on'));
    fake.starts[0]!.exit(0);
    await waitUntil('autopilot', 'off');
    expect(await shortcutNow('autopilot')).toEqual({
      name: 'Autopilot',
      kind: 'switch',
      state: 'off',
    });
  });

  it('sets the LG to 5K2K before its off command when it says so', async () => {
    const autopilot = {
      ...(shortcutsIn(fake.folder) as { id: string }[]).find(
        (each) => each.id === 'autopilot',
      ),
      lgModeBeforeOff: '5k2k',
    };
    await useShortcuts([autopilot]);
    fake.lg = { ...fake.lg!, width: 3840, height: 2160 };
    await send({ type: 'shortcut', shortcutId: 'autopilot', do: 'off' });
    for (let i = 0; i < 100 && fake.starts.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(fake.input).toEqual([{ resolution: [5120, 2160, 165] }]);
    expect(fake.starts).toMatchObject([{ command: 'autopilot off' }]);
    // Already at 5K2K: left alone.
    fake.starts[0]!.exit(0);
    fs.writeFileSync(path.join(fake.folder, 'autopilot.on'), '');
    await waitUntil('autopilot', 'on');
    await send({ type: 'shortcut', shortcutId: 'autopilot', do: 'off' });
    for (let i = 0; i < 100 && fake.starts.length === 1; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(fake.input).toHaveLength(1);
  });

  it('does nothing when asked for what it is already', async () => {
    await send({ type: 'shortcut', shortcutId: 'autopilot', do: 'on' });
    expect(fake.starts).toEqual([]);
  });

  it('says why when its command fails', async () => {
    await send({ type: 'shortcut', shortcutId: 'autopilot', do: 'off' });
    fake.starts[0]!.exit(1);
    await waitUntil('autopilot', 'on');
    expect(await shortcutNow('autopilot')).toEqual({
      name: 'Autopilot',
      kind: 'switch',
      state: 'on',
      outcome: {
        ok: false,
        text: "Autopilot didn't work (exit code 1). What it printed is in logs\\shortcut-autopilot.log in the PC app's data folder.",
      },
    });
  });

  it('is on while a process with a matching command line runs', async () => {
    await useShortcuts([
      {
        id: 'rgb',
        name: 'Quick RGB',
        kind: 'switch',
        folder: fake.folder,
        on: 'fast-on',
        off: 'fast-off',
        isOn: {
          processes: 'C:\\AI\\Personal\\rgb-toggle',
          commandLine: 'rgb\\.pyw"?\\s+run$',
        },
      },
    ]);
    // The script's other runs, and a program elsewhere that names it, don't count.
    fake.processes = [
      aProcess({
        path: 'C:\\Python\\pythonw.exe',
        commandLine:
          'C:\\Python\\pythonw.exe C:\\AI\\Personal\\rgb-toggle\\rgb.pyw fast-off',
      }),
      aProcess({
        path: 'C:\\Windows\\notepad.exe',
        commandLine: 'notepad.exe C:\\Elsewhere\\rgb.pyw run',
      }),
    ];
    expect(await shortcutNow('rgb')).toMatchObject({ state: 'off' });
    fake.processes = [
      aProcess({
        path: 'C:\\Python\\pythonw.exe',
        commandLine:
          'C:\\Python\\pythonw.exe C:\\AI\\Personal\\rgb-toggle\\rgb.pyw run',
      }),
    ];
    expect(await shortcutNow('rgb')).toMatchObject({ state: 'on' });
  });

  it('says its warning file’s first line while on, and none while off', async () => {
    const warning = example('full-state-warning.json') as {
      shortcuts: { warning?: string }[];
    };
    await useShortcuts([
      {
        id: 'voice',
        name: 'Voice',
        kind: 'switch',
        folder: fake.folder,
        on: 'voice on',
        off: 'voice off',
        isOn: { file: path.join(fake.folder, 'voice.on') },
        // In its folder; the other switch's, a full path.
        warning: 'voice-warning.txt',
        phoneApp: 'com.azefsw.audioconnect',
        onPicturePage: true,
      },
      {
        id: 'quiet',
        name: 'Quiet',
        kind: 'switch',
        folder: fake.folder,
        on: 'quiet on',
        off: 'quiet off',
        isOn: { file: path.join(fake.folder, 'quiet.on') },
        warning: path.join(fake.folder, 'quiet-warning.txt'),
      },
    ]);
    fs.writeFileSync(path.join(fake.folder, 'voice.on'), '');
    fs.writeFileSync(
      path.join(fake.folder, 'voice-warning.txt'),
      `\r\n  ${warning.shortcuts[0]!.warning}  \r\nmore\r\n`,
    );
    fs.writeFileSync(path.join(fake.folder, 'quiet-warning.txt'), 'Not shown');
    await polls();
    const response = await fetch(url('/state'));
    expect(
      ((await response.json()) as { shortcuts: unknown }).shortcuts,
    ).toEqual(warning.shortcuts);
    // The file gone: no warning, but it can still warn.
    fs.rmSync(path.join(fake.folder, 'voice-warning.txt'));
    expect(await shortcutNow('voice')).toEqual({
      name: 'Voice',
      kind: 'switch',
      state: 'on',
      canWarn: true,
      phoneApp: 'com.azefsw.audioconnect',
      onPicturePage: true,
    });
  });

  it('is on while its check command exits with 0, unknown while it hangs', async () => {
    await useShortcuts([
      {
        id: 'lg',
        name: 'LG monitor',
        kind: 'switch',
        folder: fake.folder,
        on: 'rgb lg',
        off: 'rgb lg',
        isOn: { command: 'lg-is-on' },
      },
    ]);
    expect(await shortcutNow('lg')).toMatchObject({ state: 'off' });
    fake.checks.set('lg-is-on', 0);
    await waitUntil('lg', 'on');
    fake.checks.set('lg-is-on', null);
    await waitUntil('lg', 'unknown');
  });
});

describe('an app', () => {
  const COMFYUI = {
    id: 'comfyui',
    name: 'ComfyUI',
    kind: 'app',
    folder: 'C:\\AI\\comfyui',
    open: 'start-comfyui.bat',
  };
  const comfyProcess = () =>
    aProcess({
      path: 'C:\\AI\\comfyui\\python_standalone\\python.exe',
      commandLine: 'python_standalone\\python.exe -s ComfyUI\\main.py',
    });

  it('opens: busy until it is seen running, even after its launcher ends', async () => {
    await useShortcuts([COMFYUI]);
    await send({ type: 'shortcut', shortcutId: 'comfyui', do: 'open' });
    expect(fake.starts).toMatchObject([
      { command: 'start-comfyui.bat', folder: 'C:\\AI\\comfyui' },
    ]);
    fake.starts[0]!.exit(0);
    expect(await shortcutNow('comfyui')).toMatchObject({ state: 'busy' });
    fake.processes = [...fake.processes, comfyProcess()];
    await waitUntil('comfyui', 'on');
  });

  it('says so when it isn’t seen running in time', async () => {
    fake.openWindowMs = 50;
    await useShortcuts([COMFYUI]);
    await send({ type: 'shortcut', shortcutId: 'comfyui', do: 'open' });
    await waitUntil('comfyui', 'off');
    expect(await shortcutNow('comfyui')).toEqual({
      name: 'ComfyUI',
      kind: 'app',
      state: 'off',
      outcome: {
        ok: false,
        text: "ComfyUI wasn't seen running within 0 seconds. What it printed is in logs\\shortcut-comfyui.log in the PC app's data folder.",
      },
    });
  });

  it('closes however it was started: its windows first, then what’s left and below', async () => {
    await useShortcuts([
      {
        id: 'claude',
        name: 'Claude',
        kind: 'app',
        folder: fake.folder,
        open: 'start shell:AppsFolder\\Claude',
        // The folder changes with each version of the app.
        processes:
          'C:\\Program Files\\WindowsApps\\Claude_*_x64__pzs8sxrjxfjjc',
      },
    ]);
    const app = aProcess({
      path: 'C:\\Program Files\\WindowsApps\\Claude_18.1.0_x64__pzs8sxrjxfjjc\\app\\claude.exe',
    });
    const helper = aProcess({
      parentId: app.id,
      path: 'C:\\Elsewhere\\code.exe',
    });
    const unrelated = aProcess({
      path: 'C:\\Users\\me\\AppData\\Roaming\\npm\\claude.exe',
    });
    fake.processes = [app, helper, unrelated];
    fake.windowed.set(app.id, 'ignores');
    expect(await shortcutNow('claude')).toMatchObject({ state: 'on' });
    await send({ type: 'shortcut', shortcutId: 'claude', do: 'close' });
    await waitUntil('claude', 'off');
    expect(fake.closeRequests).toEqual([[app.id, helper.id]]);
    expect(fake.kills[0]).toEqual([app.id]);
    expect(fake.processes).toEqual([unrelated]);
  });

  it('runs its own close command when it has one', async () => {
    await useShortcuts([{ ...COMFYUI, close: 'stop-comfyui.ps1' }]);
    fake.processes = [comfyProcess()];
    expect(await shortcutNow('comfyui')).toMatchObject({ state: 'on' });
    await send({ type: 'shortcut', shortcutId: 'comfyui', do: 'close' });
    expect(fake.starts).toMatchObject([{ command: 'stop-comfyui.ps1' }]);
    expect(fake.closeRequests).toEqual([]);
    fake.processes = [];
    fake.starts[0]!.exit(0);
    await waitUntil('comfyui', 'off');
  });
});

describe('an action', () => {
  it('runs, and says the last line it printed', async () => {
    await send({ type: 'shortcut', shortcutId: 'vram', do: 'run' });
    expect(await shortcutNow('vram')).toMatchObject({ state: 'busy' });
    const run = fake.starts[0]!;
    expect(run).toMatchObject({ command: 'dump-vram', folder: fake.folder });
    fs.mkdirSync(path.dirname(run.logFile), { recursive: true });
    fs.writeFileSync(
      run.logFile,
      'Asking ComfyUI...\nFreed 18.4 GB of VRAM.\n\n',
    );
    run.exit(0);
    await waitUntil('vram', 'off');
    expect(await shortcutNow('vram')).toMatchObject({
      outcome: { ok: true, text: 'Freed 18.4 GB of VRAM.' },
    });
  });
});

describe('a tap that can’t be done', () => {
  it('is refused while the shortcut is busy', async () => {
    await send({ type: 'shortcut', shortcutId: 'vram', do: 'run' });
    expect(
      await send({ type: 'shortcut', shortcutId: 'vram', do: 'run' }),
    ).toEqual({ status: 409, body: example('shortcut-busy.json') });
  });

  it('is refused for a shortcut the PC app doesn’t have', async () => {
    expect(
      await send({ type: 'shortcut', shortcutId: 'gone', do: 'run' }),
    ).toEqual({ status: 404, body: example('unknown-shortcut.json') });
  });

  it('is refused when it doesn’t fit the kind', async () => {
    expect(
      await send({ type: 'shortcut', shortcutId: 'vram', do: 'open' }),
    ).toEqual({ status: 400, body: example('wrong-for-shortcut.json') });
  });

  it('is a bad request when it isn’t a tap at all', async () => {
    expect(
      await send({ type: 'shortcut', shortcutId: 'vram', do: 'explode' }),
    ).toEqual({ status: 400, body: example('bad-request.json') });
  });

  it('parses as the contract’s example shows', async () => {
    await send(example('shortcut.json'));
    expect(fake.starts).toMatchObject([{ command: 'open-basalt' }]);
  });
});

describe('a shortcut’s icon', () => {
  // A shortcut named after its icon, which is `icon`.
  const withIcon = (id: string, icon: string) => ({
    id,
    name: id,
    kind: 'action',
    folder: fake.folder,
    run: 'go',
    icon,
  });
  const fetchIcon = (id: string) => fetch(url(`/shortcuts/${id}/icon`));
  const tagOf = async (id: string) =>
    ((await shortcutNow(id)) as { icon?: string }).icon;

  it('comes from an .exe, made once, with a tag in the full state', async () => {
    const exe = path.join(fake.folder, 'Basalt.exe');
    fs.writeFileSync(exe, 'not really a program');
    await useShortcuts([withIcon('basalt', exe)]);
    expect(await tagOf('basalt')).toMatch(/^[0-9a-f]{12}$/);
    const response = await fetch(
      url(`/shortcuts/basalt/icon?v=${await tagOf('basalt')}`),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(await response.text()).toBe(`icon 0 of ${exe}`);
    await fetchIcon('basalt');
    expect(fake.iconRequests).toEqual([{ file: exe, index: 0, size: 256 }]);
  });

  it('is the numbered icon in a .dll, as Windows’ own shortcuts write it', async () => {
    const dll = path.join(fake.folder, 'imageres.dll');
    fs.writeFileSync(dll, 'not really a library');
    await useShortcuts([withIcon('lg', `${dll},104`)]);
    expect(await (await fetchIcon('lg')).text()).toBe(`icon 104 of ${dll}`);
  });

  it('is a .png file as it is', async () => {
    const png = path.join(fake.folder, 'claude.png');
    fs.writeFileSync(png, 'png bytes');
    await useShortcuts([withIcon('claude', png)]);
    expect(await (await fetchIcon('claude')).text()).toBe('png bytes');
    expect(fake.iconRequests).toEqual([]);
  });

  it('gets a new tag when its file changes', async () => {
    const png = path.join(fake.folder, 'claude.png');
    fs.writeFileSync(png, 'first');
    await useShortcuts([withIcon('claude', png)]);
    const first = await tagOf('claude');
    fs.writeFileSync(png, 'second, longer');
    expect(await tagOf('claude')).not.toBe(first);
    expect(await (await fetchIcon('claude')).text()).toBe('second, longer');
  });

  it('isn’t there when its file is missing, nor for a shortcut without one', async () => {
    await useShortcuts([
      withIcon('gone', path.join(fake.folder, 'gone.exe')),
      { ...withIcon('none', ''), icon: undefined },
    ]);
    expect(await tagOf('gone')).toBeUndefined();
    expect((await fetchIcon('gone')).status).toBe(404);
    expect((await fetchIcon('none')).status).toBe(404);
    expect((await fetchIcon('unheard-of')).status).toBe(404);
  });

  it('is refused to any device but the phone', async () => {
    fake.caller = { id: 'nLaptop1CNTRL', name: 'laptop' };
    const response = await fetchIcon('autopilot');
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(example('refused.json'));
  });
});

describe('the shortcuts in the settings file', () => {
  it('leave out entries Iris can’t use, and the PC app’s log names them', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await useShortcuts([
      ...shortcutsIn(fake.folder),
      { id: 'no-kind', name: 'No kind', folder: fake.folder },
      {
        id: 'bad-check',
        name: 'Bad check',
        kind: 'switch',
        folder: fake.folder,
        on: 'a',
        off: 'b',
        isOn: { commandLine: '(' },
      },
      { ...shortcutsIn(fake.folder)[2], name: 'A copy' },
    ]);
    const response = await fetch(url('/state'));
    expect(
      ((await response.json()) as { shortcuts: unknown }).shortcuts,
    ).toEqual((example('full-state.json') as { shortcuts: unknown }).shortcuts);
    expect(log.mock.calls.map(([line]) => line as string)).toEqual([
      'settings.json: shortcut 4 ("No kind") can\'t be used: a kind other than switch, app or action',
      'settings.json: shortcut 5 ("Bad check") can\'t be used: an isOn commandLine that is not a valid pattern',
      'settings.json: shortcut 6 ("A copy") can\'t be used: the same id as an earlier shortcut',
    ]);
  });
});
