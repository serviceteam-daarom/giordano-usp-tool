import { $, esc, act, onChange, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { state, isAdmin } from '../state.js';
import { openBox, closeModal, notice, copyText } from '../ui/modal.js';
import { loadCredentials, saveCredential, deleteCredential, loadTeam, setUserAccess, updateMyName, inviteUser, newSignInLink, deleteUser, mcpUrl, loadConnectedApps, disconnectApp } from '../data/api.js';
import { supabase } from '../data/supabase.js';
import { signOut } from '../auth/session.js';
import { view, render } from './shell.js';
import { errorText } from './common.js';
import { config, domainList } from '../config.js';
import { loadOpenRouterModels, isFree, priceLabel } from '../data/openrouter.js';

const PROVIDERS = [
  { id: 'tavily', name: 'Tavily', description: 'Finds competitor companies, product pages and attribute values', ai: false },
  { id: 'openai', name: 'OpenAI', description: 'GPT models', ai: true },
  { id: 'anthropic', name: 'Anthropic', description: 'Claude models', ai: true },
  { id: 'openrouter', name: 'OpenRouter', description: 'Hundreds of models in one key, including free ones', ai: true },
  { id: 'other', name: 'Other AI', description: 'Custom provider and model', ai: true },
];
const ROLE_TEXT = {
  viewer: 'You can view everything, copy selling points and print.',
  editor: 'You can also find and change competitors, save comparisons and share with customers.',
  admin: 'You can also change our own products, the team and the keys.',
};

const ROLE_NAMES = { viewer: 'Can view', editor: 'Can edit', admin: 'Can manage everything' };

let team = null;
let apps = [];

const TABS = { account: 'My account', team: 'Team', ai: 'Connect your AI', keys: 'Web search and AI' };

view('settings', (tab = 'account') => {
  const me = state.profile;
  const admin = isAdmin();
  const tabs = Object.entries(TABS).filter(([k]) => admin || k !== 'team');
  const open = tabs.some(([k]) => k === tab) ? tab : 'account';
  const line = (title, text, action = '') => `<div class="line"><div><h3>${title}</h3><p class="muted small">${text}</p></div>${action}</div>`;
  const body = {
    account: () =>
      line('Name', esc(me.full_name || 'Not filled in'), `<button class="txt" ${act('editName')}>Change</button>`) +
      line('Email', esc(me.email)) +
      line('What you can do', `${esc(state.role[0].toUpperCase() + state.role.slice(1))}. ${ROLE_TEXT[state.role] ?? ''}`) +
      line('Password', 'Only needed when you do not sign in with Google.', `<button class="txt" ${act('changePassword')}>Change</button>`) +
      line('Sign out', 'On this device.', `<button class="btn" ${act('signOut')}>Sign out</button>`),
    team: () =>
      `<p class="muted" style="margin-bottom:16px">Everyone with a ${esc(domainList())} address can sign in with Google. To keep someone out, use Block.</p><div id="team"><p>Loading team</p></div><button class="btn" style="margin-top:20px" ${act('inviteColleague')}>Invite someone</button>`,
    ai: () =>
      `<p class="muted" style="margin-bottom:18px">Ask Claude or ChatGPT to prepare a comparison for you. It works with your own account and can do what you can do (${esc(state.role)}).</p><code>${esc(mcpUrl())}</code><button class="txt" ${act('copyMcpUrl')}>${icon('copy')} Copy address</button><ol class="stack" style="gap:14px;margin-top:16px"><li><h3>Claude</h3><p>Settings, Connectors, Add custom connector. Paste the address and choose Connect.</p></li><li><h3>ChatGPT and other apps</h3><p>Add a custom connector or MCP server with this address and choose OAuth. Leave the client ID empty.</p></li><li><h3>Claude Code</h3><code style="margin-top:6px">claude mcp add --transport http tray-studio ${esc(mcpUrl())}</code></li></ol><p class="muted" style="margin:18px 0">Changes your AI makes are saved for the whole team right away.</p><div id="apps"></div>`,
    keys: () =>
      `<p class="muted" style="margin-bottom:16px">To find competitors, AI needs Tavily for web search and one AI provider to read the results. ${admin ? 'Keys are encrypted and never shown again.' : 'Only admins can change this.'}</p>${PROVIDERS.map((p) => providerRow(p, admin)).join('')}`,
  }[open];
  return {
    html: `<div class="page"><h1 style="margin-bottom:28px">Settings</h1><div class="set"><nav aria-label="Settings">${tabs.map(([k, t]) => `<a href="#/settings/${k}" class="${k === open ? 'on' : ''}" ${k === open ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav><div><h2 style="margin-bottom:16px">${TABS[open]}</h2>${body()}</div></div></div>`,
    after: () => {
      if (open === 'team') refreshTeam();
      if (open === 'ai') refreshApps();
    },
  };
});

async function refreshApps() {
  try {
    apps = await loadConnectedApps();
  } catch {
    apps = [];
  }
  const box = $('#apps');
  if (!box) return;
  box.innerHTML = apps.length
    ? '<h3 style="padding-bottom:10px">Connected apps</h3>' +
      apps
        .map(
          (a, i) =>
            `<div class="line"><div><h3>${esc(a.client.name || 'Unknown app')}</h3><p class="muted small">Connected ${esc(
              new Date(a.granted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
            )}</p></div><button class="txt" ${act('disconnectAi', i)}>Disconnect</button></div>`,
        )
        .join('')
    : '';
}

async function disconnectAi(i, button) {
  button.disabled = true;
  try {
    await disconnectApp(apps[i].client.id);
    notice('Disconnected ' + (apps[i].client.name || 'app'));
    refreshApps();
  } catch (err) {
    notice(errorText(err, 'Could not disconnect this app.'));
    button.disabled = false;
  }
}

function providerRow(p, admin) {
  const saved = state.credentials.find((c) => c.provider === p.id);
  if (!saved && p.id === 'other') return '';
  const sub = saved ? [saved.is_preferred ? 'In use' : 'Key saved', saved.model, 'key ' + saved.key_hint].filter(Boolean).join(', ') : `${p.description}. No key yet`;
  return `<div class="line"><div><h3>${esc(saved?.display_name || p.name)}${p.ai ? '' : ' (web search)'}</h3><p class="muted small">${esc(sub)}</p></div>${admin ? `<button class="${saved ? 'txt' : 'btn'}" ${act('credential', p.id)}>${saved ? 'Change' : 'Set up'}</button>` : ''}</div>`;
}

async function refreshTeam() {
  try {
    team = await loadTeam();
  } catch (err) {
    if ($('#team')) $('#team').innerHTML = `<p>${esc(errorText(err, 'Could not load the team.'))}</p>`;
    return;
  }
  const box = $('#team');
  if (!box) return;
  box.innerHTML = team
    .map((u) => {
      const self = u.id === state.profile.id;
      const domainOk = config.allowedDomains.includes(u.email.split('@').pop());
      return `<div class="line"><div><h3>${esc(u.full_name || u.email.split('@')[0])}${self ? ' (you)' : ''}</h3><p class="muted small">${esc(u.email)}${u.disabled ? ', blocked' : ''}${domainOk ? '' : ', domain not allowed'}</p></div><div class="row"><select class="in" aria-label="Role for ${esc(u.email)}" ${self ? 'disabled' : ''} ${onChange('setRole', u.id)}>${Object.entries(ROLE_NAMES)
        .map(([r, t]) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${t}</option>`)
        .join('')}</select>${self ? '' : `<button class="txt small" ${act('toggleBlock', u.id)}>${u.disabled ? 'Unblock' : 'Block'}</button><button class="txt small" ${act('signInLink', u.id)}>New sign-in link</button><button class="txt small" ${act('removeUser', u.id)}>Delete</button>`}</div></div>`;
    })
    .join('');
}

async function setRole(el, id) {
  const u = team.find((x) => x.id === id);
  el.disabled = true;
  try {
    await setUserAccess(id, el.value, u.disabled);
    u.role = el.value;
    notice('Role updated for ' + u.email);
  } catch (err) {
    el.value = u.role;
    notice(errorText(err, 'Could not change the role.'));
  } finally {
    el.disabled = false;
  }
}

async function toggleBlock(id, button) {
  const u = team.find((x) => x.id === id);
  button.disabled = true;
  try {
    await setUserAccess(id, u.role, !u.disabled);
    u.disabled = !u.disabled;
    notice((u.disabled ? 'Blocked ' : 'Unblocked ') + u.email);
    refreshTeam();
  } catch (err) {
    notice(errorText(err, 'Could not change access.'));
    button.disabled = false;
  }
}

function showLink(title, email, link, intro) {
  openBox(
    esc(title),
    `<p>${esc(intro)}</p><p><b>${esc(email)}</b></p><textarea readonly id="invitelink" style="height:110px">${esc(link)}</textarea><div class="flex wrap"><button class="primary" ${act('copyInviteLink')}>${icon('copy')} Copy link</button></div><p class="muted">Share it privately, for example in a direct message. Anyone with this link can open the account. It works once and expires after 24 hours; create a new one in the team list if needed.</p>`,
  );
}

function inviteColleague() {
  openBox(
    'Invite a colleague',
    `<form autocomplete="off"><label>Full name<input id="invname" maxlength="80" required></label><label>Work email<input id="invemail" type="email" maxlength="254" required placeholder="name@giordanoglobal.com"></label><label>Role<select id="invrole">${Object.entries(ROLE_NAMES).map(([r, t]) => `<option value="${r}" ${r === 'editor' ? 'selected' : ''}>${t}</option>`).join('')}</select></label><p class="error" role="alert"></p><button class="primary">Create invitation link</button></form>`,
  );
  const form = $('#modal form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const email = $('#invemail').value.trim().toLowerCase();
    const msg = form.querySelector('.error');
    if (!config.allowedDomains.includes(email.split('@').pop())) {
      msg.textContent = `Use a ${domainList()} address.`;
      return;
    }
    form.querySelector('.primary').disabled = true;
    try {
      const result = await inviteUser(email, $('#invname').value.trim(), $('#invrole').value);
      if (result.emailed) {
        openBox(
          'Invitation sent',
          `<p>An invitation email is on its way to <b>${esc(email)}</b>. The link in it works once and expires after 24 hours.</p><p class="muted">Not arrived? Check the spam folder, or use "New sign-in link" in the team list to share a link yourself.</p><button class="primary" ${act('closeModal')}>Done</button>`,
        );
      } else {
        showLink('Invitation ready', email, result.link, 'The email could not be sent, so share this link with your colleague yourself. They set their own password and land in the workspace.');
      }
      refreshTeam();
    } catch (err) {
      msg.textContent = err.message;
      form.querySelector('.primary').disabled = false;
    }
  };
}

function removeUser(id) {
  const u = team.find((x) => x.id === id);
  openBox(
    'Delete this account?',
    `<p><b>${esc(u.full_name || u.email)}</b> (${esc(u.email)}) loses access right away and the account is removed. Comparisons, competitors and questions they made stay in the workspace.</p><p class="muted">To keep someone out, use Block instead. Someone with an approved email address can sign in with Google again and then gets a new account.</p><p class="error" role="alert"></p><div class="between"><button class="primary" ${act('confirmRemoveUser', id)}>Delete account</button><button class="btn" ${act('closeModal')}>Cancel</button></div>`,
  );
}

async function confirmRemoveUser(id, button) {
  button.disabled = true;
  try {
    await deleteUser(id);
    const u = team.find((x) => x.id === id);
    closeModal();
    notice('Deleted ' + (u?.email ?? 'account'));
    refreshTeam();
  } catch (err) {
    $('#modal .error').textContent = err.message;
    button.disabled = false;
  }
}

async function signInLink(id, button) {
  const u = team.find((x) => x.id === id);
  button.disabled = true;
  try {
    const { link } = await newSignInLink(id);
    showLink('New sign-in link', u.email, link, 'With this link your colleague signs in and chooses a new password. Use it when someone forgot their password or lost the invitation.');
  } catch (err) {
    notice(err.message);
  } finally {
    button.disabled = false;
  }
}

function openRouterCredential() {
  const saved = state.credentials.find((c) => c.provider === 'openrouter');
  let selected = saved?.model || 'openrouter/free';
  openBox(
    'OpenRouter',
    `<form autocomplete="off"><p class="muted">One key gives access to many models. Free models cost nothing but have rate limits and may log prompts for training. Create a key at openrouter.ai under Keys.</p><label for="api">${
      saved ? 'Replace API key' : 'API key'
    }</label><div class="keyfield"><input autocomplete="off" spellcheck="false" autocapitalize="off" type="password" maxlength="1600" id="api" placeholder="${
      saved ? 'Leave blank to keep the saved key' : 'sk-or-v1-…'
    }"><button type="button" class="circle" aria-label="Show or hide API key" ${act('revealKey')}>${icon('eye')}</button></div><label>Model</label><div class="flex wrap"><input type="search" id="modelsearch" placeholder="Search models" aria-label="Search models" style="flex:1"><label class="flex" style="margin:0"><input type="checkbox" id="freeonly" style="width:auto" checked> Free only</label></div><select id="model" size="8" aria-label="Model"><option>Loading models from OpenRouter…</option></select><p class="reading" id="modelinfo"></p><label class="flex"><input type="checkbox" style="width:auto" id="prefer" ${
      saved?.is_preferred || !state.credentials.some((c) => c.is_preferred) ? 'checked' : ''
    }> Use as preferred AI provider</label><p class="error" role="alert"></p><div class="between"><button class="primary">Save key</button>${
      saved ? `<button type="button" class="danger" ${act('removeKey', 'openrouter')}>Remove key</button>` : ''
    }</div></form>`,
  );
  const form = $('#modal form');
  const select = $('#model');
  const info = $('#modelinfo');
  let models = [];
  const fill = () => {
    const q = $('#modelsearch').value.trim().toLowerCase();
    const free = $('#freeonly').checked;
    const list = models.filter((m) => (!free || isFree(m)) && (!q || (m.id + ' ' + m.name).toLowerCase().includes(q)));
    if (selected && !list.some((m) => m.id === selected)) {
      const current = models.find((m) => m.id === selected);
      if (current) list.unshift(current);
    }
    select.innerHTML = list.length
      ? list.map((m) => `<option value="${esc(m.id)}" ${m.id === selected ? 'selected' : ''}>${esc(m.name)} · ${esc(priceLabel(m))}</option>`).join('')
      : '<option disabled>No models match</option>';
    const chosen = models.find((m) => m.id === selected);
    info.textContent = chosen
      ? `${chosen.id} · ${priceLabel(chosen)}${chosen.context ? ' · ' + Math.round(chosen.context / 1000) + 'k context' : ''}`
      : `${models.filter(isFree).length} free of ${models.length} models, live from OpenRouter.`;
  };
  select.onchange = () => {
    selected = select.value;
    fill();
  };
  $('#modelsearch').oninput = fill;
  $('#freeonly').onchange = fill;
  loadOpenRouterModels()
    .then((list) => {
      models = list;
      if (form.isConnected) fill();
    })
    .catch((err) => {
      select.innerHTML = '<option disabled>Model list unavailable</option>';
      info.textContent = err.message + ' The saved model stays selected.';
    });

  form.onsubmit = async (e) => {
    e.preventDefault();
    const key = $('#api').value.trim();
    const msg = form.querySelector('.error');
    if (!key && !saved) {
      msg.textContent = 'Enter your OpenRouter API key.';
      return;
    }
    form.querySelector('.primary').disabled = true;
    try {
      await saveCredential({ provider: 'openrouter', name: 'OpenRouter', model: selected, key, preferred: $('#prefer').checked });
      $('#api').value = '';
      await loadCredentials();
      closeModal();
      render();
      notice('OpenRouter saved securely');
    } catch (err) {
      msg.textContent = errorText(err, 'Could not save the key.');
      form.querySelector('.primary').disabled = false;
    }
  };
}

function credential(providerId) {
  if (providerId === 'openrouter') return openRouterCredential();
  const p = PROVIDERS.find((x) => x.id === providerId);
  const saved = state.credentials.find((c) => c.provider === providerId);
  openBox(
    esc(p.name),
    `<form autocomplete="off"><p class="muted">The key is encrypted on the server and cannot be viewed again after saving.</p>${
      providerId === 'other' ? `<label>Provider name<input id="othername" maxlength="45" required value="${esc(saved?.display_name || '')}"></label>` : ''
    }${p.ai ? `<label>Model ID${providerId === 'anthropic' ? ' · optional' : ''}<input id="model" placeholder="Enter the exact model ID" maxlength="90" value="${esc(saved?.model || '')}"></label>` : ''}<label for="api">${
      saved ? 'Replace API key' : 'API key'
    }</label><div class="keyfield"><input autocomplete="off" spellcheck="false" autocapitalize="off" type="password" maxlength="1600" id="api" placeholder="${
      saved ? 'Leave blank to keep the saved key' : 'Paste the key'
    }"><button type="button" class="circle" aria-label="Show or hide API key" ${act('revealKey')}>${icon('eye')}</button></div>${
      p.ai && providerId !== 'other'
        ? `<label class="flex"><input type="checkbox" style="width:auto" id="prefer" ${saved?.is_preferred || !state.credentials.some((c) => c.is_preferred) ? 'checked' : ''}> Use as preferred AI provider</label>`
        : ''
    }<p class="error" role="alert"></p><div class="between"><button class="primary">Save key</button>${
      saved ? `<button type="button" class="danger" ${act('removeKey', providerId)}>Remove key</button>` : ''
    }</div></form>`,
  );
  const form = $('#modal form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const key = $('#api').value.trim();
    const msg = form.querySelector('.error');
    if (!key && !saved) {
      msg.textContent = 'Enter an API key.';
      return;
    }
    if (providerId === 'openai' && !$('#model').value.trim()) {
      msg.textContent = 'Enter the model ID to use with OpenAI.';
      return;
    }
    form.querySelector('.primary').disabled = true;
    try {
      await saveCredential({
        provider: providerId,
        name: $('#othername')?.value.trim() || p.name,
        model: $('#model')?.value.trim() || '',
        key,
        preferred: !!$('#prefer')?.checked,
      });
      $('#api').value = '';
      await loadCredentials();
      closeModal();
      render();
      notice('Key saved securely');
    } catch (err) {
      msg.textContent = errorText(err, 'Could not save the key.');
      form.querySelector('.primary').disabled = false;
    }
  };
}

function removeKey(providerId) {
  const p = PROVIDERS.find((x) => x.id === providerId);
  openBox('Remove this key?', `<p>This deletes the saved ${esc(p.name)} key from the vault for the whole team.</p><button class="primary" ${act('confirmRemoveKey', providerId)}>Remove key</button>`);
}

async function confirmRemoveKey(providerId, button) {
  button.disabled = true;
  try {
    await deleteCredential(providerId);
    await loadCredentials();
    closeModal();
    render();
  } catch (err) {
    notice(errorText(err, 'Could not remove the key.'));
    button.disabled = false;
  }
}

function editName() {
  openBox(
    'Your name',
    `<form><input id="myname" maxlength="80" placeholder="Full name" value="${esc(state.profile.full_name || '')}"><p class="error" role="alert"></p><button class="primary">Save</button></form>`,
  );
  const form = $('#modal form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await updateMyName($('#myname').value.trim().slice(0, 80));
      closeModal();
      render();
    } catch (err) {
      form.querySelector('.error').textContent = errorText(err);
    }
  };
}

function changePassword() {
  openBox(
    'Change password',
    `<form autocomplete="on"><input type="email" autocomplete="username" value="${esc(state.profile.email)}" hidden><label>New password<input type="password" id="np1" minlength="12" maxlength="128" required autocomplete="new-password"></label><label>Repeat password<input type="password" id="np2" minlength="12" maxlength="128" required autocomplete="new-password"></label><p class="error" role="alert"></p><button class="primary">Save password</button></form>`,
  );
  const form = $('#modal form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const msg = form.querySelector('.error');
    const a = $('#np1').value;
    if (a.length < 12 || a !== $('#np2').value) {
      msg.textContent = 'Use 12 or more characters and match both entries.';
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: a });
    if (error) {
      msg.textContent = /reauthenticat|recent/i.test(error.message)
        ? 'For safety, sign out and use “Forgot password?” to set a new password.'
        : error.message.includes('weak') || error.message.includes('characters')
          ? error.message
          : 'Could not change the password.';
      return;
    }
    closeModal();
    notice('Password changed');
  };
}

export function initSettings() {
  register({
    disconnectAi,
    copyMcpUrl: () => copyText(mcpUrl(), 'Address copied'),
    credential,
    removeKey,
    confirmRemoveKey,
    revealKey: () => {
      const f = $('#api');
      f.type = f.type === 'password' ? 'text' : 'password';
    },
    setRole,
    toggleBlock,
    inviteColleague,
    signInLink,
    removeUser,
    confirmRemoveUser,
    copyInviteLink: async () => {
      const field = $('#invitelink');
      try {
        await navigator.clipboard.writeText(field.value);
        notice('Link copied');
      } catch {
        field.select();
      }
    },
    editName,
    changePassword,
    signOut: () => signOut(),
  });
}
