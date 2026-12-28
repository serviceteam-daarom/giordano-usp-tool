// Product groups: free to fill in. Per group you decide what is compared.
import { $, esc, act, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { state, canEdit, isAdmin } from '../state.js';
import { notice, confirmBox } from '../ui/modal.js';
import { saveGroup, deleteGroup } from '../data/api.js';
import { BETTER, count } from '../domain/compare.js';
import { fieldNames } from '../domain/attributes.js';
import { view, href, render, nav, run } from './shell.js';
import { back, errorText, problem } from './common.js';

let D = null;
const row = () => ({ attr: '', name: '', unit: '', better: 'info' });

view('groups', () => {
  D = null;
  return `<div class="page step" style="margin:0 auto">${back('#/', 'Our products')}<div class="head" style="margin-top:8px"><h1>Product groups</h1>${canEdit() ? '<a class="primary" href="#/group/new">New product group</a>' : ''}</div><p class="muted" style="margin-bottom:18px">A group is a kind of product, such as egg trays or crates. For each group you decide what you compare.</p>${state.groups
    .map((g) => {
      const n = state.products.filter((p) => p.groupId === g.id).length;
      return `<div class="line"><div><h3>${esc(g.name)}</h3><p class="muted small">${count(g.attributes.length, 'detail')} to compare, ${count(n, 'product')}</p></div>${canEdit() ? `<div class="row"><a class="txt" href="${href('group', g.id)}">Edit</a>${isAdmin() && !n ? `<button class="txt" ${act('removeGroup', g.id)}>Delete</button>` : ''}</div>` : ''}</div>`;
    })
    .join('')}</div>`;
});

view('group', (id) => {
  if (!canEdit()) return null;
  const g = state.groups.find((x) => x.id === Number(id));
  if (id !== 'new' && !g) return null;
  if (!D || D.for !== id) D = { for: id, ...structuredClone(g ?? { name: '', attributes: [row()], claims: [] }) };
  return `<div class="page step">${back('#/groups', 'Product groups')}<h1 style="margin-top:8px">${g ? 'What do we compare?' : 'New product group'}</h1><p class="muted" style="margin:12px 0 24px">Add anything your customers care about. Tell us when more or less is better, then the tool can say who wins.</p>
<form id="group" data-form><label>Name of the group<input class="in" name="name" maxlength="60" value="${esc(D.name)}" placeholder="For example: poultry crates"></label><h3 style="margin:30px 0 10px">Things to compare</h3>
${D.attributes
    .map(
      (a, i) =>
        `<div class="pt" data-row="${i}"><input class="in" data-k="name" maxlength="60" value="${esc(a.name)}" aria-label="What to compare" placeholder="For example: weight"><input class="in" data-k="unit" maxlength="12" value="${esc(a.unit)}" aria-label="Unit" placeholder="Unit" ${fieldNames.includes(a.attr) ? 'readonly' : ''}><select class="in" data-k="better" aria-label="What is better">${Object.entries(BETTER).map(([k, t]) => `<option value="${k}" ${a.better === k ? 'selected' : ''}>${t}</option>`).join('')}</select><button type="button" aria-label="Remove ${esc(a.name)}" ${act('groupDrop', i)}>${icon('close')}</button></div>`,
    )
    .join('')}<button type="button" class="txt" ${act('groupMore')}>Add something to compare</button>
<label style="display:block;margin-top:26px">USPs we look for<span class="muted small" style="display:block;font-weight:400">One per line. AI uses exactly these words, so the same claim of two companies counts as one.</span><textarea class="in" name="claims" rows="8">${esc(D.claims.join('\n'))}</textarea></label>
<div class="row" style="margin-top:24px"><button class="primary">Save</button></div></form></div>`;
});

function keep() {
  const form = $('#group');
  D.name = form.elements.name.value.trim();
  D.claims = [...new Set(form.elements.claims.value.split('\n').map((l) => l.trim().slice(0, 60)).filter(Boolean))].slice(0, 80);
  form.querySelectorAll('[data-row]').forEach((el) => {
    for (const f of el.querySelectorAll('[data-k]')) D.attributes[el.dataset.row][f.dataset.k] = f.value.trim();
  });
}

export function initGroups() {
  register({
    groupMore: () => {
      keep();
      D.attributes.push(row());
      render(true);
      state.dirty = true;
      [...document.querySelectorAll('[data-k=name]')].at(-1).focus();
    },
    groupDrop: (i) => {
      keep();
      D.attributes.splice(i, 1);
      render(true);
      state.dirty = true;
    },
    removeGroup: (id) => {
      const g = state.groups.find((x) => x.id === id);
      confirmBox(`Delete ${g.name}?`, 'The group has no products. This cannot be undone.', 'Delete', async () => {
        await deleteGroup(id).catch((err) => {
          throw problem(errorText(err));
        });
        render();
      });
    },
  });
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'group') return;
    e.preventDefault();
    keep();
    await run(e.target.querySelector('.primary'), async () => {
      const attributes = D.attributes.filter((a) => a.name);
      if (!D.name || !attributes.length) throw problem('Give the group a name and at least one thing to compare');
      // The storage name stays the same when someone changes the label.
      const taken = new Set(attributes.map((a) => a.attr).filter(Boolean));
      for (const a of attributes)
        if (!a.attr) {
          let name = a.name;
          for (let n = 2; taken.has(name); n++) name = `${a.name} ${n}`;
          a.attr = name;
          taken.add(name);
        }
      const isNew = !D.id;
      await saveGroup({ id: D.id, name: D.name, attributes, claims: D.claims });
      D = null;
      state.dirty = false;
      if (isNew) nav('');
      else if (history.length > 1) history.back();
      else nav('groups');
      notice(isNew ? 'Group added. Now add our first product to it.' : 'Saved for the whole team');
    }, errorText);
  });
}
