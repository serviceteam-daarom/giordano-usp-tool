import { register } from '../lib/dom.js';
import { state, canEdit } from '../state.js';
import { openBox, panel } from '../ui/modal.js';
import { comparisonCsv } from '../domain/export.js';
import { signOut } from '../auth/session.js';
import { go } from './workspace.js';

function quick() {
  panel(
    'Quick actions',
    [
      ['gear', 'Settings', 'go', 5],
      ['search', 'Find products', 'go', 1],
      canEdit() && ['plus', 'Add attribute', 'attribute'],
      canEdit() && ['compare', 'Choose competitors', 'choose', -1],
      ['chat', 'Ask about this comparison', 'ask'],
      ['calc', 'Tray calculator', 'calculate'],
      ['note', 'Copy sales brief', 'go', 3],
      ['sliders', 'View options', 'viewOptions'],
    ].filter(Boolean),
  );
}

function account() {
  const name = state.profile.full_name || state.profile.email;
  panel('Hi, ' + name.split(' ')[0], [
    ['gear', 'Settings', 'go', 5],
    ['info', 'About the data', 'about'],
    ['undo', 'Sign out', 'signOut'],
  ]);
}

function about() {
  openBox(
    'About the data',
    '<p>The library starts with seven products. The comparison uses manufacturer and retailer specifications. Kuhl and ECO weights and dimensions are converted from the detailed retailer listings. Giordano Standard and Jumbo capacity is based on the pictured cell layout.</p><p>Competitor suggestions come from this library. Attribute lookup uses saved specifications, pasted text or public product pages. AI can extract matching passages. Confirm new values before publishing.</p><p>Comparisons, competitors and questions are shared with everyone in the workspace. Access is limited to accounts on approved company domains.</p>',
  );
}

function createMenu() {
  panel('Create', [
    ['search', 'Find competitors (wizard)', 'openWizard'],
    ['box', 'Product from a website', 'openWizard', 'web'],
    ['sheet', 'Empty comparison', 'editComparison', 1],
    ['plus', 'New attribute', 'attribute'],
    ['chat', 'Visitor question', 'goAddQuestion'],
  ]);
}

function exportMenu() {
  panel('Export', [
    ['sheet', 'Download comparison CSV', 'csv'],
    ['note', 'Open sales brief', 'go', 3],
    ['export', 'Print current view or save PDF', 'print'],
  ]);
}

function csv() {
  const body = comparisonCsv();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + body], { type: 'text/csv' }));
  a.download = (state.d?.name || 'Giordano').replace(/[^\w -]+/g, '') + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

export function initTools() {
  register({
    quick,
    account,
    about,
    createMenu,
    exportMenu,
    csv,
    print: () => window.print(),
    signOut: () => signOut(),
    viewOptions: () => {
      go(0);
      document.querySelector('.controls [data-action="options"]')?.click();
    },
    goAddQuestion: () => {
      go(2);
      document.querySelector('[data-action="addQuestion"]')?.click();
    },
  });
}
