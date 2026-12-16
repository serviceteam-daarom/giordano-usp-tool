// Live model list from OpenRouter. The endpoint is public, so no key is needed
// to browse models; the key itself only lives on the server (Supabase Vault).
const MODELS_URL = 'https://openrouter.ai/api/v1/models';
let cache = null;

const isZero = (v) => v === undefined || v === null || Number(v) === 0;

export function isFree(m) {
  return m.id === 'openrouter/free' || m.id.endsWith(':free') || (isZero(m.pricing?.prompt) && isZero(m.pricing?.completion) && isZero(m.pricing?.request));
}

/** Price per million input tokens, for display. */
export function priceLabel(m) {
  if (isFree(m)) return 'Free';
  const perMillion = Number(m.pricing?.prompt ?? 0) * 1e6;
  return perMillion ? '$' + (perMillion < 1 ? perMillion.toFixed(2) : perMillion.toFixed(perMillion < 10 ? 1 : 0)) + ' / M tokens' : 'Paid';
}

export async function loadOpenRouterModels(force = false) {
  if (cache && !force) return cache;
  const res = await fetch(MODELS_URL, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error('OpenRouter is not reachable right now.');
  const { data } = await res.json();
  cache = (data ?? [])
    .filter((m) => m?.id && (m.architecture?.output_modalities ?? ['text']).includes('text'))
    .map((m) => ({ id: m.id, name: (m.name || m.id).replace(/\s*\(free\)$/i, ''), context: m.context_length, pricing: m.pricing }))
    .sort((a, b) => isFree(b) - isFree(a) || (a.id === 'openrouter/free' ? -1 : b.id === 'openrouter/free' ? 1 : a.name.localeCompare(b.name)));
  return cache;
}
