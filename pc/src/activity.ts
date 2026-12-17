import type { WindowsPort } from './windows-port';

export interface Job {
  engine: string;
  owner: string;
  workload: string;
  project: string;
  ramMiB: number;
  gpu?: string;
  threadId?: string;
  runId?: string;
}

const label = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[\r\n]/.test(v);

function job(value: unknown): Job {
  if (!value || typeof value !== 'object') throw new Error('Invalid job');
  const { engine, owner, workload, project, ramMiB, gpu, threadId, runId } =
    value as Partial<Job>;
  if (
    !label(engine) ||
    !label(owner) ||
    !label(workload) ||
    !label(project) ||
    typeof ramMiB !== 'number' ||
    !Number.isSafeInteger(ramMiB) ||
    ramMiB < 0 ||
    (gpu !== undefined && !label(gpu)) ||
    ((threadId !== undefined || runId !== undefined) &&
      !(label(threadId) && label(runId)))
  )
    throw new Error('Invalid job');
  return { engine, owner, workload, project, ramMiB, gpu, threadId, runId };
}

export async function activity(windows: Pick<WindowsPort, 'runRouter'>) {
  try {
    const raw = await windows.runRouter(['activity']);
    if (
      raw &&
      typeof raw === 'object' &&
      'jobs' in raw &&
      Array.isArray(raw.jobs)
    )
      return {
        jobs: raw.jobs.map(job),
        ...('conflict' in raw &&
          label(raw.conflict) && { conflict: raw.conflict }),
        ...('reported' in raw &&
          label(raw.reported) && { reported: raw.reported }),
      };
  } catch {
    // Missing tools or an unreadable reservation must not look like an idle PC.
  }
  return undefined;
}
