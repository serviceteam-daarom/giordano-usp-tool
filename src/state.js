// What is loaded and who is signed in. Data comes from Supabase (see data/api.js).
export const state = {
  session: null,
  profile: null,
  role: null, // 'viewer' | 'editor' | 'admin'
  products: [],
  brands: [],
  groups: [],
  searches: [],
  comparisons: [],
  questions: [],
  shares: [],
  opens: [], // when customers opened a link
  suggestions: [], // companies AI found, to approve or reject
  jobs: [], // searches in the background
  versions: {}, // product id -> version chosen on screen
  credentials: [],
  logged: false,
  dirty: false, // something typed that is not saved yet

  // The comparison that is "open" for the table and CSV code in domain/.
  d: null,
  ids: [],
  pins: [],
  diff: false,
  imperial: false,
  rawCache: new Map(),
};

const rank = { viewer: 1, editor: 2, admin: 3 };
export const canEdit = () => rank[state.role] >= rank.editor;
export const isAdmin = () => state.role === 'admin';
/** Giordano's own products are managed by admins, everything else by editors. */
export const canEditProduct = (p) => isAdmin() || (canEdit() && !p.own);

export const byId = (id) => state.products.find((p) => p.id === Number(id));
export const products = () => state.ids.map(byId).filter(Boolean);
export const ownProducts = () => state.products.filter((p) => p.own);
export const rawText = (p) => state.rawCache.get(p.id) ?? p.raw ?? '';

const AI = ['anthropic', 'openai', 'openrouter'];
export const webReady = () => state.credentials.some((c) => c.provider === 'tavily');
export const aiReady = () => state.credentials.some((c) => c.is_preferred && AI.includes(c.provider));
