// Éditeur de cartes (fenêtre modale) avec aperçu des formules.

import { modules, addCard, updateCard, currentModule } from '../model.js';
import { md } from '../md.js';
import { esc } from '../util.js';
import { openModal, toast } from '../ui.js';

/**
 * openCardEditor({ card })              : modifier une carte existante
 * openCardEditor({ moduleId, front })   : nouvelle carte (front pré-rempli possible)
 */
export function openCardEditor({ card = null, moduleId, front = '', onSave = null } = {}) {
  const mid = card ? card.module : moduleId || (currentModule() || {}).id;
  const opts = modules()
    .map((m) => `<option value="${m.id}"${m.id === mid ? ' selected' : ''}>M${m.n} · ${esc(m.title)}</option>`)
    .join('');
  const { el, close } = openModal(
    `
    <h2>${card ? 'Edit card' : 'New card'}</h2>
    <p class="muted">Write the answer yourself, in your own words. LaTeX: <code>$x^2$</code>, <code>$$\\sum_i$$</code>.</p>
    <label>Module<select name="module">${opts}</select></label>
    <div class="two">
      <label>Front (question)<textarea name="front" rows="4">${esc(card ? card.front : front)}</textarea></label>
      <div class="preview md" data-pf></div>
    </div>
    <div class="two">
      <label>Back (answer)<textarea name="back" rows="6">${esc(card ? card.back : '')}</textarea></label>
      <div class="preview md" data-pb></div>
    </div>
    <div class="row end"><button class="btn" data-close>Cancel</button>${card ? '' : '<button class="btn" data-more>Save + new</button>'}<button class="btn primary" data-save>Save</button></div>`,
    { wide: true }
  );
  const f = el.querySelector('[name=front]');
  const b = el.querySelector('[name=back]');
  const pf = el.querySelector('[data-pf]');
  const pb = el.querySelector('[data-pb]');
  const preview = () => {
    pf.innerHTML = md(f.value) || '<span class="muted">Preview</span>';
    pb.innerHTML = md(b.value) || '<span class="muted">Preview</span>';
  };
  f.addEventListener('input', preview);
  b.addEventListener('input', preview);
  preview();

  const save = (again) => {
    const front = f.value.trim();
    const back = b.value.trim();
    const module = el.querySelector('[name=module]').value;
    if (!front || !back) return toast('Front and back are both needed');
    if (card) updateCard(card.id, { front, back, module });
    else addCard(module, front, back);
    if (onSave) onSave({ front, back, module });
    if (again) {
      f.value = '';
      b.value = '';
      preview();
      f.focus();
      toast('Card saved');
    } else close();
  };
  el.querySelector('[data-save]').addEventListener('click', () => save(false));
  const more = el.querySelector('[data-more]');
  if (more) more.addEventListener('click', () => save(true));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(false);
  });
}
