import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';

import { $, bindEvents, register } from './lib/dom.js';
import { isConfigured } from './config.js';
import { initModal, closeModal } from './ui/modal.js';
import { initDecorate } from './ui/decorate.js';
import { setTheme } from './ui/theme.js';
import { initShell } from './views/shell.js';
import { initProducts } from './views/products.js';
import { initCompetitors } from './views/competitors.js';
import { initSearch } from './views/search.js';
import { initBrands } from './views/brands.js';
import { initFound } from './views/found.js';
import { initUpkeep } from './views/upkeep.js';
import { initAdd } from './views/add.js';
import { initGroups } from './views/groups.js';
import { initComparisons } from './views/comparisons.js';
import { initShare, openShare } from './views/share.js';
import { initQuestions } from './views/questions.js';
import { initSettings } from './views/settings.js';
import { initAuthView } from './auth/auth-view.js';
import { initConsent } from './auth/consent.js';
import { startSession } from './auth/session.js';

setTheme('login');
bindEvents();
initModal();
initDecorate();
register({ closeModal });
[initShell, initProducts, initCompetitors, initSearch, initFound, initBrands, initUpkeep, initAdd, initGroups, initComparisons, initShare, initQuestions, initSettings, initAuthView, initConsent].forEach((init) => init());

// Customers open a shared comparison without an account.
const share = new URLSearchParams(location.search).get('share');

if (share && isConfigured()) {
  openShare(share);
} else if (isConfigured()) {
  startSession();
} else {
  $('#root').innerHTML =
    '<div class="single setup"><h1>Setup needed.</h1><p>Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY. See README.md.</p></div>';
}
