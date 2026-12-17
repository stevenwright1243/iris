import { id, modelId, record } from './agent-values';
import type { AgentSettings, HostedModel } from './contract';
import type { WindowsPort } from './windows-port';

export async function inventory(
  run: WindowsPort['runRouter'],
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

// The router can only encode Codex reasoningEffort. Other providers can
// still use their own default. Never translate an unrelated option by name.
export function hostedCatalog(raw: unknown) {
  const hosted: HostedModel[] = [];
  const notices: string[] = [];
  if (Array.isArray(raw))
    for (const provider of raw) {
      if (
        !record(provider) ||
        provider.enabled !== true ||
        !id(provider.instanceId)
      )
        continue;
      const name = provider.instanceId;
      const age = Date.now() - Date.parse(String(provider.checkedAt));
      if (
        provider.status !== 'ready' ||
        provider.installed !== true ||
        provider.authenticated !== true ||
        provider.modelsRetained ||
        !Array.isArray(provider.models) ||
        !provider.models.length
      ) {
        notices.push(
          `${name} unavailable. Check sign-in and provider status in T3.`,
        );
        continue;
      }
      if (!Number.isFinite(age) || age < -60000 || age > 30 * 60000) {
        notices.push(`${name} catalog is stale. Refresh the provider in T3.`);
        continue;
      }
      if (provider.modelsIncomplete)
        notices.push(`${name} lists only some models.`);
      for (const entry of provider.models) {
        if (
          !record(entry) ||
          !modelId(entry.slug) ||
          !/^[\w./:@+-]{1,200}$/.test(entry.slug) ||
          entry.isCustom !== false
        )
          continue;
        const descriptors = record(entry.capabilities)
          ? entry.capabilities.optionDescriptors
          : undefined;
        const efforts = ['default'];
        if (name === 'codex' && Array.isArray(descriptors)) {
          const selector = descriptors.find(
            (d: unknown) =>
              record(d) && d.id === 'reasoningEffort' && d.type === 'select',
          );
          if (record(selector) && Array.isArray(selector.options))
            for (const option of selector.options)
              if (
                record(option) &&
                id(option.id) &&
                [
                  'minimal',
                  'low',
                  'medium',
                  'high',
                  'xhigh',
                  'max',
                  'ultra',
                ].includes(option.id)
              )
                efforts.push(option.id);
        }
        hosted.push({ provider: name, model: entry.slug, efforts });
      }
    }
  if (!hosted.length)
    notices.push(
      'No current T3 models. Saved preferences remain in place. You can still follow the parent.',
    );
  return { hosted, notices };
}
