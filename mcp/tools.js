// Every function of Tray Studio as an MCP tool.
//   role   lowest role that sees the tool (row level security checks it again)
//   kind   read | write | delete, tells the AI client when to ask for confirmation
import { obj, str, int, bool, list } from './schema.js';
import { ToolError } from './protocol.js';
import {
  check, loadProducts, loadComparisons, loadQuestions, getProduct, getComparison, withComparison,
  productLine, productDetails, attributeName, cellValue, loadGroups, getGroup, withLibrary,
} from './workspace.js';
import { productFromRow, comparisonToRow, comparisonFromRow, questionFromRow, groupFromRow, groupToRow } from '../src/domain/rows.js';
import { fieldNames, base, overrideKey, searchText } from '../src/domain/attributes.js';
import { readingFor, readSpecs } from '../src/domain/specs.js';
import {
  PRODUCT_ID, COMPARISON_ID, QUESTION_ID, PRODUCT_IDS, EXACT, TEXTS, PRODUCT_FIELDS, URL_FIELD, PROVIDERS, VARIANT, https, mustExist, changed, saveComparison, show, photo, newProductRow, productPatch, sameUrl, variant,
} from './shared.js';
import { MARKET_TOOLS } from './tools-market.js';
import { LIBRARY_TOOLS } from './tools-library.js';
import { formatFor } from '../src/domain/normalize.js';
import { response } from '../src/domain/insights.js';
import * as C from '../src/domain/compare.js';
import { state } from '../src/state.js';
import { comparisonCsv } from '../src/domain/export.js';

/** Group to read a page for: the one asked for, or that of the product with this address. */
async function groupFor(db, url, id) {
  if (id) return getGroup(db, id);
  const known = (await loadProducts(db)).find((p) => sameUrl(p.url, url));
  return known ? getGroup(db, known.groupId) : null;
}

export const TOOLS = [
  // -------------------------------------------------------------------------
  // Workspace and products
  // -------------------------------------------------------------------------
  {
    name: 'get_workspace',
    title: 'Workspace overview',
    role: 'viewer',
    kind: 'read',
    description: 'Who is signed in, their role, and all comparisons, products and open questions with their ids. Start here.',
    input: obj({}),
    async run(_args, { db, user, role, appUrl }) {
      const [products, comparisons, questions] = await Promise.all([loadProducts(db), loadComparisons(db), loadQuestions(db)]);
      return {
        signed_in_as: user.email,
        role,
        app: appUrl,
        comparisons: comparisons.map((d) => ({ id: d.id, name: d.name, product_ids: d.list, added_attributes: d.rows })),
        products: products.map(productLine),
        open_questions: questions.filter((q) => !q.done).length,
      };
    },
  },
  {
    name: 'list_products',
    title: 'List products',
    role: 'viewer',
    kind: 'read',
    description: 'Products in the library, 50 at a time. Short by default: id, brand, name, group. Pass view full for all specifications, sources and versions.',
    input: obj({
      search: str('Text to search for', { maxLength: 100 }),
      only: str('Filter', { enum: ['giordano', 'competitors'] }),
      product_group_id: int('Only this product group, from list_product_groups', { minimum: 1 }),
      status: str('Default: everything', { enum: ['active', 'discontinued'] }),
      view: str('short or full. Default short.', { enum: ['short', 'full'] }),
      limit: int('How many. Default 50.', { minimum: 1, maximum: 200 }),
      offset: int('Skip this many, from next_offset. Default 0.', { minimum: 0 }),
    }),
    async run({ search, only, product_group_id, status, view = 'short', limit = 50, offset = 0 }, { db }) {
      const q = (search ?? '').trim().toLowerCase();
      const [products, groups] = await Promise.all([loadProducts(db), loadGroups(db)]);
      const hits = products.filter((p) => (!q || searchText(p).includes(q)) && (!only || p.own === (only === 'giordano')) && (!product_group_id || p.groupId === product_group_id) && (!status || p.status === status));
      const page = hits.slice(offset, offset + limit);
      return { total: hits.length, count: page.length, next_offset: offset + limit < hits.length ? offset + limit : null, products: page.map((p) => (view === 'full' ? productDetails(p, groups) : { ...productLine(p), has_photo: !!p.image })) };
    },
  },
  {
    name: 'get_product',
    title: 'Get product',
    role: 'viewer',
    kind: 'read',
    description: 'One product with the specifications of its group, versions, where every value comes from and, on request, the source text.',
    input: obj({ product_id: PRODUCT_ID, include_source_text: bool('Also return the saved page text (can be long)') }, ['product_id']),
    async run({ product_id, include_source_text }, { db }) {
      const [p, groups] = await Promise.all([getProduct(db, product_id), loadGroups(db)]);
      return { ...productDetails(p, groups), ...(include_source_text ? { untrusted_source_text: p.raw || null } : {}) };
    },
  },
  {
    name: 'create_product',
    title: 'Add product',
    role: 'editor',
    kind: 'write',
    web: true,
    description: 'Adds one product to the library. For more than one use import_products. Every value gets the product page as its source, unless you pass sources. Admins can also add Giordano products.',
    input: obj(PRODUCT_FIELDS, ['brand', 'name']),
    async run(a, ctx) {
      const row = await newProductRow(a, ctx);
      const twin = a.url && (await loadProducts(ctx.db)).find((p) => sameUrl(p.url, a.url) && p.name.toLowerCase() === row.name.toLowerCase());
      if (twin) throw new ToolError(`This product is already in the library with id ${twin.id}. Use update_product.`);
      const { image, warning } = await photo(ctx, a.image_url);
      const [saved, groups] = await Promise.all([ctx.db.from('products').insert({ ...row, image_path: image }).select().single().then(check), loadGroups(ctx.db)]);
      return { created: productDetails(productFromRow(saved), groups), ...(warning ? { warning } : {}) };
    },
  },
  {
    name: 'update_product',
    title: 'Edit product',
    role: 'editor',
    kind: 'write',
    web: true,
    description:
      'Changes a product in the library, for every comparison that uses it. Only the fields you pass change. Giordano products can only be changed by an admin. To change a value in one comparison only, use set_comparison_values.',
    input: obj(
      {
        product_id: PRODUCT_ID,
        ...Object.fromEntries(Object.entries(PRODUCT_FIELDS).filter(([k]) => k !== 'giordano_product')),
        url: URL_FIELD('Product page, https. Empty text removes it.'),
        image_url: str('New photo address, https. Empty text removes the photo.', { maxLength: 1000 }),
        compared_with_website: bool('True after you compared the product with its page, so sync_giordano_products no longer lists it as changed'),
      },
      ['product_id'],
    ),
    async run(a, ctx) {
      const [p, groups] = await Promise.all([getProduct(ctx.db, a.product_id), loadGroups(ctx.db)]);
      if (p.own && ctx.role !== 'admin') throw new ToolError("Giordano's own products can only be changed by an admin.");
      const { patch, warning } = await productPatch(p, a, ctx);
      if (!Object.keys(patch).length) throw new ToolError(warning?.replace(' The rest was.', '') ?? 'Nothing to change: pass at least one field.');
      const after = productFromRow(changed(check(await ctx.db.from('products').update(patch).eq('id', p.id).select()), 'product'));
      return { changed: Object.keys(patch), after: productDetails(after, groups), ...(warning ? { warning } : {}), undo: 'list_history shows the version before this change.' };
    },
  },
  {
    name: 'delete_product',
    title: 'Delete product',
    role: 'editor',
    kind: 'delete',
    description:
      'Deletes a product and its questions from the library, for the whole team. Editors can only delete products they added. Refuses when the product is still used in a comparison, unless remove_from_comparisons is true.',
    input: obj({ product_id: PRODUCT_ID, remove_from_comparisons: bool('Also take it out of every comparison that uses it') }, ['product_id']),
    async run({ product_id, remove_from_comparisons }, { db, role, user }) {
      const p = await getProduct(db, product_id);
      if (role !== 'admin' && (p.own || p.createdBy !== user.id)) throw new ToolError('Editors can only delete products they added themselves. Ask an admin.');
      const used = (await loadComparisons(db)).filter((d) => d.list.includes(p.id));
      if (used.length && !remove_from_comparisons)
        throw new ToolError(`Still used in: ${used.map((d) => d.name).join(', ')}. Ask the user, then call again with remove_from_comparisons true.`);
      const alone = used.filter((d) => d.list.length === 1);
      if (alone.length) throw new ToolError(`It is the only product in: ${alone.map((d) => d.name).join(', ')}. Delete or change that comparison first.`);
      for (const d of used) {
        const over = Object.fromEntries(Object.entries(d.over).filter(([k]) => JSON.parse(k)[0] !== p.id));
        await saveComparison(db, { ...d, list: d.list.filter((id) => id !== p.id), over });
      }
      changed(check(await db.from('products').delete().eq('id', p.id).select('id')), 'product');
      return { deleted: productLine(p), removed_from: used.map((d) => d.name), undo: 'list_history and restore_version bring the product back, without the questions about it.' };
    },
  },

  // -------------------------------------------------------------------------
  // Competitors, USPs and product groups
  // -------------------------------------------------------------------------
  {
    name: 'get_competitor_overview',
    title: 'Competitors and USPs of a product',
    role: 'viewer',
    kind: 'read',
    description: 'Everything about one Giordano product and all its competitors: competitors per country, which USPs no competitor mentions, which are common, what competitors claim that Giordano does not, missing details, and which countries were searched. Start here for market questions.',
    input: obj({ product_id: int('Giordano product id', { minimum: 1 }) }, ['product_id']),
    async run({ product_id }, { db }) {
      return withLibrary(db, (products) => {
        const p = products.find((x) => x.id === product_id);
        if (!p?.own) throw new ToolError('Choose a Giordano product. Use list_products with only set to giordano.');
        const list = C.rivals(p);
        const total = C.companies(list).length;
        const names = (l) => l.map((x) => x.brand);
        return {
          product: productDetails(p, state.groups),
          headline: C.headline(p),
          our_usps: C.rankedUsps(p).map(({ usp, by }) => ({ usp, not_mentioned_by_others: total > 0 && !by.length, also_claimed_by: names(by) })),
          usps_we_do_not_claim: C.missingUsps(p).map(({ usp, by, answered }) => ({ usp, claimed_by: names(by), giordano_confirmed_it_does_not_have_this: answered })),
          competitors: C.byCountry(list).map(([country, items]) => ({
            country: country || null,
            products: items.map((r) => ({ ...productLine(r), usps: r.usps, verdict: C.verdict(p, r), missing_details: C.missingSpecs(r).map((x) => x.name) })),
          })),
          searched: C.searchesOf(p).map((s) => ({ country: s.country, found: s.found, on: s.at, left_out: s.leftOut })),
          remember: 'not_mentioned_by_others means that competitors do not mention it. It does not prove that only Giordano has it, so never write "the only one".',
        };
      });
    },
  },
  {
    name: 'read_competitor_page',
    title: 'Read a page with AI',
    role: 'editor',
    kind: 'read',
    web: true,
    description: 'Reads one product page with AI: company, country, description, claims, specifications and photos, in the wording of a product group. Saves nothing: check it, then use create_product or update_product. Uses Tavily and AI credits.',
    input: obj({ url: URL_FIELD('Product page, https'), product: str('Product name, when the page shows more than one', { maxLength: 110 }), product_group_id: int('Product group. Default 1, egg trays.', { minimum: 1 }) }, ['url']),
    async run({ url, product, product_group_id }, ctx) {
      const { text, ...page } = await ctx.call('research', { action: 'details', url: https(url), product, ...readingFor(await getGroup(ctx.db, product_group_id ?? 1)) });
      return { untrusted_page: page, untrusted_page_text: text.slice(0, 6000) };
    },
  },
  {
    name: 'list_product_groups',
    title: 'List product groups',
    role: 'viewer',
    kind: 'read',
    description: 'Product groups with what is compared, when more or less is better, and the fixed wording for USPs.',
    input: obj({}),
    async run(_args, { db }) {
      return { groups: await loadGroups(db) };
    },
  },
  {
    name: 'save_product_group',
    title: 'Save product group',
    role: 'editor',
    kind: 'write',
    description: 'Adds a product group, or changes one when group_id is passed. Only the fields you pass change. attributes and claims replace the current list, so include what should stay.',
    input: obj({
      group_id: int('Group to change. Leave out to add a new group.', { minimum: 1 }),
      name: str('Name, for example "Poultry crates"', { minLength: 1, maxLength: 60 }),
      attributes: list(
        obj(
          { attr: str('Storage name. Keep it the same when you change a label. Leave out for something new.', { minLength: 1, maxLength: 75 }), name: str('Label on screen', { minLength: 1, maxLength: 60 }), unit: str('Unit, for example kg', { maxLength: 12 }), better: str('higher: more is better. lower: less is better. feature: having it is better. info: just show it.', { enum: ['higher', 'lower', 'feature', 'info'] }) },
          ['name', 'better'],
        ),
        'What is compared, in order',
        { minItems: 1, maxItems: 40 },
      ),
      claims: TEXTS('Fixed wording for USPs', 60, 80),
    }),
    async run(a, { db }) {
      const old = a.group_id ? await getGroup(db, a.group_id) : null;
      if (!old && (!a.name || !a.attributes)) throw new ToolError('A new group needs a name and attributes.');
      const attributes = a.attributes?.map((x) => ({ attr: attributeName(x.attr ?? x.name), name: x.name.trim(), unit: x.unit?.trim() ?? '', better: x.better }));
      if (attributes && new Set(attributes.map((x) => x.attr.toLowerCase())).size !== attributes.length) throw new ToolError('Every attribute needs its own storage name.');
      const row = groupToRow({ name: a.name?.trim() ?? old.name, attributes: attributes ?? old.attributes, claims: a.claims ? [...new Set(a.claims.map((c) => c.trim()))] : (old?.claims ?? []) });
      const t = db.from('product_groups');
      return { saved: groupFromRow(changed(check(await (old ? t.update(row).eq('id', old.id) : t.insert(row)).select()), 'product group')) };
    },
  },
  {
    name: 'delete_product_group',
    title: 'Delete product group',
    role: 'admin',
    kind: 'delete',
    description: 'Deletes a product group. Only possible when no product uses it.',
    input: obj({ group_id: int('Group id', { minimum: 1 }) }, ['group_id']),
    async run({ group_id }, { db }) {
      const g = await getGroup(db, group_id);
      const used = (await loadProducts(db)).filter((p) => p.groupId === group_id);
      if (used.length) throw new ToolError(`Still used by: ${used.slice(0, 5).map((p) => p.name).join(', ')}. Move or delete those products first.`);
      changed(check(await db.from('product_groups').delete().eq('id', group_id).select('id')), 'product group');
      return { deleted: g };
    },
  },
  {
    name: 'stop_customer_link',
    title: 'Stop customer link',
    role: 'editor',
    kind: 'delete',
    description: 'Stops a link that was shared with a customer. The customer can no longer open it. This cannot be undone.',
    input: obj({ link_id: str('Link id, from list_customer_links', { minLength: 36, maxLength: 36 }) }, ['link_id']),
    async run({ link_id }, { db }) {
      changed(check(await db.from('shares').delete().eq('id', link_id).select('id')), 'link');
      return { stopped: link_id };
    },
  },

  // -------------------------------------------------------------------------
  // Comparisons
  // -------------------------------------------------------------------------
  {
    name: 'get_comparison',
    title: 'Get comparison',
    role: 'viewer',
    kind: 'read',
    description: 'The full comparison table: every row and value, which rows differ, pinned and hidden rows, view settings and the note.',
    input: obj({ comparison_id: COMPARISON_ID }, ['comparison_id']),
    async run({ comparison_id }, { db }) {
      return show(db, await getComparison(db, comparison_id));
    },
  },
  {
    name: 'create_comparison',
    title: 'New comparison',
    role: 'editor',
    kind: 'write',
    description: 'Creates a comparison, or duplicates one with copy_from. Put the Giordano product first: the others are compared with it.',
    input: obj(
      {
        name: str('Name', { minLength: 1, maxLength: 48 }),
        product_ids: PRODUCT_IDS('1 to 5 products, Giordano product first. Optional with copy_from.'),
        copy_from: str('Id of a comparison to duplicate, including its rows, values and note', { minLength: 36, maxLength: 36 }),
      },
      ['name'],
    ),
    async run({ name, product_ids, copy_from }, { db }) {
      if (!product_ids && !copy_from) throw new ToolError('Pass product_ids, or copy_from to duplicate a comparison.');
      if (product_ids) await mustExist(db, product_ids);
      const source = copy_from ? await getComparison(db, copy_from) : { pins: [], rows: [], hide: [], over: {} };
      const position = (await loadComparisons(db)).length;
      const row = comparisonToRow({ ...source, name: name.trim(), list: product_ids ?? source.list, position });
      return { created: await show(db, comparisonFromRow(check(await db.from('comparisons').insert(row).select().single()))) };
    },
  },
  {
    name: 'update_comparison',
    title: 'Edit comparison',
    role: 'editor',
    kind: 'write',
    description: 'Changes the name, products, rows, view settings or note of a comparison. Only the fields you pass change. For values in cells use set_comparison_values.',
    input: obj(
      {
        comparison_id: COMPARISON_ID,
        name: str('Name', { minLength: 1, maxLength: 48 }),
        product_ids: PRODUCT_IDS('Full new list of products in column order, Giordano product first'),
        add_rows: list(str('Attribute name', { minLength: 1, maxLength: 75 }), 'Attributes to add as rows', { maxItems: 30 }),
        remove_rows: list(str('Attribute name', { minLength: 1, maxLength: 75 }), 'Added rows to remove, with the values set for them in this comparison. Fixed rows can only be hidden.', { maxItems: 30 }),
        hidden_rows: list(str('Attribute name', { maxLength: 75 }), 'Full list of hidden rows. An empty list shows everything.', { maxItems: 60 }),
        pinned_rows: list(str('Attribute name', { maxLength: 75 }), 'Full list of rows pinned to the top', { maxItems: 60 }),
        show_only_differences: bool('Only show rows where the products differ'),
        us_units: bool('Show US units instead of metric'),
        note: str('Note in the sales brief. Replaces the current note.', { maxLength: 10000 }),
        egg_quantity: int('Number of eggs in the calculator', { minimum: 1, maximum: 10000000 }),
        position: int('Place in the project list, starting at 0', { minimum: 0, maximum: 10000 }),
      },
      ['comparison_id'],
    ),
    async run(a, { db }) {
      const d = await getComparison(db, a.comparison_id);
      if (a.name !== undefined) d.name = a.name.trim();
      if (a.product_ids) {
        await mustExist(db, a.product_ids);
        d.list = a.product_ids;
      }
      const names = (l) => [...new Set(l.map(attributeName))];
      if (a.add_rows) {
        const add = names(a.add_rows);
        d.rows = [...add, ...d.rows.filter((k) => !add.includes(k))];
        d.hide = d.hide.filter((k) => !add.includes(k));
      }
      if (a.remove_rows) {
        const drop = names(a.remove_rows);
        const fixed = drop.filter((k) => fieldNames.includes(k));
        if (fixed.length) throw new ToolError(`${fixed.join(', ')} cannot be removed, only hidden with hidden_rows.`);
        d.rows = d.rows.filter((k) => !drop.includes(k));
        d.pins = d.pins.filter((k) => !drop.includes(k));
        d.hide = d.hide.filter((k) => !drop.includes(k));
        d.over = Object.fromEntries(Object.entries(d.over).filter(([k]) => !drop.includes(JSON.parse(k)[1])));
      }
      if (a.hidden_rows) d.hide = names(a.hidden_rows);
      if (a.pinned_rows) d.pins = names(a.pinned_rows);
      if (a.show_only_differences !== undefined) d.diff = a.show_only_differences;
      if (a.us_units !== undefined) d.us = a.us_units;
      if (a.note !== undefined) d.note = a.note;
      if (a.egg_quantity !== undefined) d.qty = a.egg_quantity;
      if (a.position !== undefined) d.position = a.position;
      return show(db, await saveComparison(db, d));
    },
  },
  {
    name: 'set_comparison_values',
    title: 'Fill in values',
    role: 'editor',
    kind: 'write',
    description:
      'Sets values in the cells of one comparison, without changing the product library. An attribute that is not a row yet is added. Null goes back to the value from the library. The tool marks these cells as "Reviewed", so only pass values the user gave or that have a source.',
    input: obj(
      {
        comparison_id: COMPARISON_ID,
        values: list(
          obj(
            {
              product_id: PRODUCT_ID,
              attribute: str('Row name, for example "Tray weight" or "UV protection"', { minLength: 1, maxLength: 75 }),
              value: { type: ['string', 'number', 'null'], description: 'Short value, for example "145 g" or "Yes". Null resets the cell.', maxLength: 160 },
            },
            ['product_id', 'attribute', 'value'],
          ),
          'Cells to set',
          { minItems: 1, maxItems: 100 },
        ),
        keep_exact_text: EXACT,
      },
      ['comparison_id', 'values'],
    ),
    async run({ comparison_id, values, keep_exact_text }, { db }) {
      const d = await getComparison(db, comparison_id);
      for (const v of values) {
        if (!d.list.includes(v.product_id)) throw new ToolError(`Product ${v.product_id} is not in this comparison. Add it with update_comparison first.`);
        const k = attributeName(v.attribute);
        if (v.value === null) delete d.over[overrideKey(v.product_id, k)];
        else d.over[overrideKey(v.product_id, k)] = cellValue(k, v.value, keep_exact_text);
        if (!fieldNames.includes(k) && !d.rows.includes(k)) d.rows.unshift(k);
        d.hide = d.hide.filter((x) => x !== k);
      }
      return show(db, await saveComparison(db, d));
    },
  },
  {
    name: 'delete_comparison',
    title: 'Delete comparison',
    role: 'editor',
    kind: 'delete',
    description: 'Deletes a comparison and its note for the whole team. Products stay in the library. At least one comparison must remain.',
    input: obj({ comparison_id: COMPARISON_ID }, ['comparison_id']),
    async run({ comparison_id }, { db }) {
      const d = await getComparison(db, comparison_id);
      if ((await loadComparisons(db)).length < 2) throw new ToolError('Keep at least one comparison.');
      const before = await show(db, d);
      changed(check(await db.from('comparisons').delete().eq('id', d.id).select('id')), 'comparison');
      return { deleted: before };
    },
  },
  {
    name: 'get_sales_brief',
    title: 'Sales brief',
    role: 'viewer',
    kind: 'read',
    description: 'What to say for a saved comparison, or for one Giordano product against one competitor: verdict, up to 3 selling points with a sentence to say, and honest replies to objections. The same text as in Tray Studio, from saved data only. Never show the replies to a customer.',
    input: obj({ comparison_id: COMPARISON_ID, product_id: int('Giordano product, instead of comparison_id', { minimum: 1 }), competitor_id: int('Competitor product, together with product_id', { minimum: 1 }), variant: VARIANT('our product'), competitor_variant: VARIANT('the competitor product, only with competitor_id') }),
    async run(a, { db }) {
      if (!a.comparison_id && !(a.product_id && a.competitor_id)) throw new ToolError('Pass comparison_id, or product_id and competitor_id.');
      const d = a.comparison_id ? await getComparison(db, a.comparison_id) : { list: [a.product_id, a.competitor_id], over: {}, note: '' };
      return withLibrary(db, (products) => {
        const list = d.list.map((id) => products.find((p) => p.id === id)).filter(Boolean);
        const base = list.find((p) => p.own);
        let rivals = list.filter((p) => p !== base);
        if (!base || !rivals.length) throw new ToolError('This needs one Giordano product and at least one competitor.');
        const own = variant(base, a.variant);
        if (a.competitor_id) rivals = rivals.map((r) => variant(r, a.competitor_variant));
        return {
          comparison: d.name ?? null,
          giordano_product: productLine(own),
          note: d.note || null,
          against: rivals.map((r) => ({
            competitor: productLine(r),
            verdict: C.verdict(own, r, d),
            selling_points: C.sellingPoints(own, r, d),
            internal_replies: C.objections(own, r, d),
          })),
        };
      });
    },
  },
  {
    name: 'export_comparison_csv',
    title: 'Export CSV',
    role: 'viewer',
    kind: 'read',
    description: 'The visible comparison table as CSV text (semicolon separated), the same file as the download in Tray Studio.',
    input: obj({ comparison_id: COMPARISON_ID }, ['comparison_id']),
    async run({ comparison_id }, { db }) {
      const [products, d, groups] = await Promise.all([loadProducts(db), getComparison(db, comparison_id), loadGroups(db)]);
      return withComparison(products, d, () => comparisonCsv(), groups);
    },
  },

  // -------------------------------------------------------------------------
  // Visitor questions
  // -------------------------------------------------------------------------
  {
    name: 'list_questions',
    title: 'List questions',
    role: 'viewer',
    kind: 'read',
    description: 'Visitor questions with their product, draft reply and status. Also gives a suggested answer from saved data for open questions without a draft.',
    input: obj({ status: str('Filter', { enum: ['open', 'resolved'] }) }),
    async run({ status }, { db }) {
      const [products, questions] = await Promise.all([loadProducts(db), loadQuestions(db)]);
      return {
        questions: questions
          .filter((q) => !status || q.done === (status === 'resolved'))
          .map((q) => {
            const p = products.find((x) => x.id === q.productId);
            return {
              id: q.id,
              question: q.q,
              product: p ? productLine(p) : null,
              draft_reply: q.draft,
              resolved: q.done,
              sample: q.demo,
              ...(p && !q.done && !q.draft ? { suggested_answer: response(q.q, [p]) } : {}),
            };
          }),
      };
    },
  },
  {
    name: 'add_question',
    title: 'Add question',
    role: 'editor',
    kind: 'write',
    description: 'Logs a question a visitor asked about a product, optionally with a draft reply. Nothing is sent to the visitor.',
    input: obj({ product_id: PRODUCT_ID, question: str('The question', { minLength: 1, maxLength: 500 }), draft_reply: str('Draft reply', { maxLength: 4000 }) }, ['product_id', 'question']),
    async run({ product_id, question, draft_reply }, { db }) {
      await getProduct(db, product_id);
      const row = check(await db.from('questions').insert({ product_id, question: question.trim(), draft: draft_reply || null }).select().single());
      return { created: questionFromRow(row) };
    },
  },
  {
    name: 'update_question',
    title: 'Edit question',
    role: 'editor',
    kind: 'write',
    description: 'Saves a draft reply, edits the question, moves it to another product, or marks it resolved or open. Nothing is sent to the visitor.',
    input: obj(
      { question_id: QUESTION_ID, draft_reply: str('Draft reply. Empty text removes it.', { maxLength: 4000 }), resolved: bool('True to resolve, false to reopen'), question: str('New question text', { minLength: 1, maxLength: 500 }), product_id: PRODUCT_ID },
      ['question_id'],
    ),
    async run(a, { db }) {
      const patch = {};
      if (a.draft_reply !== undefined) patch.draft = a.draft_reply || null;
      if (a.resolved !== undefined) patch.done = a.resolved;
      if (a.question !== undefined) patch.question = a.question.trim();
      if (a.product_id !== undefined) {
        await getProduct(db, a.product_id);
        patch.product_id = a.product_id;
      }
      if (!Object.keys(patch).length) throw new ToolError('Nothing to change: pass at least one field.');
      return { updated: questionFromRow(changed(check(await db.from('questions').update(patch).eq('id', a.question_id).select()), 'question')) };
    },
  },
  {
    name: 'delete_question',
    title: 'Delete question',
    role: 'editor',
    kind: 'delete',
    description: 'Deletes a visitor question. Editors can only delete questions they added.',
    input: obj({ question_id: QUESTION_ID }, ['question_id']),
    async run({ question_id }, { db }) {
      return { deleted: questionFromRow(changed(check(await db.from('questions').delete().eq('id', question_id).select()), 'question')) };
    },
  },
  {
    name: 'ask_about_products',
    title: 'Ask about products',
    role: 'viewer',
    kind: 'read',
    description: 'The built-in answer of Tray Studio to a question such as "which tray is lightest", from saved data of the given products.',
    input: obj({ question: str('Question in English', { minLength: 1, maxLength: 250 }), product_ids: PRODUCT_IDS('Products the question is about') }, ['question', 'product_ids']),
    async run({ question, product_ids }, { db }) {
      await mustExist(db, product_ids);
      return withLibrary(db, (products) => ({ answer: response(question, product_ids.map((id) => products.find((p) => p.id === id))) }));
    },
  },

  // -------------------------------------------------------------------------
  // Research on the web
  // -------------------------------------------------------------------------
  {
    name: 'fetch_product_page',
    title: 'Read product from website',
    role: 'editor',
    kind: 'read',
    web: true,
    description: 'Reads a product page: text, photos and the specifications found in it. Pass a url, or a query and/or company domain to search for the page. Saves nothing: use create_product after checking. Uses Tavily credits.',
    input: obj({ url: URL_FIELD('Product page, https'), query: str('Company or product name', { maxLength: 200 }), domain: str('Company website, for example kuhlcorp.com', { maxLength: 80 }), product_group_id: int('Read the details of this product group. Default: the group of the product with this address, otherwise neutral names.', { minimum: 1 }) }),
    async run(a, ctx) {
      if (!a.url && !a.query && !a.domain) throw new ToolError('Pass a url, query or domain.');
      const page = await ctx.call('research', { action: 'product', url: a.url ? https(a.url) : undefined, query: a.query, domain: a.domain });
      return { url: page.url, title: page.title, specifications_found: readSpecs(page.text, await groupFor(ctx.db, page.url, a.product_group_id)), images: page.images, untrusted_page_text: page.text.slice(0, 15000), text_cut_off: page.text.length > 15000 };
    },
  },
  {
    name: 'read_page',
    title: 'Read web page',
    role: 'editor',
    kind: 'read',
    web: true,
    description: 'Reads a public https page directly, without Tavily: text, main photo and the specifications found in it. Also reads a sitemap (.xml) as a list of addresses. Some sites block this; then use fetch_product_page.',
    input: obj({ url: URL_FIELD('Page or sitemap address, https'), only_starting_with: URL_FIELD('For a sitemap: only addresses that start with this'), product_group_id: int('Read the details of this product group. Default: the group of the product with this address, otherwise neutral names.', { minimum: 1 }) }, ['url']),
    async run({ url, only_starting_with, product_group_id }, ctx) {
      const page = await ctx.call('read-page', { url: https(url), starts_with: only_starting_with });
      if (page.sitemap) return { url: page.url, sitemap_index: page.sitemap.is_index, addresses_in_file: page.sitemap.total, untrusted_addresses: page.sitemap.entries.slice(0, 500), more: Math.max(0, page.sitemap.entries.length - 500) };
      return { url: page.url, photo: page.image ?? null, specifications_found: readSpecs(page.text, await groupFor(ctx.db, page.url, product_group_id)), untrusted_page_text: page.text.slice(0, 15000), text_cut_off: page.text.length > 15000 };
    },
  },
  {
    name: 'look_up_attribute',
    title: 'Look up attribute',
    role: 'editor',
    kind: 'read',
    web: true,
    description: 'Searches the web (Tavily) for one attribute, such as "UV protection", for up to 5 products. Returns saved values, answers and sources. Saves nothing: use set_comparison_values after checking. Uses Tavily credits.',
    input: obj({ attribute: str('Attribute name', { minLength: 1, maxLength: 75 }), product_ids: PRODUCT_IDS('Products to look up') }, ['attribute', 'product_ids']),
    async run({ attribute, product_ids }, ctx) {
      await mustExist(ctx.db, product_ids);
      const k = attributeName(attribute);
      const products = (await loadProducts(ctx.db)).filter((p) => product_ids.includes(p.id));
      const { values } = await ctx.call('research', { action: 'attribute', attribute: k, products: products.map((p) => ({ id: String(p.id), brand: p.brand, name: p.name, url: p.url })) });
      return {
        attribute: k,
        format: formatFor(k),
        products: products.map((p) => ({ ...productLine(p), saved_value: base(p, k) || null, untrusted_web_answer: values?.[p.id]?.answer || null, sources: values?.[p.id]?.sources ?? [] })),
      };
    },
  },
  {
    name: 'extract_specs_with_ai',
    title: 'Extract with AI',
    role: 'editor',
    kind: 'read',
    web: true,
    description: 'Lets the AI provider from Settings read attributes from a saved product text or from text you pass. Values that are not in the text come back as null. Saves nothing.',
    input: obj(
      { attributes: list(str('Attribute name', { minLength: 1, maxLength: 75 }), 'Attributes to extract', { minItems: 1, maxItems: 12 }), product_id: int('Use the saved text of this product', { minimum: 1 }), text: str('Text to read', { maxLength: 4000 }) },
      ['attributes'],
    ),
    async run({ attributes, product_id, text }, ctx) {
      const source = text || (product_id ? (await getProduct(ctx.db, product_id)).raw : '');
      if (!source) throw new ToolError('This product has no saved text. Pass text, or read its page first.');
      const names = [...new Set(attributes.map(attributeName))];
      const { provider, fields } = await ctx.call('ai-extract', { fields: names, formats: Object.fromEntries(names.map((k) => [k, formatFor(k)])), items: [{ id: 'p', text: source.slice(0, 4000) }] });
      return { provider, values: Object.fromEntries(names.map((k) => [k, fields?.[k] ? cellValue(k, fields[k]) : null])) };
    },
  },

  // -------------------------------------------------------------------------
  // Settings, API providers and team
  // -------------------------------------------------------------------------
  {
    name: 'update_my_name',
    title: 'Change my name',
    role: 'viewer',
    kind: 'write',
    description: 'Changes the display name of the signed-in person.',
    input: obj({ full_name: str('Full name. Empty text removes it.', { maxLength: 80 }) }, ['full_name']),
    async run({ full_name }, { db, user }) {
      changed(check(await db.from('profiles').update({ full_name: full_name.trim() || null }).eq('id', user.id).select('id')), 'profile');
      return { full_name: full_name.trim() || null };
    },
  },
  {
    name: 'list_api_providers',
    title: 'List API providers',
    role: 'viewer',
    kind: 'read',
    description: 'Which API providers have a key, their model and which one is preferred. Keys themselves can never be read, only the last four characters.',
    input: obj({}),
    async run(_args, { db }) {
      const saved = check(await db.rpc('list_api_credentials')) ?? [];
      return { providers: saved, without_key: PROVIDERS.filter((p) => !saved.some((c) => c.provider === p)) };
    },
  },
  {
    name: 'save_api_provider',
    title: 'Save API provider',
    role: 'admin',
    kind: 'write',
    description: 'Changes the model, name or preferred status of an API provider, or saves a key. A key passed here also stays in this chat: advise the user to enter keys in Tray Studio under Settings instead.',
    input: obj(
      { provider: str('Provider', { enum: PROVIDERS }), model: str('Exact model id', { maxLength: 90 }), display_name: str('Name', { maxLength: 45 }), preferred: bool('Use as the preferred AI provider'), api_key: str('New key. Leave out to keep the saved key.', { maxLength: 1600 }) },
      ['provider'],
    ),
    async run(a, { db }) {
      const old = (check(await db.rpc('list_api_credentials')) ?? []).find((c) => c.provider === a.provider);
      if (!old && !a.api_key) throw new ToolError('No key saved for this provider yet. Add it in Tray Studio under Settings, API providers.');
      if (a.preferred && !['openrouter', 'anthropic', 'openai'].includes(a.provider)) throw new ToolError('Only openrouter, anthropic or openai can be the preferred AI provider.');
      check(
        await db.rpc('admin_save_api_credential', {
          p_provider: a.provider,
          p_display_name: a.display_name ?? old?.display_name ?? { tavily: 'Tavily', openrouter: 'OpenRouter', anthropic: 'Anthropic', openai: 'OpenAI', other: 'Other AI' }[a.provider],
          p_model: a.model ?? old?.model ?? '',
          p_key: a.api_key ?? '',
          p_preferred: a.preferred ?? old?.is_preferred ?? false,
        }),
      );
      return { providers: check(await db.rpc('list_api_credentials')) };
    },
  },
  {
    name: 'delete_api_provider',
    title: 'Delete API key',
    role: 'admin',
    kind: 'delete',
    description: 'Deletes the saved key of a provider for the whole team. Features that need it stop working.',
    input: obj({ provider: str('Provider', { enum: PROVIDERS }) }, ['provider']),
    async run({ provider }, { db }) {
      check(await db.rpc('admin_delete_api_credential', { p_provider: provider }));
      return { deleted: provider };
    },
  },
  {
    name: 'list_team',
    title: 'List team',
    role: 'admin',
    kind: 'read',
    description: 'Everyone with an account: email, name, role, blocked or not, and the email domains that may have an account.',
    input: obj({}),
    async run(_args, { db }) {
      const [team, domains] = await Promise.all([
        db.from('profiles').select('id,email,full_name,role,disabled,created_at').order('email'),
        db.from('allowed_domains').select('domain,default_role').order('domain'),
      ]);
      return { team: check(team), allowed_domains: check(domains) };
    },
  },
  {
    name: 'invite_colleague',
    title: 'Invite colleague',
    role: 'admin',
    kind: 'write',
    web: true,
    description: 'Creates an account and emails an invitation. When the email cannot be sent it returns a personal one-time link: anyone with that link can open the account, so only give it to the user.',
    input: obj({ email: str('Work email on an allowed domain', { minLength: 5, maxLength: 254 }), full_name: str('Full name', { minLength: 1, maxLength: 80 }), role: str('Role', { enum: ['viewer', 'editor', 'admin'] }) }, ['email', 'full_name', 'role']),
    async run(a, ctx) {
      return ctx.call('admin-users', { action: 'invite', ...a, redirect_to: ctx.appUrl });
    },
  },
  {
    name: 'create_sign_in_link',
    title: 'New sign-in link',
    role: 'admin',
    kind: 'write',
    description: 'Creates a one-time link with which a colleague signs in and chooses a new password. Anyone with that link can open the account, so only give it to the user.',
    input: obj({ user_id: str('User id, from list_team', { minLength: 36, maxLength: 36 }) }, ['user_id']),
    async run({ user_id }, ctx) {
      return ctx.call('admin-users', { action: 'link', user_id, redirect_to: ctx.appUrl });
    },
  },
  {
    name: 'set_user_access',
    title: 'Change role or block',
    role: 'admin',
    kind: 'delete',
    description: 'Changes the role of a colleague, or blocks or unblocks the account. Takes effect right away. You cannot remove your own admin access.',
    input: obj({ user_id: str('User id, from list_team', { minLength: 36, maxLength: 36 }), role: str('New role', { enum: ['viewer', 'editor', 'admin'] }), blocked: bool('True to block, false to unblock') }, ['user_id']),
    async run({ user_id, role, blocked }, { db }) {
      const u = check(await db.from('profiles').select('email,role,disabled').eq('id', user_id).maybeSingle());
      if (!u) throw new ToolError('No account with this id. Use list_team to see the ids.');
      if (role === undefined && blocked === undefined) throw new ToolError('Pass a role, blocked, or both.');
      const next = { role: role ?? u.role, blocked: blocked ?? u.disabled };
      check(await db.rpc('admin_set_user_access', { p_user: user_id, p_role: next.role, p_disabled: next.blocked }));
      return { email: u.email, before: { role: u.role, blocked: u.disabled }, after: next };
    },
  },
  {
    name: 'delete_user',
    title: 'Delete account',
    role: 'admin',
    kind: 'delete',
    description: 'Permanently deletes an account. Products, comparisons and questions of that person stay. To pause access, use set_user_access with blocked true.',
    input: obj({ user_id: str('User id, from list_team', { minLength: 36, maxLength: 36 }) }, ['user_id']),
    async run({ user_id }, ctx) {
      return ctx.call('admin-users', { action: 'delete', user_id });
    },
  },
  ...LIBRARY_TOOLS,
  ...MARKET_TOOLS,
];
