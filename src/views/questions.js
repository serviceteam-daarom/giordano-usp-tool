// Customer questions with an answer the whole team can use. Nothing is sent.
import { $, esc, act, register, onChange } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { state, byId, canEdit, isAdmin, ownProducts } from '../state.js';
import { openBox, closeModal, notice, copyText, confirmBox } from '../ui/modal.js';
import { addQuestion, updateQuestion, deleteQuestion } from '../data/api.js';
import { response } from '../domain/insights.js';
import { view, render } from './shell.js';
import { errorText, problem } from './common.js';

const find = (id) => state.questions.find((q) => q.id === id);

view('questions', () => {
  const list = [...state.questions].sort((a, b) => a.done - b.done);
  return `<div class="page step" style="margin:0 auto"><div class="head"><h1>Customer questions</h1>${canEdit() ? `<button class="primary" ${act('askQuestion')}>Add question</button>` : ''}</div><p class="muted" style="margin-bottom:22px">Write an answer once, so the whole team can use it. Nothing is sent from here.</p>${
    list
      .map((q) => {
        const p = byId(q.productId);
        return `<div class="line" style="display:block"><h3>${esc(q.q)}</h3><p class="muted small" style="margin:2px 0 10px">About the ${esc(p?.name ?? 'deleted product')}${q.demo ? '. Example question' : ''}${q.done ? '. Done' : ''}</p><textarea class="in" id="a${q.id}" rows="2" maxlength="4000" aria-label="Answer" placeholder="Write an answer" ${canEdit() ? onChange('saveAnswer', q.id) : 'readonly'}>${esc(q.draft ?? '')}</textarea><div class="row">${
          canEdit() ? `<button class="txt small" ${act('suggestAnswer', q.id)}>Suggest an answer</button>` : ''
        }<button class="txt small" ${act('copyAnswer', q.id)}>${icon('copy')} Copy</button>${canEdit() ? `<button class="txt small" ${act('answerDone', q.id)}>${q.done ? 'Open again' : 'Mark as done'}</button>` : ''}${isAdmin() ? `<button class="txt small" ${act('removeQuestion', q.id)}>Delete</button>` : ''}</div></div>`;
      })
      .join('') || '<p>No questions yet.</p>'
  }</div>`;
});

async function change(id, patch, message) {
  try {
    await updateQuestion(id, patch);
    const q = find(id);
    if ('draft' in patch) q.draft = patch.draft;
    if ('done' in patch) q.done = patch.done;
    if (message) notice(message);
  } catch (err) {
    notice(errorText(err, 'Could not save.'));
  }
}

function askQuestion() {
  openBox('Add question', `<form><label>About<select>${ownProducts().map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><label>Question<textarea required maxlength="500" rows="3"></textarea></label><p class="error" role="alert"></p><button class="primary">Save</button></form>`);
  const form = $('#modal form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = form.querySelector('textarea').value.trim();
    if (!text) return;
    try {
      state.questions.unshift(await addQuestion(Number(form.querySelector('select').value), text));
      closeModal();
      render();
    } catch (err) {
      form.querySelector('.error').textContent = errorText(err, 'Could not save the question.');
    }
  };
}

export function initQuestions() {
  register({
    askQuestion,
    saveAnswer: (el, id) => change(id, { draft: el.value.trim() || null }, 'Answer saved'),
    suggestAnswer: async (id) => {
      const q = find(id);
      const p = byId(q.productId);
      if (!p) return;
      if (q.draft && !window.confirm('Replace the answer that is there now?')) return;
      await change(id, { draft: response(q.q, [p]) }, 'Suggestion saved. Check it before you use it.');
      render(true);
    },
    copyAnswer: (id) => (find(id).draft ? copyText(find(id).draft) : notice('Write an answer first')),
    answerDone: async (id) => {
      await change(id, { done: !find(id).done });
      render(true);
    },
    removeQuestion: (id) =>
      confirmBox('Delete this question?', 'It is removed for the whole team. This cannot be undone.', 'Delete', async () => {
        await deleteQuestion(id).catch((err) => {
          throw problem(errorText(err));
        });
        render(true);
      }),
  });
}
