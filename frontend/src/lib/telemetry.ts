import type { BuildEvent, LlmCall, Role, Selection } from './types';

/** Files named in the errors of the latest failing build. Cleared once a build passes. */
export function errorFiles(builds: BuildEvent[], files: Record<string, string>): Set<string> {
  const last = builds[builds.length - 1];
  const out = new Set<string>();
  if (!last || last.ok) return out;
  const text = last.checks.filter((c) => !c.ok).map((c) => c.errors).join('\n');
  for (const path of Object.keys(files)) {
    const name = path.split('/').pop() ?? path;
    if (text.includes(path) || new RegExp(`[\\\\/ ]${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[(:]`).test(text)) out.add(path);
  }
  return out;
}

/** Rough blended USD price per million tokens for each catalog cost tier. */
const TIER_PRICE = [0, 0.6, 4, 18];

export function estimateCost(calls: LlmCall[], selection: Selection | null): number {
  const tier = new Map<string, number>();
  if (selection) {
    for (const choice of Object.values(selection.roles)) {
      for (const c of [choice.primary, ...choice.fallbacks]) if (c) tier.set(`${c.provider}/${c.model}`, c.profile.cost);
    }
  }
  return calls.reduce((sum, c) => {
    const t = c.provider === 'ollama' ? 0 : tier.get(`${c.provider}/${c.model}`) ?? 1;
    return sum + ((c.input_tokens + c.output_tokens) / 1e6) * TIER_PRICE[Math.max(0, Math.min(3, t))];
  }, 0);
}

export const ROLE_OF_STAGE: Partial<Record<string, Role>> = { classify: 'classifier', plan: 'architect', generate: 'coder', fix: 'fixer' };
