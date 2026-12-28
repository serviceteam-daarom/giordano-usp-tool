import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';
import './styles/01-base.css';
import './styles/02-layout.css';
import './styles/03-layout-responsive.css';
import './styles/04-orbit-theme.css';
import './styles/05-settings.css';
import './styles/06-orbit-responsive.css';
import './styles/07-app.css';

import { $, bindEvents, register } from './lib/dom.js';
import { isConfigured } from './config.js';
import { initModal, closeModal } from './ui/modal.js';
import { initDecorate } from './ui/decorate.js';
import { initWorkspace } from './views/workspace.js';
import { initCompare } from './views/compare.js';
import { initProducts } from './views/products.js';
import { initAttribute } from './views/attribute.js';
import { initQuestions } from './views/questions.js';
import { initBrief } from './views/brief.js';
import { initProjects } from './views/projects.js';
import { initTools } from './views/tools.js';
import { initSettings } from './views/settings.js';
import { initWizard } from './views/wizard.js';
import { initAuthView } from './auth/auth-view.js';
import { initConsent } from './auth/consent.js';
import { startSession } from './auth/session.js';

bindEvents();
initModal();
initDecorate();
register({ closeModal });
[initWorkspace, initCompare, initProducts, initAttribute, initQuestions, initBrief, initProjects, initTools, initSettings, initWizard, initAuthView, initConsent].forEach((init) => init());

if (isConfigured()) {
  startSession();
} else {
  $('#root').innerHTML =
    '<div class="single setup"><h1>Setup needed.</h1><p>Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY. See README.md.</p></div>';
}
