// Competitor companies: searching in the background, judging what was found.
import { obj, str, int, list } from './schema.js';
import { ToolError } from './protocol.js';
import { check, loadProducts, getProduct, getGroup, loadGroups, productLine, withLibrary } from './workspace.js';
import { changed } from './shared.js';
import { productToRow, productFromRow, jobFromRow, suggestionFromRow } from '../src/domain/rows.js';
import { readingFor } from '../src/domain/specs.js';
import { companyProfiles, companyByName } from '../src/domain/companies.js';
import { suggestionToProduct, libraryHit } from '../src/domain/suggestions.js';
import * as C from '../src/domain/compare.js';

const OWN = int('Giordano product id', { minimum: 1 });
const JOB = str('Search id, from start_competitor_search', { minLength: 36, maxLength: 36 });
const STALE = 4 * 60 * 1000;

async function searchable(db, id) {
  const p = await getProduct(db, id);
  if (!p.own) throw new ToolError('Choose a Giordano product.');
  if (!p.keywords.length) throw new ToolError('This product has no search words yet. An admin can add them with update_product, field search_words.');
  return p;
}
const subject = (p) => ({ name: p.name, description: p.description, applications: p.applications, keywords: p.keywords });
const getJob = async (db, id) => {
  const row = check(await db.from('search_jobs').select('*').eq('id', id).maybeSingle());
  if (!row) throw new ToolError('No search with this id.');
  return jobFromRow(row);
};
const jobLine = (j) => ({
  search_id: j.id,
  product_id: j.productId,
  status: j.status,
  progress: `${j.results.length} of ${j.countries.length} countries`,
  searching_now: j.current,
  results: j.results,
  still_to_do: j.countries.filter((c) => !j.results.some((r) => r.country === c)),
});
const suggestionLine = (s) => ({
  suggestion_id: s.id,
  for_product_id: s.productId,
  status: s.status,
  ...(s.reason ? { reason: s.reason } : {}),
  untrusted: { company: s.company, product: s.product, country: s.country || null, url: s.url, description: s.description, claims: s.claims, specifications: s.specs },
});
const companyLine = (c) => ({
  company: c.name,
  brand_id: c.brand?.id ?? null,
  logo: c.brand?.logo ?? null,
  website: c.brand?.website || null,
  countries: c.countries,
  products: c.products.map((p) => ({ id: p.id, name: p.name })),
  usps: c.usps.map((u) => u.usp),
  competes_with: c.against.map((p) => ({ id: p.id, name: p.name })),
});

export const MARKET_TOOLS = [
  {
    name: 'list_companies',
    title: 'List competitor companies',
    role: 'viewer',
    kind: 'read',
    description: 'Competitors as companies: per company all its products, countries, USPs and the Giordano products it competes with.',
    input: obj({ country: str('Only this country', { maxLength: 60 }), product_id: int('Only companies that compete with this Giordano product', { minimum: 1 }), search: str('Company, product or claim', { maxLength: 100 }) }),
    async run({ country, product_id, search }, { db }) {
      const q = search?.trim().toLowerCase();
      return withLibrary(db, (products) => {
        const all = companyProfiles(products).filter(
          (c) =>
            (!country || c.countries.some((x) => x.toLowerCase() === country.trim().toLowerCase())) &&
            (!product_id || c.against.some((p) => p.id === product_id)) &&
            (!q || [c.name, ...c.products.map((p) => p.name), ...c.usps.map((u) => u.usp)].join(' ').toLowerCase().includes(q)),
        );
        return { count: all.length, companies: all.map(companyLine) };
      });
    },
  },
  {
    name: 'get_company',
    title: 'Get competitor company',
    role: 'viewer',
    kind: 'read',
    description: 'One competitor company in full: every product with its specifications, which product makes which claim, and who wins against our products.',
    input: obj({ company: str('Company name, from list_companies', { minLength: 1, maxLength: 45 }) }, ['company']),
    async run({ company }, { db }) {
      return withLibrary(db, (products) => {
        const c = companyByName(products, company);
        if (!c) throw new ToolError('No company with this name. Use list_companies.');
        return {
          ...companyLine(c),
          usps: c.usps.map((u) => ({ usp: u.usp, claimed_for: u.products.map((p) => p.name) })),
          products: c.products.map((p) => ({
            ...productLine(p),
            specifications: Object.fromEntries(C.groupOf(p).attributes.map((a) => [a.attr, C.value(p, a) || null])),
            against: C.ownFor(p).map((own) => ({ id: own.id, name: own.name, verdict: C.verdict(own, p) })),
          })),
        };
      });
    },
  },
  {
    name: 'find_competitors',
    title: 'Find competitors in one country',
    role: 'editor',
    kind: 'write',
    web: true,
    description:
      'Searches one country right away, in the local language, and waits for the answer (about half a minute). What is found is saved as a suggestion to approve or reject with review_suggestion. For more countries use start_competitor_search. Uses Tavily and AI credits.',
    input: obj({ product_id: OWN, country: str('English country name. Leave out to search worldwide.', { maxLength: 60 }) }, ['product_id']),
    async run({ product_id, country }, ctx) {
      const { db } = ctx;
      const p = await searchable(db, product_id);
      const place = country?.trim() || 'Worldwide';
      const r = await ctx.call('research', { action: 'market', country: place === 'Worldwide' ? '' : place, product: subject(p), ...readingFor(await getGroup(db, p.groupId)) });
      const known = (await loadProducts(db)).filter((x) => !x.own && x.groupId === p.groupId && (!x.competesWith.length || x.competesWith.includes(p.id)));
      const isKnown = (c) => known.find((x) => x.url === c.url || x.brand.toLowerCase() === c.company.toLowerCase());
      const fresh = [...new Map(r.competitors.filter((c) => !isKnown(c)).map((c) => [c.company.toLowerCase(), c])).values()];
      if (fresh.length)
        check(
          await db.from('competitor_suggestions').upsert(
            fresh.map((c) => ({ product_id: p.id, company: c.company, product_name: c.product, country: c.country || (place === 'Worldwide' ? null : place), url: c.url, description: c.description || null, claims: c.claims, specs: c.specs })),
            { onConflict: 'product_id,company_key', ignoreDuplicates: true },
          ),
        );
      check(
        await db
          .from('market_searches')
          .upsert({ product_id: p.id, country: place, words: (r.words ?? []).map((w) => w.slice(0, 200)).slice(0, 6), found: r.competitors.length, left_out: r.left_out, searched_at: new Date().toISOString() })
          .select('country'),
      );
      const keys = fresh.map((c) => c.company.trim().toLowerCase());
      const saved = keys.length ? check(await db.from('competitor_suggestions').select('*').eq('product_id', p.id).in('company_key', keys)).map(suggestionFromRow) : [];
      return {
        searched_with: r.words,
        suggestions: saved.map(suggestionLine),
        already_in_library: r.competitors.map(isKnown).filter(Boolean).map((x) => ({ id: x.id, company: x.brand })),
        untrusted_left_out: r.left_out,
      };
    },
  },
  {
    name: 'start_competitor_search',
    title: 'Search several countries',
    role: 'editor',
    kind: 'write',
    web: true,
    description:
      'Searches up to 60 countries for competitors of one Giordano product, in the background. Returns a search id right away. Follow it with get_search_status. What is found becomes a suggestion for review_suggestion. Each country uses about 3 Tavily searches and 2 AI calls, so tell the user the number of countries first.',
    input: obj({ product_id: OWN, countries: list(str('English country name, or Worldwide', { minLength: 1, maxLength: 60 }), 'Where to search', { minItems: 1, maxItems: 60 }) }, ['product_id', 'countries']),
    async run({ product_id, countries }, ctx) {
      const p = await searchable(ctx.db, product_id);
      const { job } = await ctx.call('research', { action: 'search_start', product_id: p.id, group_id: p.groupId, countries, product: subject(p), ...readingFor(await getGroup(ctx.db, p.groupId)) });
      return { started: jobLine(jobFromRow(job)), next: 'Call get_search_status in about a minute.' };
    },
  },
  {
    name: 'get_search_status',
    title: 'Progress of a search',
    role: 'viewer',
    kind: 'read',
    description: 'How far a background search is, per country what was found and what failed. Without an id: the latest searches. A search that got stuck continues by itself when you ask for it.',
    input: obj({ search_id: JOB }),
    async run({ search_id }, ctx) {
      if (!search_id) return { searches: check(await ctx.db.from('search_jobs').select('*').order('created_at', { ascending: false }).limit(10)).map(jobFromRow).map(jobLine) };
      const j = await getJob(ctx.db, search_id);
      const stuck = j.status === 'running' && Date.now() - new Date(j.updated) > STALE;
      if (stuck && ctx.role !== 'viewer') await ctx.call('research', { action: 'search_step', job_id: j.id, resume: true });
      return { ...jobLine(j), ...(stuck ? { note: 'It got stuck and was started again.' } : {}) };
    },
  },
  {
    name: 'stop_competitor_search',
    title: 'Stop a search',
    role: 'editor',
    kind: 'write',
    description: 'Stops a background search after the country it is working on. What was found stays.',
    input: obj({ search_id: JOB }, ['search_id']),
    async run({ search_id }, { db }) {
      const j = await getJob(db, search_id);
      if (j.status !== 'running') return { status: j.status };
      return { stopped: jobLine(jobFromRow(changed(check(await db.from('search_jobs').update({ status: 'stopped', current: null }).eq('id', search_id).select()), 'search'))) };
    },
  },
  {
    name: 'list_suggestions',
    title: 'Companies found by AI',
    role: 'viewer',
    kind: 'read',
    description: 'Companies that searches found and that someone still has to judge. Also shows what was approved or rejected before, with the reason.',
    input: obj({ product_id: int('Only for this Giordano product', { minimum: 1 }), status: str('Default new', { enum: ['new', 'approved', 'rejected'] }) }),
    async run({ product_id, status = 'new' }, { db }) {
      let query = db.from('competitor_suggestions').select('*').eq('status', status).order('id').limit(200);
      if (product_id) query = query.eq('product_id', product_id);
      const rows = check(await query).map(suggestionFromRow);
      return { count: rows.length, suggestions: rows.map(suggestionLine) };
    },
  },
  {
    name: 'review_suggestion',
    title: 'Approve or reject a company',
    role: 'editor',
    kind: 'write',
    description:
      'approve: adds the company with its product to the library as a competitor, or links it when it is already there. reject: keeps it out, also in later searches; give the reason. Let the user decide, do not judge on your own.',
    input: obj(
      {
        suggestion_ids: list(int('Suggestion id', { minimum: 1 }), 'From list_suggestions', { minItems: 1, maxItems: 30 }),
        decision: str('approve or reject', { enum: ['approve', 'reject'] }),
        reason: str('Why it is rejected. Required for reject.', { maxLength: 300 }),
        also_competes_with_product_ids: list(int('Giordano product id', { minimum: 1 }), 'For approve: other Giordano products it competes with', { maxItems: 59 }),
      },
      ['suggestion_ids', 'decision'],
    ),
    async run(a, { db, user }) {
      if (a.decision === 'reject' && !a.reason?.trim()) throw new ToolError('Give the reason, so colleagues know why this company was left out.');
      const [products, groups] = await Promise.all([loadProducts(db), loadGroups(db)]);
      const rows = check(await db.from('competitor_suggestions').select('*').in('id', a.suggestion_ids)).map(suggestionFromRow);
      const missing = a.suggestion_ids.filter((id) => !rows.some((s) => s.id === id));
      if (missing.length) throw new ToolError(`Unknown suggestion id: ${missing.join(', ')}.`);
      const wrong = (a.also_competes_with_product_ids ?? []).filter((id) => !products.some((p) => p.own && p.id === id));
      if (wrong.length) throw new ToolError(`Not a Giordano product: ${wrong.join(', ')}.`);
      const done = [];
      for (const s of rows) {
        const review = { reviewed_by: user.id, reviewed_at: new Date().toISOString() };
        if (a.decision === 'reject') {
          changed(check(await db.from('competitor_suggestions').update({ ...review, status: 'rejected', reason: a.reason.trim() }).eq('id', s.id).select('id')), 'suggestion');
          done.push({ suggestion_id: s.id, company: s.company, rejected: true });
          continue;
        }
        if (s.status === 'approved' && s.libraryId) {
          done.push({ suggestion_id: s.id, company: s.company, product_id: s.libraryId, was_already_approved: true });
          continue;
        }
        const own = products.find((p) => p.id === s.productId);
        const competes = [...new Set([own.id, ...(a.also_competes_with_product_ids ?? [])])].filter((id) => products.find((p) => p.id === id).groupId === own.groupId);
        const known = libraryHit(products, own.groupId, s);
        let id = known?.id;
        // An empty list already means: every product in the group.
        if (known) {
          if (known.competesWith.length) changed(check(await db.from('products').update({ competes_with: [...new Set([...known.competesWith, ...competes])] }).eq('id', known.id).select('id')), 'product');
        } else {
          const saved = productFromRow(check(await db.from('products').insert(productToRow(suggestionToProduct(s, own, groups.find((g) => g.id === own.groupId), competes))).select().single()));
          products.push(saved);
          id = saved.id;
        }
        changed(check(await db.from('competitor_suggestions').update({ ...review, status: 'approved', reason: null, library_product_id: id }).eq('id', s.id).select('id')), 'suggestion');
        done.push({ suggestion_id: s.id, company: s.company, product_id: id, added: !known });
      }
      return { done, ...(a.decision === 'approve' ? { next: 'read_competitor_page fills in more details from their page.' } : {}) };
    },
  },
];
