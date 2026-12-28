import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS } from './tools.js';
import { answer, allowedTools } from './protocol.js';
import { problem } from './schema.js';
import { attributeName, cellValue, toSpecifications, withComparison, table } from './workspace.js';
import { productFromRow, comparisonFromRow } from '../src/domain/rows.js';
import { readFileSync } from 'node:fs';

const mock = JSON.parse(readFileSync(new URL('../dev/mock-data.json', import.meta.url)));

const send = (method, params, role = 'admin', extra = {}) => answer({ jsonrpc: '2.0', id: 1, method, params }, { tools: TOOLS, ctx: { role, ...extra }, server: { name: 't', version: '1' }, instructions: '' });

test('every tool is complete and has a unique name', () => {
  assert.equal(new Set(TOOLS.map((t) => t.name)).size, TOOLS.length);
  for (const t of TOOLS) {
    assert.match(t.name, /^[a-z_]{3,40}$/);
    assert.ok(t.title && t.description.length > 20 && t.input.type === 'object' && typeof t.run === 'function', t.name);
    assert.ok(['viewer', 'editor', 'admin'].includes(t.role) && ['read', 'write', 'delete'].includes(t.kind), t.name);
  }
});

test('roles only see their own tools', async () => {
  const names = (role) => allowedTools(TOOLS, role).map((t) => t.name);
  assert.ok(!names('viewer').includes('create_product') && names('editor').includes('create_product'));
  assert.ok(!names('editor').includes('delete_user') && names('admin').includes('delete_user'));
  assert.equal(names('admin').length, TOOLS.length);
  assert.equal((await send('tools/call', { name: 'delete_user', arguments: {} }, 'editor')).result.isError, true);
});

test('protocol: version, notifications, unknown methods and bad input', async () => {
  assert.equal((await send('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18');
  assert.equal((await send('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
  assert.equal(await answer({ jsonrpc: '2.0', method: 'notifications/initialized' }, { tools: TOOLS, ctx: { role: 'viewer' } }), null);
  assert.equal((await send('nope')).error.code, -32601);
  assert.match((await send('tools/call', { name: 'get_product', arguments: { product_id: 'x' } })).result.content[0].text, /must be integer/);
  assert.match(problem(TOOLS.find((t) => t.name === 'get_product').input, { product_id: 1, __proto__x: 1 }), /not a known field/);
});

test('attribute names never overwrite a different row', () => {
  assert.equal(attributeName(' uv protection '), 'UV protection');
  assert.equal(attributeName('Material certificate'), 'Material certificate');
});

test('values use the fixed notation', () => {
  assert.equal(cellValue('Tray weight', '0.145 kg'), '145 g');
  assert.equal(cellValue('Footprint', '30 x 30 cm'), '300 × 300 mm');
  assert.equal(cellValue('UV protection', 'yes, it is'), 'Yes');
  const { fields, extras } = toSpecifications({ 'Tray weight': 145, Material: 'made of recycled polypropylene', Warranty: null });
  assert.deepEqual([fields, extras], [{ 'Tray weight': 145, Material: 'Recycled PP' }, { Warranty: null }]);
  assert.throws(() => toSpecifications({ 'Tray weight': 'heavy' }), /not a valid Tray weight/);
});

test('comparison table keeps product order and forgets the workspace afterwards', () => {
  const products = mock.products.map(productFromRow);
  const d = comparisonFromRow(mock.comparisons[0]);
  const t = withComparison(products, d, table);
  assert.deepEqual(t.products.map((p) => p.id), d.list);
  assert.equal(t.rows.find((r) => r.attribute === 'Tray weight').values[0].value, '145 g');
  assert.throws(() => withComparison(products, d, () => { throw new Error('x'); }));
});
