// Progression : heures par semaine, état des modules, journal des sessions.

import { state } from '../store.js';
import { modules, moduleProgress, moduleStatus, sessions, removeSession, weeklyMinutes, weeklyHours, logSession, moduleById, cards } from '../model.js';
import { esc, fmtMinutes, fmtDate, isoDate } from '../util.js';
import { mdInline } from '../md.js';
import { bar, pill, toast } from '../ui.js';

function weekChart(weeks, budgetMin) {
  const max = Math.max(budgetMin * 1.25, ...weeks.map((w) => w.work + w.cards), 60);
  const pct = (v) => (100 * v) / max;
  const label = (w) => new Date(w.start).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const cols = weeks
    .map((w, i) => {
      const total = w.work + w.cards;
      const tip = `Week of ${label(w)}: ${fmtMinutes(total)} (sessions ${fmtMinutes(w.work)}, cards ${fmtMinutes(w.cards)})`;
      return `<div class="col" tabindex="0" title="${esc(tip)}" aria-label="${esc(tip)}">
        <div class="stack-bar" style="height:${pct(total)}%">
          ${w.cards > 0 ? `<span class="seg s2" style="flex:${w.cards}"></span>` : ''}
          ${w.work > 0 ? `<span class="seg s1" style="flex:${w.work}"></span>` : ''}
        </div>
        <span class="tick">${i % 2 === weeks.length % 2 ? '' : label(w)}</span>
      </div>`;
    })
    .join('');
  return `
    <figure class="chart" aria-label="Hours per week, last ${weeks.length} weeks">
      <div class="legend"><span><i class="sw s1"></i>Work sessions</span><span><i class="sw s2"></i>Flashcards</span><span><i class="sw budget"></i>${weeklyHours()} h budget</span></div>
      <div class="plot">
        <div class="budget" style="bottom:${pct(budgetMin)}%"><span>${weeklyHours()} h</span></div>
        ${cols}
      </div>
    </figure>
    <details><summary class="small">Show as a table</summary>
      <table class="small"><thead><tr><th>Week of</th><th>Sessions</th><th>Cards</th><th>Total</th></tr></thead><tbody>
      ${weeks.map((w) => `<tr><td>${label(w)}</td><td>${fmtMinutes(w.work)}</td><td>${fmtMinutes(w.cards)}</td><td>${fmtMinutes(w.work + w.cards)}</td></tr>`).join('')}
      </tbody></table></details>`;
}

export function renderProgress(el, arg, ctx) {
  if (!state.curriculum) {
    el.innerHTML = '<section class="card"><p>No curriculum loaded yet.</p></section>';
    return;
  }
  const weeks = weeklyMinutes(12);
  const budget = weeklyHours() * 60;
  const last4 = weeks.slice(-4).reduce((s, w) => s + w.work + w.cards, 0) / 4;
  const ss = sessions();
  const moduleOpts = modules().map((m) => `<option value="${m.id}">M${m.n} · ${esc(m.title)}</option>`).join('');

  el.innerHTML = `
    <h1>Progress</h1>
    <section class="card">
      <div class="row between"><h2>Hours per week</h2><span class="muted small">last 4 weeks: ${fmtMinutes(last4)} / week</span></div>
      ${weekChart(weeks, budget)}
    </section>

    <section class="card">
      <h2>Modules</h2>
      <table class="modules-table">
        <thead><tr><th>#</th><th>Module</th><th>Derive</th><th>Code (clean)</th><th>Cards</th><th>Check</th></tr></thead>
        <tbody>${modules()
          .map((m) => {
            const p = moduleProgress(m);
            const st = moduleStatus(m);
            return `<tr class="${st}"><td>${m.n}</td><td><a href="#/module/${m.id}">${mdInline(m.title)}</a>${bar(p.pct)}</td>
              <td>${p.derived}/${p.nDerive}</td><td>${p.passed}/${p.nCode} (${p.clean})</td><td>${p.nCards}</td>
              <td>${p.pass ? pill('✓ pass', 'good') : st === 'deferred' ? pill('deferred', 'muted') : '—'}</td></tr>`;
          })
          .join('')}</tbody>
      </table>
      <p class="small muted">${cards().length} cards in total. “Clean” = passed without opening a hint.</p>
    </section>

    <section class="card">
      <h2>Log time by hand</h2>
      <p class="small muted">For a session done away from the app (paper, train, library).</p>
      <div class="row wrap">
        <select data-lm>${moduleOpts}</select>
        <select data-lk><option>theory</option><option>code</option><option>reading</option><option>other</option></select>
        <input type="number" min="1" value="60" data-lmin aria-label="Minutes"> <span class="muted">min on</span>
        <input type="date" value="${isoDate()}" data-ld aria-label="Date">
        <button class="btn primary" data-log>Log</button>
      </div>
    </section>

    <section class="card">
      <h2>Sessions</h2>
      ${
        ss.length
          ? `<ul class="plain">${ss
              .slice(0, 30)
              .map((s) => {
                const m = moduleById(s.module);
                return `<li class="row between"><span>${fmtDate(s.start)} · <b>${fmtMinutes(s.minutes)}</b> ${esc(s.kind)}${m ? ` · M${m.n}` : ''} <span class="muted small">${esc(s.device || '')}</span></span>
                  <button class="btn tiny" data-rm="${esc(s.key)}">delete</button></li>`;
              })
              .join('')}</ul>`
          : '<p class="muted">No session logged yet. Use ▶ Session in the header.</p>'
      }
    </section>`;

  el.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.rm && window.confirm('Delete this session?')) {
      removeSession(t.dataset.rm);
      ctx.rerender();
    } else if (t.dataset.log !== undefined) {
      const minutes = Number(el.querySelector('[data-lmin]').value);
      const day = el.querySelector('[data-ld]').value;
      if (!minutes || !day) return toast('Minutes and date are needed');
      logSession({ module: el.querySelector('[data-lm]').value, kind: el.querySelector('[data-lk]').value, start: new Date(`${day}T12:00:00`).getTime(), minutes });
      toast(`Logged ${fmtMinutes(minutes)}`);
      ctx.rerender();
    }
  });
}
