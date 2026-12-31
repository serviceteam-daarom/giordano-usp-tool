// In-memory stand-in for @supabase/supabase-js, used by `npm run dev:mock`
// to work on the interface without a Supabase project. Never part of a build.
import seed from './mock-data.json';

let nextId = 1000;
const db = structuredClone(seed);
for (const t of ['share_opens', 'competitor_suggestions', 'search_jobs', 'change_log']) db[t] ??= [];
db.brands ??= [...new Set(db.products.map((p) => p.brand))].map((name, i) => {
  const list = db.products.filter((p) => p.brand === name);
  return { id: i + 1, name, is_own: list[0].is_own, logo_path: { 'Giordano Global': 'img/brands/giordano.png', Baoyanchengxiang: 'img/brands/bypc.webp', Kuhl: 'img/brands/kuhl.png' }[name] ?? null, website: null, country: list[0].country ?? null };
});
const link = (row) => {
  let b = db.brands.find((x) => x.name.toLowerCase() === row.brand.toLowerCase());
  if (!b) db.brands.push((b = { id: nextId++, name: row.brand, is_own: !!row.is_own, country: row.country ?? null }));
  row.brand_id = b.id;
};
db.products.forEach(link);
db.grants = [{ client: { id: 'c1', name: 'Claude' }, scopes: ['email'], granted_at: '2026-12-28T09:00:00Z' }];
globalThis.mockDb = db; // to simulate changes made elsewhere
let session = null;
const listeners = new Set();
const emit = (event) => listeners.forEach((fn) => fn(event, session));
const user = { id: 'u-admin', email: 'demo@daar-om.nl' };

// A small version of the history the database keeps.
function logChange(table, row, action, patch) {
  if (!['products', 'product_groups', 'comparisons', 'brands'].includes(table)) return;
  const columns = Object.keys(patch ?? {}).filter((k) => JSON.stringify(patch[k]) !== JSON.stringify(row[k]));
  if (action === 'update' && !columns.length) return;
  db.change_log.push({ id: nextId++, table_name: table, row_id: String(row.id), label: row.name, action, changed_columns: columns, before: structuredClone(row), after: patch ? Object.fromEntries(columns.map((k) => [k, patch[k]])) : null, changed_by_name: 'Demo Admin', changed_at: new Date().toISOString() });
}

/** Does one country every two seconds, like the server does in the background. */
function searchJob(body) {
  const job = { id: crypto.randomUUID(), product_id: body.product_id, countries: body.countries, status: 'running', current: body.countries[0], results: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
  db.search_jobs.unshift(job);
  const step = async () => {
    if (job.status !== 'running') return;
    const country = body.countries[job.results.length];
    const r = await found({ action: 'market', country: country === 'Worldwide' ? '' : country });
    if (country === 'France') job.results.push({ country, found: 0, added: 0, error: 'The AI provider did not give a usable answer.' });
    else {
      const fresh = r.competitors.filter((c) => !db.competitor_suggestions.some((s) => s.product_id === body.product_id && s.company === c.company));
      fresh.forEach((c) => db.competitor_suggestions.push({ id: nextId++, product_id: body.product_id, company: c.company, product_name: c.product, country: c.country || null, url: c.url, description: c.description, claims: c.claims, specs: c.specs, status: 'new', created_at: new Date().toISOString() }));
      db.market_searches.push({ product_id: body.product_id, country, words: r.words, found: r.competitors.length, left_out: r.left_out, searched_at: new Date().toISOString() });
      job.results.push({ country, found: r.competitors.length, added: fresh.length });
    }
    job.current = body.countries[job.results.length] ?? null;
    job.updated_at = new Date().toISOString();
    if (!job.current) job.status = 'done';
    else setTimeout(step, 2000);
  };
  setTimeout(step, 2000);
  return job;
}

class Query {
  constructor(table) {
    this.table = table;
    this.filters = [];
    this.op = 'select';
    this.payload = null;
    this.one = false;
  }
  select() { return this; }
  order(col, o) { this.desc = o?.ascending === false; return this; }
  limit() { return this; }
  upsert(row) { this.op = 'upsert'; this.payload = row; return this; }
  eq(col, val) { this.filters.push((r) => r[col] === val); return this; }
  in(col, vals) { this.filters.push((r) => vals.includes(r[col])); return this; }
  insert(row) { this.op = 'insert'; this.payload = row; return this; }
  update(patch) { this.op = 'update'; this.payload = patch; return this; }
  delete() { this.op = 'delete'; return this; }
  single() { this.one = true; return this; }
  maybeSingle() { this.one = true; return this; }
  then(resolve) {
    const rows = db[this.table];
    let data;
    if (this.op === 'upsert') {
      const old = rows.find((r) => r.product_id === this.payload.product_id && r.country === this.payload.country);
      if (old) Object.assign(old, this.payload);
      else rows.push(this.payload);
      data = [this.payload];
    } else if (this.op === 'insert') {
      const row = { id: ['comparisons', 'shares'].includes(this.table) ? crypto.randomUUID() : nextId++, created_at: new Date().toISOString(), expires_at: '2027-03-28T00:00:00Z', ...this.payload };
      if (this.table === 'products') link(row);
      rows.push(row);
      // Kept in this tab, so the link for a customer can be opened in mock mode too.
      if (this.table === 'shares') sessionStorage.setItem('mockShares', JSON.stringify({ ...JSON.parse(sessionStorage.getItem('mockShares') ?? '{}'), [row.id]: row.content }));
      data = [row];
    } else {
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op !== 'select') hit.forEach((r) => logChange(this.table, r, this.op, this.payload));
      if (this.op === 'update') hit.forEach((r) => Object.assign(r, this.payload));
      if (this.op === 'update' && this.table === 'products') hit.forEach(link);
      if (this.op === 'update' && this.table === 'brands' && this.payload.name) db.products.forEach((p) => p.brand_id === hit[0]?.id && (p.brand = this.payload.name));
      if (this.op === 'delete') db[this.table] = rows.filter((r) => !hit.includes(r));
      data = this.desc ? [...hit].reverse() : hit;
    }
    resolve({ data: this.one ? structuredClone(data[0] ?? null) : structuredClone(data), error: null });
  }
}

// A few invented companies, enough to try every screen of the search.
async function found({ action, country, url, product }) {
  await new Promise((r) => setTimeout(r, 400));
  if (action === 'details')
    return { url, title: 'PT-30', text: 'Tray weight: 0.132 kg', read_by_ai: true, images: ['img/products/bypc-30-cell.webp', 'img/products/eco-filler-flat.webp'], company: product ? '' : 'Plasteggtray', product: 'PT-30', country: 'Spain', description: 'Reusable tray for 30 eggs, made for farms and packing stations.', claims: ['Recyclable', 'Easy to wash', 'Fast delivery'], specs: { 'Tray weight': '132 g', 'Eggs per tray': '30', Footprint: '30 x 30 cm', Warranty: '2 years' } };
  return {
    words: ['eggs ' + country],
    competitors: country === 'Germany' ? [] : [{ company: 'Trays of ' + (country || 'the World'), product: 'PT-30', country, url: 'https://trays.example/' + country, description: 'Maker of reusable trays.', claims: ['Stackable', 'Virgin plastic'], specs: { 'Eggs per tray': '30', 'Tray weight': '0.139 kg' } }],
    left_out: [{ name: 'Paper Trays, pulp tray', reason: 'Paper pulp for single use.', url: 'https://paper.example/' + country }],
  };
}

export function createClient() {
  return {
    auth: {
      onAuthStateChange(fn) {
        listeners.add(fn);
        setTimeout(() => fn('INITIAL_SESSION', session), 0);
        return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } };
      },
      async signInWithPassword({ email }) {
        if (!email.endsWith('@daar-om.nl') && !email.endsWith('@giordanoglobal.com')) return { error: { message: 'Invalid login credentials' } };
        session = { user: { ...user, email } };
        emit('SIGNED_IN');
        return { data: { session }, error: null };
      },
      async signInWithOAuth({ options }) { location.assign(options.redirectTo + '?google=demo'); return { error: null }; },
      async signUp() { return { data: {}, error: null }; },
      async resetPasswordForEmail() { return { error: null }; },
      async updateUser() { return { error: null }; },
      async getSession() { return { data: { session } }; },
      oauth: {
        async getAuthorizationDetails(id) {
          if (id === 'expired') return { data: null, error: { message: 'not found' } };
          return { data: { authorization_id: id, redirect_uri: id === 'odd' ? 'https://unknown.example/cb' : 'https://claude.ai/api/mcp/auth_callback', client: { id: 'c1', name: 'Claude' }, scope: 'email profile' }, error: null };
        },
        async approveAuthorization() { return { data: { redirect_url: location.pathname + '?code=demo' }, error: null }; },
        async denyAuthorization() { return { data: { redirect_url: location.pathname + '?error=access_denied' }, error: null }; },
        async listGrants() { return { data: db.grants, error: null }; },
        async revokeGrant({ clientId }) { db.grants = db.grants.filter((g) => g.client.id !== clientId); return { data: {}, error: null }; },
      },
      async signOut() { session = null; emit('SIGNED_OUT'); return { error: null }; },
    },
    from: (table) => new Query(table),
    async rpc(name, args) {
      if (name === 'current_app_role') return { data: new URLSearchParams(location.search).get('role') || 'admin', error: null };
      if (name === 'open_share') return { data: JSON.parse(sessionStorage.getItem('mockShares') ?? '{}')[args.p_id] ?? null, error: null };
      if (name === 'restore_version') {
        const h = db.change_log.find((x) => x.id === args.p_id);
        const row = db[h.table_name].find((r) => String(r.id) === h.row_id);
        logChange(h.table_name, row ?? h.before, row ? 'update' : 'insert', h.before);
        if (row) Object.assign(row, h.before);
        else db[h.table_name].push(h.before);
        return { data: h.label, error: null };
      }
      if (name === 'list_api_credentials') return { data: db.api_credentials, error: null };
      if (name === 'admin_save_api_credential') {
        db.api_credentials = db.api_credentials.filter((c) => c.provider !== args.p_provider);
        if (args.p_preferred) db.api_credentials.forEach((c) => (c.is_preferred = false));
        db.api_credentials.push({ provider: args.p_provider, display_name: args.p_display_name, model: args.p_model, key_hint: '…' + args.p_key.slice(-4), is_preferred: args.p_preferred });
      }
      if (name === 'admin_delete_api_credential') db.api_credentials = db.api_credentials.filter((c) => c.provider !== args.p_provider);
      if (name === 'admin_set_user_access') Object.assign(db.profiles.find((p) => p.id === args.p_user), { role: args.p_role, disabled: args.p_disabled });
      return { data: null, error: null };
    },
    storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
    functions: {
      invoke: async (name, { body } = {}) =>
        name === 'read-page' && /\.xml$/.test(body.url)
          ? { data: { url: body.url, sitemap: { entries: (globalThis.mockSitemap ?? [{ url: 'https://giordanoglobal.com/products/transport/piedmont-coop/', lastmod: '2026-12-30', image: 'https://giordanoglobal.com/a.webp' }, { url: 'https://giordanoglobal.com/products/transport/new-crate/', lastmod: '2026-12-20', image: null }]).filter((e) => e.url.startsWith(body.starts_with)) } }, error: null }
          : name === 'research' && body.action === 'logo'
          ? { data: { url: 'img/brands/bypc.webp' }, error: null }
          : name === 'research' && body.action === 'search_start'
          ? { data: { job: searchJob(body) }, error: null }
          : name === 'research' && body.action === 'translate'
          ? { data: { translations: Object.fromEntries(body.texts.map((t) => [t, 'NL ' + t])) }, error: null }
          : name === 'research' && body.action === 'market' && body.country === 'France'
          ? { data: null, error: { message: 'x', context: { json: async () => ({ error: 'The AI provider did not give a usable answer.' }) } } }
          : name === 'research'
          ? {
              data:
                body.action === 'market' || body.action === 'details'
                  ? await found(body)
                  : body.action === 'product'
                    ? {
                        url: body.url || 'https://' + (body.domain || 'plasteggtray.example') + '/trays/pt-30',
                        title: (body.query || 'PT-30') + ' 30 Cell Egg Tray | Shop',
                        text: 'Egg tray for 30 eggs. Tray weight: 0.132 kg. Material: made from recycled polypropylene for long life. Size 30 x 30 x 4.8 cm. UV stabilised. Suitable for chicken eggs from 50 to 70 g. Stackable and washable.',
                        images: ['img/products/kuhl-stk-30.webp', 'img/products/bypc-30-cell.webp', 'img/products/eco-filler-flat.webp'],
                      }
                    : body.action === 'image'
                      ? { url: body.url }
                    : { values: Object.fromEntries(body.products.map((p) => [p.id, { answer: 'The ' + p.name + ' is UV-stabilised according to the product page.', sources: [{ url: 'https://example.com/p', domain: 'example.com', title: 'x', snippet: 'UV stabilised plastic' }] }])) },
              error: null,
            }
          : name === 'admin-users'
          ? { data: { link: 'https://mock.supabase.co/auth/v1/verify?token=demo&type=' + (body.action === 'invite' ? 'invite' : 'recovery'), email: body.email ?? 'sales@giordanoglobal.com' }, error: null }
          : { data: null, error: { message: 'Not available in mock mode' } },
    },
  };
}
