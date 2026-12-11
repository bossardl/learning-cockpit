// Révision des cartes (téléphone d'abord) : espace = montrer, 1–4 = noter.

import { cards, gradeCard, newPerDay, logReview, moduleById, modules } from '../model.js';
import { buildQueue, GRADES, previewLabel } from '../srs.js';
import { md } from '../md.js';
import { esc, fmtDate, MIN } from '../util.js';
import { openCardEditor } from './cards.js';

export function renderReview(el, arg, ctx) {
  const moduleId = arg || null;
  let queue = buildQueue(cards(), Date.now(), newPerDay(), moduleId);
  let showing = false;
  let shownAt = Date.now();
  let reviewed = 0;
  let seconds = 0;

  function filterBar() {
    const opts = modules()
      .map((m) => `<option value="${m.id}"${m.id === moduleId ? ' selected' : ''}>M${m.n} · ${esc(m.title)}</option>`)
      .join('');
    return `<div class="row between"><select data-filter aria-label="Filter by module"><option value="">All modules</option>${opts}</select>
      <button class="btn small" data-new>+ Card</button></div>`;
  }

  function draw() {
    const card = queue[0];
    if (!card) {
      const upcoming = cards()
        .filter((c) => !c.deleted && c.state !== 'new' && (!moduleId || c.module === moduleId))
        .sort((a, b) => a.due - b.due)[0];
      el.innerHTML = `${filterBar()}
        <section class="card center">
          <h2>${reviewed ? `Done: ${reviewed} reviews` : 'Nothing due'}</h2>
          <p class="muted">${upcoming ? `Next card due ${fmtDate(upcoming.due)}.` : 'Write cards in each module’s “Know” section.'}</p>
          <a class="btn" href="#/today">Back to Today</a>
        </section>`;
      return;
    }
    const m = moduleById(card.module);
    el.innerHTML = `${filterBar()}
      <section class="card flash">
        <div class="row between"><span class="eyebrow">${m ? `M${m.n} · ${esc(m.title)}` : 'No module'} · ${card.state}</span>
          <span class="muted">${queue.length} left</span></div>
        <div class="face front md">${md(card.front)}</div>
        ${showing ? `<hr><div class="face back md">${md(card.back)}</div>` : ''}
      </section>
      <div class="answer">
        ${
          showing
            ? GRADES.map((g) => `<button class="btn grade g${g.g}" data-grade="${g.g}"><b>${g.label}</b><small>${previewLabel(card, g.g)}</small></button>`).join('')
            : `<button class="btn primary big wide" data-show>Show answer <small class="hide-phone">(space)</small></button>`
        }
      </div>
      <p class="row end"><button class="btn link" data-edit>Edit this card</button></p>`;
  }

  function grade(g) {
    const card = queue.shift();
    seconds += Math.min(60, (Date.now() - shownAt) / 1000);
    reviewed++;
    const next = gradeCard(card, g);
    if (next.due - Date.now() < 20 * MIN) queue.push(next);
    showing = false;
    shownAt = Date.now();
    draw();
  }

  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-show],[data-grade],[data-edit],[data-new]');
    if (!t) return;
    if (t.dataset.show !== undefined) {
      showing = true;
      draw();
    } else if (t.dataset.grade) grade(Number(t.dataset.grade));
    else if (t.dataset.edit !== undefined && queue[0]) {
      openCardEditor({ card: queue[0], onSave: (c) => { queue[0] = { ...queue[0], ...c }; draw(); } });
    } else if (t.dataset.new !== undefined) {
      openCardEditor({ moduleId: moduleId || undefined, onSave: () => { queue = buildQueue(cards(), Date.now(), newPerDay(), moduleId); draw(); } });
    }
  });
  el.addEventListener('change', (e) => {
    if (e.target.matches('[data-filter]')) location.hash = e.target.value ? `#/review/${e.target.value}` : '#/review';
  });

  const onKey = (e) => {
    if (document.querySelector('.overlay') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if (!queue[0]) return;
    if (!showing && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      showing = true;
      draw();
    } else if (showing && /^[1-4]$/.test(e.key)) grade(Number(e.key));
  };
  document.addEventListener('keydown', onKey);

  draw();
  ctx.ownsData = true;
  return () => {
    document.removeEventListener('keydown', onKey);
    if (reviewed) logReview(reviewed, seconds);
  };
}
