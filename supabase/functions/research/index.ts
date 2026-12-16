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

// Web research with Tavily: competitor suggestions, product pages and attribute
// values. The Tavily key is read from Supabase Vault and never reaches the browser.
const TAVILY = 'https://api.tavily.com';
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const domainOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

async function tavily(key: string, path: string, payload: unknown) {
  const res = await fetch(TAVILY + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000),
  });
  if (res.status === 401 || res.status === 403) throw new Error('key');
  if (res.status === 429 || res.status === 432 || res.status === 433) throw new Error('limit');
  if (!res.ok) throw new Error('tavily ' + res.status);
  return await res.json();
}

const results = (data: any) =>
  (Array.isArray(data?.results) ? data.results : [])
    .filter((r: any) => typeof r?.url === 'string' && r.url.startsWith('https://'))
    .map((r: any) => ({ title: clean(r.title, 140), url: r.url.slice(0, 500), snippet: clean(r.content, 600), domain: domainOf(r.url) }));


// Optional: the preferred AI provider turns raw search results into a clean list.
async function askAI(prompt: string): Promise<string | null> {
  const admin = serviceClient();
  const { data: pref } = await admin.from('api_credentials').select('provider').eq('is_preferred', true).in('provider', ['anthropic', 'openai', 'openrouter']).maybeSingle();
  if (!pref) return null;
  const { data } = await admin.rpc('read_api_secret', { p_provider: pref.provider }).maybeSingle();
  const s = data as { provider: string; model: string | null; api_key: string } | null;
  if (!s?.api_key) return null;
  try {
    if (s.provider === 'anthropic') {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': s.api_key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: s.model || 'claude-haiku-5-5', max_tokens: 1200, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(40000),
      });
      if (!res.ok) return null;
      return String((await res.json())?.content?.[0]?.text ?? '');
    }
    const url = s.provider === 'openrouter' ? 'https://openrouter.ai/api/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions';
    const model = s.model || (s.provider === 'openrouter' ? 'openrouter/free' : '');
    if (!model) return null;
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${s.api_key}`, 'content-type': 'application/json', 'X-Title': 'Giordano Tray Studio' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], max_tokens: 1200 }),
      signal: AbortSignal.timeout(40000),
    });
    if (!res.ok) return null;
    return String((await res.json())?.choices?.[0]?.message?.content ?? '');
  } catch {
    return null;
  }
}

function parseJsonArray(text: string | null): any[] {
  if (!text) return [];
  const m = text.match(/\[[\s\S]*\]/);
  try {
    const v = JSON.parse(m ? m[0] : text);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function productImages(list: unknown, title: string): string[] {
  const words = title.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const urls = (Array.isArray(list) ? list : [])
    .map((i: any) => (typeof i === 'string' ? i : i?.url))
    .filter((u: unknown): u is string => typeof u === 'string' && u.startsWith('https://') && u.length < 1000)
    .filter((u) => !/\.(svg|gif)(\?|$)|logo|icon|sprite|banner|flag|payment|avatar|placeholder|loader|social|badge/i.test(u));
  const score = (u: string) => words.filter((w) => u.toLowerCase().includes(w)).length + (/product|upload|media|catalog/i.test(u) ? 1 : 0);
  return [...new Set(urls)].sort((a, b) => score(b) - score(a)).slice(0, 12);
}

const MARKETPLACES = ['alibaba.com', 'amazon.com', 'amazon.de', 'ebay.com', 'made-in-china.com', 'indiamart.com', 'aliexpress.com', 'youtube.com', 'wikipedia.org', 'linkedin.com', 'facebook.com', 'pinterest.com'];

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  const auth = await requireRole(req, 'editor');
  if (auth instanceof Response) return auth;

  let body: Record<string, any>;
  try {
    body = await req.json();
  } catch {
    return json(req, { error: 'Invalid request' }, 400);
  }

  const { data: secret } = await serviceClient().rpc('read_api_secret', { p_provider: 'tavily' }).maybeSingle();
  const key = (secret as { api_key?: string } | null)?.api_key;
  if (!key) return json(req, { error: 'Tavily is not set up. An admin can add the key in Settings.' }, 412);

  try {
    if (body.action === 'competitors') {
      const eggs = Number(body.eggs) || 30;
      const use = clean(body.intended_use, 60) || 'chicken eggs';
      const known = (Array.isArray(body.known_domains) ? body.known_domains.slice(0, 60) : []).map((d: unknown) => clean(d, 80)).filter(Boolean);
      const queries = [
        `plastic egg tray manufacturers ${eggs} cells ${use}`,
        `reusable plastic egg trays supplier for poultry farms and hatcheries`,
      ];
      const found = (await Promise.all(
        queries.map((query) => tavily(key, '/search', { query, search_depth: 'basic', max_results: 10, exclude_domains: ['giordanoglobal.com', ...MARKETPLACES] }).then(results).catch(() => [])),
      )).flat();
      // One entry per company website.
      const byDomain = new Map<string, any>();
      for (const r of found) if (r.domain && !known.includes(r.domain) && !byDomain.has(r.domain)) byDomain.set(r.domain, r);
      const pages = [...byDomain.values()].slice(0, 14);

      const ai = parseJsonArray(
        await askAI(
          'These are web search results about plastic egg trays. List the distinct COMPANIES (manufacturers or suppliers) that sell plastic egg trays and could compete with Giordano Global. ' +
            'Use only companies that appear in the results. Skip directories, news sites, blogs and marketplaces. ' +
            'Reply with only a JSON array of objects {"name","domain","country","note"} where domain is exactly one of the result domains and note is max 12 words about what they offer.\n<results>\n' +
            JSON.stringify(pages.map((p) => ({ domain: p.domain, title: p.title, snippet: p.snippet.slice(0, 300) }))) +
            '\n</results>',
        ),
      );
      const companies = ai.length
        ? ai
            .filter((c) => typeof c?.domain === 'string' && byDomain.has(c.domain.replace(/^www\./, '')))
            .map((c) => {
              const page = byDomain.get(c.domain.replace(/^www\./, ''));
              return { name: clean(c.name, 60) || page.domain, domain: page.domain, url: page.url, country: clean(c.country, 40), note: clean(c.note, 120), source: 'ai' };
            })
        : pages.map((p) => ({
            name: clean(p.title.split(/\s[|·–-]\s/).pop() || p.domain, 60),
            domain: p.domain,
            url: p.url,
            country: '',
            note: p.snippet.slice(0, 120),
            source: 'search',
          }));
      return json(req, { companies: companies.slice(0, 10) });
    }

    if (body.action === 'product') {
      let url = typeof body.url === 'string' && body.url.startsWith('https://') ? body.url.slice(0, 500) : '';
      let title = '';
      if (!url) {
        const query = clean(body.query, 200);
        const domain = clean(body.domain, 80);
        if (!query && !domain) return json(req, { error: 'Enter a company, product name or URL' }, 400);
        const eggs = Number(body.eggs) || 30;
        const found = await tavily(key, '/search', {
          query: `${query} ${eggs} cell plastic egg tray product`.trim(),
          search_depth: 'advanced',
          max_results: 5,
          exclude_domains: ['giordanoglobal.com', ...MARKETPLACES],
          ...(domain ? { include_domains: [domain] } : {}),
        });
        const top = results(found)[0];
        if (!top) return json(req, { error: 'No product page found' }, 404);
        url = top.url;
        title = top.title;
      }
      const data = await tavily(key, '/extract', { urls: [url], extract_depth: 'advanced', format: 'text', include_images: true });
      const page = data?.results?.[0];
      if (!page?.raw_content) return json(req, { error: 'This page could not be read' }, 422);
      const text = String(page.raw_content);
      if (!title) title = clean(text.split('\n').find((l: string) => l.trim().length > 3) ?? '', 140);
      return json(req, { url, title, text: text.slice(0, 65000), images: productImages(page.images, title) });
    }

    if (body.action === 'image') {
      // Copies a chosen product photo into our own storage, so it stays available.
      const src = typeof body.url === 'string' ? body.url : '';
      if (!/^https:\/\//.test(src) || src.length > 1000) return json(req, { error: 'Invalid image address' }, 400);
      const host = domainOf(src);
      if (!host.includes('.') || /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(host)) return json(req, { error: 'Invalid image address' }, 400);
      const res = await fetch(src, { redirect: 'follow', signal: AbortSignal.timeout(12000), headers: { Accept: 'image/*' } });
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
      const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[type];
      if (!res.ok || !ext) return json(req, { error: 'Use a JPG, PNG or WebP image' }, 415);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > 2 * 1024 * 1024) return json(req, { error: 'Image is larger than 2 MB' }, 413);
      const path = `web/${crypto.randomUUID()}.${ext}`;
      const storage = serviceClient().storage.from('product-images');
      const { error } = await storage.upload(path, bytes, { contentType: type, upsert: false });
      if (error) return json(req, { error: 'Could not store the image' }, 500);
      return json(req, { url: storage.getPublicUrl(path).data.publicUrl });
    }

    if (body.action === 'attribute') {
      const attribute = clean(body.attribute, 75);
      const products = (Array.isArray(body.products) ? body.products : []).slice(0, 5);
      if (!attribute || !products.length) return json(req, { error: 'Nothing to look up' }, 400);
      const out: Record<string, unknown> = {};
      await Promise.all(
        products.map(async (p: any) => {
          const id = clean(String(p?.id ?? ''), 40);
          const name = `${clean(p?.brand, 45)} ${clean(p?.name, 60)}`.trim();
          const domain = domainOf(typeof p?.url === 'string' ? p.url : '');
          try {
            const data = await tavily(key, '/search', {
              query: `${name} egg tray ${attribute}`,
              search_depth: 'basic',
              max_results: 4,
              include_answer: 'basic',
              ...(domain ? { include_domains: [domain], include_domains_mode: 'prefer' } : {}),
            });
            out[id] = { answer: clean(data?.answer, 400), sources: results(data).slice(0, 3) };
          } catch {
            out[id] = { answer: '', sources: [] };
          }
        }),
      );
      return json(req, { values: out });
    }
  } catch (err) {
    const msg = String((err as Error).message);
    if (msg === 'key') return json(req, { error: 'The Tavily key was refused. Check it in Settings.' }, 502);
    if (msg === 'limit') return json(req, { error: 'Tavily limit reached for now. Try again later.' }, 429);
    return json(req, { error: 'Tavily did not respond' }, 502);
  }

  return json(req, { error: 'Unknown action' }, 400);
});
