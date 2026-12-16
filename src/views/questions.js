import { $, esc, act, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { state, byId, products, canEdit } from '../state.js';
import { openBox, closeModal, notice } from '../ui/modal.js';
import { response } from '../domain/insights.js';
import { addQuestion as saveQuestion, updateQuestion } from '../data/api.js';
import { render } from './workspace.js';
import { source, requireEdit, errorText } from './common.js';

export function renderInbox(v) {
  const edit = canEdit();
  v.innerHTML =
    '<p class="muted" style="margin-bottom:20px">Visitor questions for the whole team. Drafts are saved in the workspace. No messages are sent from this tool.</p>' +
    (state.questions
      .map(({ q, productId, demo, done, draft }, j) => {
        const p = byId(productId);
        return `<section class="panel question"><small>${demo ? 'Sample' : 'Team'} · ${esc(p?.name ?? 'Removed product')} · ${done ? 'Resolved' : 'Open'}</small><h3>${esc(q)}</h3>${
          draft ? '<p class="answer">' + esc(draft) + '</p>' : ''
        }${
          edit
            ? `<div class="flex"><button class="btn" ${act('draftReply', j)}>${icon('chat')} ${draft ? 'Edit draft' : 'Draft reply'}</button><button ${act('toggleDone', j)}>${done ? 'Reopen' : 'Mark resolved'}</button></div>`
            : ''
        }</section>`;
      })
      .join('') || '<p class="empty">No questions yet.</p>');
}

function addQuestion() {
  if (!requireEdit()) return;
  const p = byId(state.ids[0]);
  openBox(
    'Add visitor question',
    `<form><p>Log a question a visitor asked about ${esc(p.name)}.</p><textarea required maxlength="500" aria-label="Visitor question"></textarea><p class="error" role="alert"></p><button class="primary">Add to inbox</button></form>`,
  );
  const form = $('#modal form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = form.querySelector('textarea').value.trim();
    if (!text) return;
    form.querySelector('.primary').disabled = true;
    try {
      state.questions.unshift(await saveQuestion(p.id, text));
      closeModal();
      render();
    } catch (err) {
      form.querySelector('.error').textContent = errorText(err, 'Could not save the question.');
      form.querySelector('.primary').disabled = false;
    }
  };
}

function draftReply(j) {
  if (!requireEdit()) return;
  const o = state.questions[j];
  const p = byId(o.productId);
  openBox(
    'Review reply',
    `<p>${esc(o.q)}</p>${p ? source(p) : ''}<textarea aria-label="Reply draft" maxlength="4000"></textarea><p class="error" role="alert"></p><button class="primary" ${act('saveDraft', j)}>Save draft</button>`,
  );
  $('#modal textarea').value = o.draft || (p ? response(o.q, [p]) : '');
}

async function saveDraft(j, button) {
  const o = state.questions[j];
  const draft = $('#modal textarea').value.slice(0, 4000);
  button.disabled = true;
  try {
    await updateQuestion(o.id, { draft });
    o.draft = draft;
    closeModal();
    render();
  } catch (err) {
    $('#modal .error').textContent = errorText(err, 'Could not save the draft.');
    button.disabled = false;
  }
}

async function toggleDone(j) {
  if (!requireEdit()) return;
  const o = state.questions[j];
  try {
    await updateQuestion(o.id, { done: !o.done });
    o.done = !o.done;
    render();
  } catch (err) {
    notice(errorText(err));
  }
}

function ask() {
  openBox(
    'Ask about trays',
    `<p class="muted">Answers come from the selected products' saved data and a set of preset topics.</p>${products().map(source).join(' · ')}<form><input required maxlength="250" placeholder="Ask about these trays…" aria-label="Question"><button class="primary">${icon(
      'chat',
    )} Ask</button></form><p id="reply" class="answer" aria-live="polite"></p>${['Which tray is lightest?', 'Can I add a logo?', 'Compare materials', 'How many eggs fit?']
      .map((q) => `<button class="btn chip" ${act('askPreset', q)}>${q}</button>`)
      .join('')}`,
  );
  const form = $('#modal form');
  form.onsubmit = (e) => {
    e.preventDefault();
    $('#reply').textContent = response(form.querySelector('input').value.replace(/^compare materials$/i, 'materials'));
  };
}

export function initQuestions() {
  register({
    addQuestion,
    draftReply,
    saveDraft,
    toggleDone,
    ask,
    askPreset: (q) => {
      $('#modal input').value = q;
      $('#modal form').requestSubmit();
    },
  });
}
