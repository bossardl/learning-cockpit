// Écran « Today » : ce qu'il y a à faire maintenant, pensé d'abord pour le téléphone.

import { state, setCurriculum } from '../store.js';
import {
  modules, currentModule, plannedModule, weekOf, rechecksDue, failedCheck, cards, newPerDay,
  isDerived, kataStatus, lastPass, minutesThisWeek, weeklyHours, moduleProgress,
} from '../model.js';
import { dueToday } from '../srs.js';
import { esc, fmtMinutes, monthLabel, monthKey, DAY, fmtDate } from '../util.js';
import { mdInline } from '../md.js';
import { bar, toast } from '../ui.js';
import { startTimer } from '../main.js';
import { openExplain } from './explain.js';

function onboarding(el) {
  el.innerHTML = `
    <section class="card hero">
      <h1>Learning Cockpit</h1>
      <p>Your plan, notes, flashcards and progress live as plain files in a private GitHub repository.
      This app reads and writes them, on your phone and on your computer.</p>
      <div class="stack">
        <a class="btn primary" href="#/settings">Connect my GitHub data repository</a>
        <label class="btn">Open a curriculum file<input type="file" accept="application/json,.json" hidden data-file></label>
        <button class="btn" data-sample>Try the sample curriculum (local only)</button>
      </div>
    </section>`;
  el.querySelector('[data-file]').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data.modules) throw new Error('no "modules" in this file');
      await setCurriculum(data);
      location.hash = '#/today';
    } catch (err) {
      toast(`Not a curriculum: ${err.message}`);
    }
  });
  el.querySelector('[data-sample]').addEventListener('click', async () => {
    const data = await (await fetch('sample/curriculum.sample.json')).json();
    await setCurriculum(data);
    location.hash = '#/today';
  });
}

function nextItems(m, week) {
  const w = m.weeks[week - 1] || { do: [] };
  const out = [];
  for (const id of w.do) {
    if (id === 'check') {
      if (!lastPass(m)) out.push(`<li><a href="#/module/${m.id}#check">Closed-book check</a></li>`);
      continue;
    }
    const d = m.derive.find((x) => x.id === id);
    if (d && !isDerived(m, d)) out.push(`<li><span class="tag">derive</span> <a href="#/module/${m.id}#${d.id}">${mdInline(d.title)}</a></li>`);
    const k = m.code.find((x) => x.id === id);
    if (k && kataStatus(m, k) === 'todo') out.push(`<li><span class="tag">code</span> <a href="#/module/${m.id}#${k.id}">${mdInline(k.title)}</a></li>`);
  }
  return out;
}

export function renderToday(el) {
  const c = state.curriculum;
  if (!c) return onboarding(el);

  const now = Date.now();
  const cur = currentModule();
  const planned = plannedModule(now);
  const parts = [];

  // --- bandeaux
  if (c.start && now < new Date(`${c.start}T00:00:00`).getTime()) {
    parts.push(`<div class="note">The plan starts on ${esc(new Date(`${c.start}T00:00:00`).toLocaleDateString())}. You can start module 1 early.</div>`);
  }
  if (cur && planned && planned.n > cur.n) {
    parts.push(`<div class="note warn"><b>${'!'} Behind plan.</b> ${monthLabel(monthKey(now), true)} is planned for M${planned.n}; you are on M${cur.n}.
      No catch-up: pass M${cur.n}'s check, or move the <i>last</i> module to Go deeper.</div>`);
  }
  for (const m of rechecksDue(now)) {
    parts.push(`<div class="note"><b>Re-check due:</b> <a href="#/module/${m.id}#check">M${m.n} · ${mdInline(m.title)}</a> (8 weeks since your last pass).</div>`);
  }
  if (cur) {
    const f = failedCheck(cur);
    if (f) parts.push(`<div class="note warn"><b>! Check failed</b> on ${fmtDate(f.at)}. One extra week at most: retry by ${fmtDate(f.at + 7 * DAY)}, then close the module either way.</div>`);
  }

  // --- cartes
  const all = cards();
  const due = dueToday(all, now, newPerDay());
  parts.push(`
    <section class="card">
      <div class="row between"><h2>Flashcards</h2><span class="big-number">${due.total}</span></div>
      ${
        all.length
          ? `<p class="muted">${due.due} to review · ${due.fresh} new · ${all.length} cards in total</p>
             <div class="row"><a class="btn primary" href="#/review">${due.total ? 'Review now' : 'Nothing due — browse'}</a></div>`
          : `<p class="muted">No cards yet. Write your first ones right after a session, in the module's “Know” section.</p>`
      }
    </section>`);

  // --- module en cours
  if (cur) {
    const week = weekOf(cur, now);
    const w = cur.weeks[week - 1] || { focus: '', read: [] };
    const reads = (w.read || []).map((rid) => cur.resources.find((r) => r.id === rid)).filter(Boolean);
    const next = nextItems(cur, week);
    const p = moduleProgress(cur);
    parts.push(`
      <section class="card">
        <div class="eyebrow">M${cur.n} · ${monthLabel(cur.month, true)} · week ${week} of 4</div>
        <h2><a href="#/module/${cur.id}">${mdInline(cur.title)}</a></h2>
        ${bar(p.pct, 'module progress')}
        <p><b>This week:</b> ${mdInline(w.focus)}</p>
        ${
          reads.length
            ? `<ul class="plain links">${reads
                .map((r) => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)} ↗</a>${r.what ? `<br><span class="muted">${esc(r.what)}</span>` : ''}</li>`)
                .join('')}</ul>`
            : ''
        }
        ${next.length ? `<h3>Next</h3><ul class="plain">${next.join('')}</ul>` : `<p class="muted">This week's items are done.</p>`}
      </section>`);
  } else if (modules().length) {
    const fin = c.finale;
    parts.push(`<section class="card"><h2>${fin ? esc(fin.title) : 'All modules closed'}</h2><p>${fin ? esc(fin.what) : ''}</p></section>`);
  }

  // --- temps
  const minutes = minutesThisWeek(now);
  const budget = weeklyHours() * 60;
  parts.push(`
    <section class="card">
      <div class="row between"><h2>This week</h2><span>${fmtMinutes(minutes)} / ${weeklyHours()} h</span></div>
      ${bar((100 * minutes) / budget, 'hours this week')}
      <div class="row"><button class="btn" data-start>▶ Start a session</button><button class="btn" data-explain${cur ? '' : ' disabled'}>🎙 Explain it out loud</button></div>
    </section>`);

  // --- rythme et règles
  parts.push(`
    <details class="card">
      <summary><h2>Rhythm and rules</h2></summary>
      <ul class="plain">${(c.rhythm || []).map((r) => `<li><b>${esc(r.when)}</b><br>${esc(r.what)}</li>`).join('')}</ul>
      <ul>${(c.rules || []).map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    </details>`);

  el.innerHTML = parts.join('');
  el.querySelector('[data-start]').addEventListener('click', () => startTimer());
  const ex = el.querySelector('[data-explain]');
  if (ex && cur) {
    const w = cur.weeks[weekOf(cur, now) - 1];
    ex.addEventListener('click', () => openExplain(cur, w ? `This week: ${w.focus}` : null));
  }
}
