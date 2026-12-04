// Chrome's "Use graphics acceleration when available" switch, for Chrome's
// menu on the Picture page (the user's ask, 2026-12-04; their choice of
// switching it and restarting Chrome). Chrome keeps it in its Local State
// file (`hardware_acceleration_mode.enabled`, missing meaning on), reads it
// when it starts and writes the file again as it quits, so it's changed
// only while Chrome isn't running. Local State holds other things that
// aren't Iris's (some secret), so only that one key is ever read, and the
// rest is written back as it was.
import fs from 'node:fs';
import path from 'node:path';

/** Chrome's Local State file, for the user Windows runs as. */
export const localStateFile = (env: Record<string, string | undefined>) =>
  path.join(
    env.LOCALAPPDATA ?? '',
    'Google',
    'Chrome',
    'User Data',
    'Local State',
  );

// The file's object, or undefined if it's missing or not a JSON object.
const read = (file: string): Record<string, unknown> | undefined => {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};

/** Whether graphics acceleration is on, or undefined without the file. */
export const readGpuSetting = (file: string): boolean | undefined => {
  const state = read(file);
  if (!state) {
    return undefined;
  }
  const mode = state.hardware_acceleration_mode;
  return !(
    typeof mode === 'object' &&
    mode !== null &&
    (mode as Record<string, unknown>).enabled === false
  );
};

/**
 * Turns graphics acceleration on or off in the file (Chrome must not be
 * running), keeping everything else in it; written beside it and renamed
 * into place, so a failed write leaves it whole. Answers whether it saved.
 */
export const writeGpuSetting = (file: string, on: boolean) => {
  const state = read(file);
  if (!state) {
    return false;
  }
  const mode = state.hardware_acceleration_mode;
  state.hardware_acceleration_mode = {
    ...(typeof mode === 'object' && mode !== null ? mode : {}),
    enabled: on,
  };
  const temporary = `${file}.iris-tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(state));
    fs.renameSync(temporary, file);
    return true;
  } catch {
    fs.rmSync(temporary, { force: true });
    return false;
  }
};
