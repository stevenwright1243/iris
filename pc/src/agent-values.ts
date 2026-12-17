// Validate identifiers at the phone, T3 and Python boundaries.
export class Conflict extends Error {}
export const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
export const id = (v: unknown): v is string =>
  typeof v === 'string' && /^[\w][\w.@+:-]{0,199}$/.test(v);
export const modelId = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[\w][\w .@+:/()-]{0,299}$/.test(v) &&
  !v.includes(':/');
export const revisionOf = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
