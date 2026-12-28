// Every function of Tray Studio as an MCP tool.
//   role   lowest role that sees the tool (row level security checks it again)
//   kind   read | write | delete, tells the AI client when to ask for confirmation
import { obj, str, int, bool, list } from './schema.js';
import { ToolError } from './protocol.js';
import {
  check, loadProducts, loadComparisons, loadQuestions, getProduct, getComparison, withComparison,
  productLine, productDetails, table, attributeName, cellValue, toSpecifications,
} from './workspace.js';
import { productToRow, productFromRow, comparisonToRow, comparisonFromRow, questionFromRow } from '../src/domain/rows.js';
import { FIELDS, fieldNames, extraNames, base, extract, overrideKey, searchText } from '../src/domain/attributes.js';
import { normalize, formatFor } from '../src/domain/normalize.js';
import { points, summary, response } from '../src/domain/insights.js';
import { comparisonCsv, trayTotals } from '../src/domain/export.js';
import { safeUrl } from '../src/lib/format.js';

const PRODUCT_ID = int('Product id, from list_products', { minimum: 1 });
const COMPARISON_ID = str('Comparison id, from get_workspace', { minLength: 36, maxLength: 36 });
const QUESTION_ID = int('Question id, from list_questions', { minimum: 1 });
const PRODUCT_IDS = (text) => list(PRODUCT_ID, text, { minItems: 1, maxItems: 5 });
const EXACT = bool('Store text values exactly as given instead of shortening them to the fixed notation. Default false.');
const SPECS = {
  type: 'object',
  description:
    `Attribute name to value. Fixed attributes: ${FIELDS.map((f) => `${f.label} (${formatFor(f.label)})`).join('; ')}. ` +
    `Any other name is stored as an extra attribute, for example ${extraNames.join(', ')}. Use null to clear a value.`,
  additionalProperties: { type: ['string', 'number', 'null'], maxLength: 200 },
};
const URL_FIELD = (text) => str(text, { maxLength: 500 });
const PROVIDERS = ['tavily', 'openrouter', 'anthropic', 'openai', 'other'];

const https = (url) => {
  const u = safeUrl(url);
  if (!u) throw new ToolError('Use a full https:// address.');
  return u;
};

async function mustExist(db, ids) {
  if (new Set(ids).size !== ids.length) throw new ToolError('A product can only be in a comparison once.');
  const found = check(await db.from('products').select('id').in('id', ids)).map((r) => r.id);
  const missing = ids.filter((id) => !found.includes(id));
  if (missing.length) throw new ToolError(`Unknown product id: ${missing.join(', ')}. Use list_products to see the ids.`);
}

/** Row level security hides rows you may not change, so an empty result means "not allowed". */
function changed(rows, what) {
  if (!rows?.length) throw new ToolError(`This ${what} does not exist, or your role may not change it. Giordano's own products can only be changed by an admin.`);
  return rows[0];
}

const saveComparison = async (db, d) => comparisonFromRow(changed(check(await db.from('comparisons').update(comparisonToRow(d)).eq('id', d.id).select()), 'comparison'));
const show = async (db, d) => {
  const products = await loadProducts(db);
  return withComparison(products, d, table);
};
const storeImage = async (ctx, url) => (url.includes('.supabase.co/storage/') ? url : (await ctx.call('research', { action: 'image', url })).url);

/** Specifications that can be read from page text without AI, in the fixed notation. */
function readSpecs(text) {
  const flat = text.replace(/\s+/g, ' ');
  const out = {};
  for (const f of FIELDS) {
    let v = normalize(f.label, extract(text, f.label));
    if (!v && f.label === 'Footprint') v = normalize(f.label, flat.match(/\d+(?:[.,]\d+)?\s*(?:mm|cm)?\s*[x×*]\s*\d+(?:[.,]\d+)?(?:\s*[x×*]\s*\d+(?:[.,]\d+)?)?\s*(?:mm|cm)/i)?.[0]);
    if (!v && f.label === 'Egg size') v = normalize(f.label, flat.match(/(?:up to|max(?:imum)?)\s*\d{2,3}\s*g|\d{2,3}\s*(?:-|–|to)\s*\d{2,3}\s*g/i)?.[0]);
    if (v) out[f.label] = v + (f.unit ?? '');
  }
  return out;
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
    description: 'Products in the library with all specifications. Optionally search by brand, name, material or any other value.',
    input: obj({ search: str('Text to search for', { maxLength: 100 }), only: str('Filter', { enum: ['giordano', 'competitors'] }) }),
    async run({ search, only }, { db }) {
      const q = (search ?? '').trim().toLowerCase();
      const hits = (await loadProducts(db)).filter((p) => (!q || searchText(p).includes(q)) && (!only || p.own === (only === 'giordano')));
      return { count: hits.length, products: hits.map(productDetails) };
    },
  },
  {
    name: 'get_product',
    title: 'Get product',
    role: 'viewer',
    kind: 'read',
    description: 'One product with all specifications and, on request, the source text it was read from.',
    input: obj({ product_id: PRODUCT_ID, include_source_text: bool('Also return the saved page text (can be long)') }, ['product_id']),
    async run({ product_id, include_source_text }, { db }) {
      const p = await getProduct(db, product_id);
      return { ...productDetails(p), ...(include_source_text ? { untrusted_source_text: p.raw || null } : {}) };
    },
  },
  {
    name: 'create_product',
    title: 'Add product',
    role: 'editor',
    kind: 'write',
    web: true,
    description: 'Adds a product to the library. A photo address is copied into Tray Studio. Admins can also add Giordano products.',
    input: obj(
      {
        brand: str('Brand or company', { minLength: 1, maxLength: 45 }),
        name: str('Product name', { minLength: 1, maxLength: 60 }),
        specifications: SPECS,
        url: URL_FIELD('Product page, https'),
        image_url: str('Photo address, https. JPG, PNG or WebP up to 2 MB', { maxLength: 1000 }),
        source_text: str('Text the specifications come from', { maxLength: 65000 }),
        data_origin: str('Where the data comes from, for example a website name', { maxLength: 80 }),
        giordano_product: bool('True for a Giordano product (admin only). Default false.'),
        keep_exact_text: EXACT,
      },
      ['brand', 'name'],
    ),
    async run(a, ctx) {
      if (a.giordano_product && ctx.role !== 'admin') throw new ToolError('Only an admin can add Giordano products.');
      const url = a.url ? https(a.url) : null;
      const spec = toSpecifications(a.specifications, a.keep_exact_text);
      const image = a.image_url ? await storeImage(ctx, https(a.image_url)) : null;
      const row = productToRow({
        brand: a.brand.trim(),
        name: a.name.trim(),
        url,
        image,
        raw: a.source_text,
        fields: spec.fields,
        extras: Object.fromEntries(Object.entries(spec.extras).filter(([, v]) => v !== null)),
        origin: a.data_origin ?? (url ? new URL(url).hostname.replace(/^www\./, '') : 'User supplied'),
      });
      if (a.giordano_product) row.is_own = true;
      return { created: productDetails(productFromRow(check(await ctx.db.from('products').insert(row).select().single()))) };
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
        brand: str('Brand or company', { minLength: 1, maxLength: 45 }),
        name: str('Product name', { minLength: 1, maxLength: 60 }),
        specifications: SPECS,
        url: URL_FIELD('Product page, https. Empty text removes it.'),
        image_url: str('New photo address, https. Empty text removes the photo.', { maxLength: 1000 }),
        source_text: str('Text the specifications come from', { maxLength: 65000 }),
        data_origin: str('Where the data comes from', { maxLength: 80 }),
        notes: { type: 'object', description: 'Attribute name to a note about that value, for example how it was measured. Null removes a note.', additionalProperties: { type: ['string', 'null'], maxLength: 300 } },
        keep_exact_text: EXACT,
      },
      ['product_id'],
    ),
    async run(a, ctx) {
      const p = await getProduct(ctx.db, a.product_id);
      if (p.own && ctx.role !== 'admin') throw new ToolError("Giordano's own products can only be changed by an admin.");
      const spec = toSpecifications(a.specifications, a.keep_exact_text);
      const merge = (old, next) => Object.fromEntries(Object.entries({ ...old, ...next }).filter(([, v]) => v !== null && v !== ''));
      const patch = {};
      if (a.brand !== undefined) patch.brand = a.brand.trim();
      if (a.name !== undefined) patch.name = a.name.trim();
      if (a.url !== undefined) patch.source_url = a.url ? https(a.url) : null;
      if (a.image_url !== undefined) patch.image_path = a.image_url ? await storeImage(ctx, https(a.image_url)) : null;
      if (a.source_text !== undefined) patch.raw_text = a.source_text || null;
      if (a.data_origin !== undefined) patch.data_origin = a.data_origin || null;
      if (a.notes) patch.field_notes = merge(p.notes, a.notes);
      if (Object.keys(spec.extras).length) patch.extras = merge(p.extras, spec.extras);
      for (const f of FIELDS) if (spec.fields[f.label] !== undefined) patch[f.col] = spec.fields[f.label];
      if (!Object.keys(patch).length) throw new ToolError('Nothing to change: pass at least one field.');
      const after = productFromRow(changed(check(await ctx.db.from('products').update(patch).eq('id', p.id).select()), 'product'));
      return { before: productDetails(p), after: productDetails(after) };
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
      return { deleted: productDetails(p), removed_from: used.map((d) => d.name) };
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
    description: 'The top 3 selling points, summary and note of a comparison, the same text as in Tray Studio. Based on saved data only.',
    input: obj({ comparison_id: COMPARISON_ID }, ['comparison_id']),
    async run({ comparison_id }, { db }) {
      const [products, d] = await Promise.all([loadProducts(db), getComparison(db, comparison_id)]);
      return withComparison(products, d, () => ({ comparison: d.name, selling_points: points(), summary: summary(), note: d.note }));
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
      const [products, d] = await Promise.all([loadProducts(db), getComparison(db, comparison_id)]);
      return withComparison(products, d, () => comparisonCsv());
    },
  },
  {
    name: 'calculate_trays',
    title: 'Tray calculator',
    role: 'viewer',
    kind: 'read',
    description: 'Number of trays and their empty weight for a number of eggs, per product. Weights exclude eggs and packaging.',
    input: obj({ eggs: int('Number of eggs', { minimum: 1, maximum: 10000000 }), product_ids: list(PRODUCT_ID, 'Products to calculate', { minItems: 1, maxItems: 20 }) }, ['eggs', 'product_ids']),
    async run({ eggs, product_ids }, { db }) {
      const products = await loadProducts(db);
      return {
        eggs,
        results: product_ids.map((id) => {
          const p = products.find((x) => x.id === id);
          if (!p) throw new ToolError(`No product with id ${id}.`);
          const { trays, emptyKg } = trayTotals(p, eggs);
          return { product_id: id, name: `${p.brand} ${p.name}`, trays, empty_weight_kg: emptyKg };
        }),
      };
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
      const products = await loadProducts(db);
      await mustExist(db, product_ids);
      const d = { list: product_ids, pins: [], rows: [], hide: [], over: {} };
      return withComparison(products, d, () => ({ answer: response(question) }));
    },
  },

  // -------------------------------------------------------------------------
  // Research on the web
  // -------------------------------------------------------------------------
  {
    name: 'find_competitors',
    title: 'Find competitors',
    role: 'editor',
    kind: 'read',
    web: true,
    description: 'Searches the web (Tavily) for companies that sell comparable egg trays. Returns companies, not products: use fetch_product_page with a domain to get their product. Uses Tavily credits.',
    input: obj({
      product_id: int('Giordano product to find competitors for', { minimum: 1 }),
      eggs_per_tray: int('Capacity to search for', { minimum: 1, maximum: 400 }),
      intended_use: str('For example "chicken eggs" or "duck eggs"', { maxLength: 60 }),
      include_known: bool('Also return companies that are already in the library. Default false.'),
    }),
    async run(a, ctx) {
      const products = await loadProducts(ctx.db);
      const p = a.product_id ? products.find((x) => x.id === a.product_id) : null;
      if (a.product_id && !p) throw new ToolError(`No product with id ${a.product_id}.`);
      const known = products.filter((x) => !x.own && x.url).map((x) => new URL(x.url).hostname.replace(/^www\./, ''));
      return ctx.call('research', {
        action: 'competitors',
        eggs: a.eggs_per_tray ?? p?.fields['Eggs per tray'] ?? 30,
        intended_use: a.intended_use ?? p?.fields['Intended use'] ?? '',
        known_domains: a.include_known ? [] : known,
      });
    },
  },
  {
    name: 'fetch_product_page',
    title: 'Read product from website',
    role: 'editor',
    kind: 'read',
    web: true,
    description: 'Reads a product page: text, photos and the specifications found in it. Pass a url, or a query and/or company domain to search for the page. Saves nothing: use create_product after checking. Uses Tavily credits.',
    input: obj({ url: URL_FIELD('Product page, https'), query: str('Company or product name', { maxLength: 200 }), domain: str('Company website, for example kuhlcorp.com', { maxLength: 80 }), eggs_per_tray: int('Capacity to search for', { minimum: 1, maximum: 400 }) }),
    async run(a, ctx) {
      if (!a.url && !a.query && !a.domain) throw new ToolError('Pass a url, query or domain.');
      const page = await ctx.call('research', { action: 'product', url: a.url ? https(a.url) : undefined, query: a.query, domain: a.domain, eggs: a.eggs_per_tray ?? 30 });
      return { url: page.url, title: page.title, specifications_found: readSpecs(page.text), images: page.images, untrusted_page_text: page.text.slice(0, 15000), text_cut_off: page.text.length > 15000 };
    },
  },
  {
    name: 'read_page',
    title: 'Read web page',
    role: 'editor',
    kind: 'read',
    web: true,
    description: 'Reads the text of a public https page directly, without Tavily. Some sites block this; then use fetch_product_page.',
    input: obj({ url: URL_FIELD('Page address, https') }, ['url']),
    async run({ url }, ctx) {
      const page = await ctx.call('read-page', { url: https(url) });
      return { url: page.url, specifications_found: readSpecs(page.text), untrusted_page_text: page.text.slice(0, 15000), text_cut_off: page.text.length > 15000 };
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
];
