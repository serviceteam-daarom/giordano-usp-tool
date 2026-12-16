// Single place for what is on screen. Data comes from Supabase (see data/api.js).
export const state = {
  session: null,
  profile: null,
  role: null, // 'viewer' | 'editor' | 'admin'
  products: [],
  comparisons: [],
  questions: [],
  credentials: [],
  current: 0,
  d: null, // the open comparison
  ids: [], // product ids in the open comparison, first one is Giordano's own tray
  pins: [],
  diff: false,
  imperial: false,
  page: 0,
  tab: 0,
  query: '',
  dense: false,
  undo: [],
  lookupKey: '',
  rawCache: new Map(), // page text read in this session, by product id
  logged: false,
};

const rank = { viewer: 1, editor: 2, admin: 3 };
export const canEdit = () => rank[state.role] >= rank.editor;
export const isAdmin = () => state.role === 'admin';

export const byId = (id) => state.products.find((p) => p.id === id);
export const products = () => state.ids.map(byId).filter(Boolean);
export const ownProducts = () => state.products.filter((p) => p.own);
export const rawText = (p) => state.rawCache.get(p.id) ?? p.raw ?? '';

const AI = ['anthropic', 'openai', 'openrouter'];
export const tavilyReady = () => state.credentials.some((c) => c.provider === 'tavily');
export const aiReady = () => state.credentials.some((c) => c.is_preferred && AI.includes(c.provider));
