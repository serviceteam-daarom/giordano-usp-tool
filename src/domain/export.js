// The comparison as CSV and the tray calculator. Used by the tool and the MCP server.
import { state, products } from '../state.js';
import { keys, display } from './attributes.js';

// Cells that start with = + @ - are prefixed so spreadsheets do not run them as formulas.
export function comparisonCsv() {
  const ps = products();
  const rows = [
    ['Product', ...ps.map((p) => p.brand + ' ' + p.name)],
    ...keys().map((k) => [k, ...state.ids.map((n) => display(n, k) || 'Not found')]),
    ['Source', ...ps.map((p) => p.url || '')],
  ];
  return rows.map((r) => r.map((x) => '"' + (/^[=+@\-]/.test(String(x)) ? "'" : '') + String(x).replaceAll('"', '""') + '"').join(';')).join('\r\n');
}

/** Trays needed and their empty weight for a number of eggs. Unknown values are null. */
export function trayTotals(p, eggs) {
  const per = p.fields['Eggs per tray'];
  const w = p.fields['Tray weight'];
  const trays = per ? Math.ceil(eggs / per) : null;
  return { trays, emptyKg: trays && typeof w === 'number' ? (trays * w) / 1000 : null };
}
