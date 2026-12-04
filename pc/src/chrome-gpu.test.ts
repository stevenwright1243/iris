// Chrome's graphics acceleration setting in a stand-in Local State file, in
// the test's temporary folder (never Chrome's own).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { localStateFile, readGpuSetting, writeGpuSetting } from './chrome-gpu';

const file = () => path.join(process.env.IRIS_DATA_DIR!, 'Local State');
const write = (state: object) =>
  fs.writeFileSync(file(), JSON.stringify(state));
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as object;

describe("Chrome's graphics acceleration", () => {
  it('is in Chrome User Data under the local app data folder', () => {
    expect(
      localStateFile({ LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }),
    ).toBe(
      path.join(
        'C:\\Users\\me\\AppData\\Local',
        'Google',
        'Chrome',
        'User Data',
        'Local State',
      ),
    );
  });

  it('reads as on unless switched off, and unknown without the file', () => {
    expect(readGpuSetting(file())).toBeUndefined();
    write({ browser: { enabled_labs_experiments: [] } });
    expect(readGpuSetting(file())).toBe(true);
    write({ hardware_acceleration_mode: { enabled: false } });
    expect(readGpuSetting(file())).toBe(false);
    write({ hardware_acceleration_mode: { enabled: true } });
    expect(readGpuSetting(file())).toBe(true);
  });

  it('switches it, keeping everything else in the file', () => {
    write({
      os_crypt: { key: 'kept' },
      hardware_acceleration_mode: { enabled: true, other: 1 },
    });
    expect(writeGpuSetting(file(), false)).toBe(true);
    expect(saved()).toEqual({
      os_crypt: { key: 'kept' },
      hardware_acceleration_mode: { enabled: false, other: 1 },
    });
    expect(writeGpuSetting(file(), true)).toBe(true);
    expect(readGpuSetting(file())).toBe(true);
    expect(fs.readdirSync(process.env.IRIS_DATA_DIR!)).toEqual(['Local State']);
  });

  it("doesn't write a file that isn't there or isn't Chrome's JSON", () => {
    expect(writeGpuSetting(file(), false)).toBe(false);
    fs.writeFileSync(file(), 'not json');
    expect(writeGpuSetting(file(), false)).toBe(false);
    expect(fs.readFileSync(file(), 'utf8')).toBe('not json');
  });
});
