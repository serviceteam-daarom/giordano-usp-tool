// Self-contained so it can also be pasted into the Supabase dashboard editor.
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

// CORS is limited to the origins in ALLOWED_ORIGINS (comma separated),
// for example: https://serviceteam-daarom.github.io,http://localhost:5173
const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] ?? 'null',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export function preflight(req: Request): Response | null {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);
  return null;
}


type Role = 'viewer' | 'editor' | 'admin';

// Works with the new API keys (JSON dictionaries) and the legacy keys.
function projectKey(kind: 'publishable' | 'secret'): string {
  const json = Deno.env.get(kind === 'publishable' ? 'SUPABASE_PUBLISHABLE_KEYS' : 'SUPABASE_SECRET_KEYS');
  if (json) {
    try {
      const keys = JSON.parse(json);
      const key = keys.default ?? Object.values(keys)[0];
      if (typeof key === 'string' && key) return key;
    } catch {
      // fall back to the legacy key below
    }
  }
  return Deno.env.get(kind === 'publishable' ? 'SUPABASE_ANON_KEY' : 'SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

// Checks the caller's JWT and role in the database. Returns an error response
// when the caller may not use the function.
export async function requireRole(req: Request, role: Role): Promise<{ client: SupabaseClient } | Response> {
  const header = req.headers.get('Authorization') ?? '';
  if (!header.startsWith('Bearer ')) return json(req, { error: 'Sign in first' }, 401);

  const client = createClient(Deno.env.get('SUPABASE_URL')!, projectKey('publishable'), {
    global: { headers: { Authorization: header } },
    auth: { persistSession: false },
  });

  const { data: user, error: userError } = await client.auth.getUser();
  if (userError || !user?.user) return json(req, { error: 'Session expired' }, 401);

  const { data: allowed, error } = await client.rpc('has_role', { min_role: role });
  if (error || allowed !== true) return json(req, { error: 'You do not have access to this action' }, 403);

  return { client };
}

export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, projectKey('secret'), {
    auth: { persistSession: false },
  });
}

// Reads a public product page on the server, so the browser is not blocked by
// CORS. Only https pages on public hosts, with a size and time limit.

const MAX_BYTES = 2_000_000;
const MAX_SITEMAP_BYTES = 12_000_000; // a sitemap with every language can be large
const MAX_REDIRECTS = 3;

function isPrivateIp(host: string): boolean {
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v6 = host.replace(/^\[|\]$/g, '').toLowerCase();
  return v6 === '::1' || v6 === '::' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80') ||
    v6.startsWith('::ffff:');
}

async function safeUrl(input: unknown): Promise<URL | null> {
  if (typeof input !== 'string' || input.length > 500) return null;
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
  if (!host.includes('.') || host.endsWith('.local') || host.endsWith('.internal') || host === 'localhost') return null;
  if (isPrivateIp(host)) return null;
  try {
    const addresses = [
      ...(await Deno.resolveDns(host, 'A').catch(() => [])),
      ...(await Deno.resolveDns(host, 'AAAA').catch(() => [])),
    ];
    if (addresses.some(isPrivateIp)) return null;
  } catch {
    // DNS lookups are not available in every runtime; the checks above still apply.
  }
  return url;
}

async function readLimited(res: Response, max = MAX_BYTES): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.length;
  }
  return new TextDecoder().decode(all);
}

/** Addresses in a sitemap, or in a sitemap index. */
function sitemap(xml: string, startsWith: string) {
  const one = (part: string, tag: string) => part.match(new RegExp(`<${tag}>\\s*(?:<!\\[CDATA\\[)?\\s*([^<\\]]+)`))?.[1].trim().replace(/&amp;/g, '&') ?? null;
  const entries: { url: string; lastmod: string | null; image: string | null }[] = [];
  let total = 0;
  for (const m of xml.matchAll(/<(url|sitemap)>([\s\S]*?)<\/\1>/g)) {
    const url = one(m[2], 'loc');
    if (!url?.startsWith('https://')) continue;
    total++;
    if (entries.length < 2000 && url.startsWith(startsWith)) entries.push({ url, lastmod: one(m[2], 'lastmod'), image: one(m[2], 'image:loc') });
  }
  return { is_index: /<sitemapindex/.test(xml.slice(0, 2000)), total, entries };
}

function toText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, '\n')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s*\n\s*/g, '\n')
    .trim()
    .slice(0, 65000);
}

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;

  const auth = await requireRole(req, 'editor');
  if (auth instanceof Response) return auth;

  let body: { url?: unknown; starts_with?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(req, { error: 'Invalid request' }, 400);
  }

  let url = await safeUrl(body.url);
  if (!url) return json(req, { error: 'Use a public https address' }, 400);

  try {
    let res: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      res = await fetch(url, {
        redirect: 'manual',
        headers: { 'User-Agent': 'TrayStudio/1.0 (+product comparison)', Accept: 'text/html,text/plain,application/xml,text/xml' },
        signal: AbortSignal.timeout(/\.xml$/i.test(url.pathname) ? 25000 : 8000),
      });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!next) break;
      await res.body?.cancel();
      const checked = await safeUrl(new URL(next, url).href);
      if (!checked) return json(req, { error: 'The page redirects to an address that is not allowed' }, 400);
      url = checked;
    }
    if (!res || !res.ok) return json(req, { error: 'Page unavailable' }, 502);
    const type = res.headers.get('content-type') ?? '';
    if (/(application|text)\/xml|application\/(rss|atom)\+xml/.test(type)) {
      const found = sitemap(await readLimited(res, MAX_SITEMAP_BYTES), typeof body.starts_with === 'string' ? body.starts_with.slice(0, 500) : '');
      if (!found.total) return json(req, { error: 'This XML file is not a sitemap' }, 422);
      return json(req, { url: url.href, sitemap: found });
    }
    if (!/text\/(html|plain)|application\/xhtml/.test(type)) {
      await res.body?.cancel();
      return json(req, { error: 'This address is not a web page' }, 415);
    }
    const html = await readLimited(res);
    const text = toText(html);
    const tag = html.match(/<meta[^>]+property=["']og:image["'][^>]*>/i)?.[0].match(/content=["']([^"']+)/i)?.[1];
    const image = tag?.startsWith('https://') ? tag.replace(/&amp;/g, '&').slice(0, 1000) : null;
    if (text.length < 50) return json(req, { error: 'The page has no readable text' }, 422);
    return json(req, { text, url: url.href, image });
  } catch {
    return json(req, { error: 'Page unavailable' }, 502);
  }
});
