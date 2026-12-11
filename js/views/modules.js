// Liste des modules et page d'un module (l'espace de travail sur ordinateur).

import { state, readNote, writeNote, refreshNote, addPhoto, onChange } from '../store.js';
import {
  modules, moduleById, moduleProgress, moduleStatus, weekOf, isDerived, setDerived, kataStatus, setKata,
  hintLevel, openHint, photos, removePhoto, checks, addCheck, lastPass, isDeferred, setDeferred, cards,
  deleteCard, explanations, notePath, logSession, failedCheck,
} from '../model.js';
import { md, mdInline } from '../md.js';
import { esc, monthLabel, fmtDate, fmtClock, debounce, DAY } from '../util.js';
import { bar, pill, toast, openModal, copyText } from '../ui.js';
import { hydratePhotos } from '../main.js';
import { openCardEditor } from './cards.js';
import { openExplain, explanationList } from './explain.js';

const STATUS = {
  done: ['Passed', 'good'],
  active: ['In progress', 'accent'],
  deferred: ['Go deeper', 'muted'],
  todo: ['Planned', 'muted'],
};

// ================================================================= liste

export function renderModules(el) {
  const c = state.curriculum;
  if (!c) {
    el.innerHTML = '<section class="card"><p>No curriculum loaded yet. <a href="#/settings">Connect your data repository</a>.</p></section>';
    return;
  }
  const rows = modules().map((m) => {
    const p = moduleProgress(m);
    const [label, kind] = STATUS[moduleStatus(m)];
    return `
      <a class="card module-row ${moduleStatus(m)}" href="#/module/${m.id}">
        <div class="num">${m.n}</div>
        <div class="grow">
          <div class="eyebrow">${monthLabel(m.month)} · ${m.track.map(esc).join(' + ')}</div>
          <h3>${mdInline(m.title)}</h3>
          ${bar(p.pct, `M${m.n} progress`)}
          <div class="muted small">derive ${p.derived}/${p.nDerive} · code ${p.passed}/${p.nCode}${p.passed ? ` (${p.clean} clean)` : ''} · ${p.nCards} cards</div>
        </div>
        ${pill(`${kind === 'good' ? '✓ ' : ''}${label}`, kind)}
      </a>`;
  });
  const fin = c.finale;
  const deeperCount = modules().reduce((n, m) => n + m.deeper.length, 0);
  el.innerHTML = `
    <h1>${esc(c.title || 'Modules')}</h1>
    <p class="muted">${modules().length} modules, about 16 h each. ${deeperCount} more topics wait in each module's “Go deeper” list.</p>
    <div class="stack">${rows.join('')}</div>
    ${fin ? `<section class="card muted-card"><div class="eyebrow">${monthLabel(fin.month)} onwards</div><h3>${esc(fin.title)}</h3><p>${esc(fin.what)}</p></section>` : ''}`;
}

// ================================================================= page d'un module

const noteDrafts = {};

export function renderModule(el, arg, ctx) {
  const [id, anchor] = String(arg || '').split('#');
  const m = moduleById(id);
  if (!m) {
    el.innerHTML = '<section class="card"><p>Module not found. <a href="#/modules">All modules</a></p></section>';
    return;
  }
  const kataRoot = (state.curriculum && state.curriculum.kataRoot) || '';

  el.innerHTML = `
    <div data-s="head"></div>
    <nav class="toc">${['plan', 'derive', 'code', 'know', 'notes', 'explain', 'check', 'deeper']
      .map((s) => `<a href="#/module/${m.id}#${s}" data-jump="${s}">${s === 'know' ? 'cards' : s}</a>`)
      .join('')}</nav>
    <section class="card" id="plan" data-s="plan"></section>
    <section class="card" id="derive" data-s="derive"></section>
    <section class="card" id="code" data-s="code"></section>
    <section class="card" id="know" data-s="know"></section>
    <section class="card" id="notes" data-s="notes"></section>
    <section class="card" id="explain" data-s="explain"></section>
    <section class="card" id="check" data-s="check"></section>
    <section class="card" id="deeper" data-s="deeper"></section>`;

  const S = {};
  el.querySelectorAll('[data-s]').forEach((s) => (S[s.dataset.s] = s));

  // ---------------------------------------------------------------- sections
  const draw = {
    head() {
      const p = moduleProgress(m);
      const [label, kind] = STATUS[moduleStatus(m)];
      S.head.innerHTML = `
        <p class="crumbs"><a href="#/modules">Modules</a> / M${m.n}</p>
        <div class="row between"><div class="eyebrow">${monthLabel(m.month, true)} · ${m.track.map(esc).join(' + ')}</div>${pill(label, kind)}</div>
        <h1>${mdInline(m.title)}</h1>
        ${bar(p.pct, 'module progress')}
        <p class="muted small">derive ${p.derived}/${p.nDerive} · code ${p.passed}/${p.nCode} · ${p.nCards} cards · check ${p.pass ? '✓ passed' : 'not passed'}</p>
        <p>${md(m.why)}</p>
        ${(m.notion || []).length ? `<p class="small">Notion: ${m.notion.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener">page ${i + 1} ↗</a>`).join(' · ')}</p>` : ''}`;
    },

    plan() {
      const wk = weekOf(m);
      S.plan.innerHTML = `
        <h2>Plan</h2>
        <ol class="weeks">${m.weeks
          .map(
            (w, i) => `<li class="${i + 1 === wk ? 'now' : ''}"><b>Week ${i + 1}</b> ${mdInline(w.focus)}
              ${w.read.length ? `<br><span class="muted small">Read: ${w.read.map((r) => esc((m.resources.find((x) => x.id === r) || {}).title || r)).join('; ')}</span>` : ''}</li>`
          )
          .join('')}</ol>
        <h3>Resources (all free)</h3>
        <ul class="plain links">${m.resources
          .map((r) => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)} ↗</a>${r.what ? `<br><span class="muted small">${esc(r.what)}</span>` : ''}</li>`)
          .join('')}</ul>`;
    },

    derive() {
      S.derive.innerHTML = `
        <h2>Derive <span class="muted small">on paper, closed book, then photograph it</span></h2>
        ${m.derive
          .map((d) => {
            const done = isDerived(m, d);
            const lvl = hintLevel(m, d.id);
            const ph = photos(m, d.id);
            return `
            <article class="item ${done ? 'done' : ''}" id="${d.id}">
              <label class="check"><input type="checkbox" data-derive="${d.id}"${done ? ' checked' : ''}><span>${mdInline(d.title)}</span></label>
              <div class="md prompt">${md(d.prompt)}</div>
              ${hintsHtml(d, lvl)}
              <div class="photos">${ph
                .map((x) => `<figure><img data-path="${esc(x.path)}" alt="derivation photo"><button class="btn tiny" data-rmphoto="${esc(x.key)}" title="Remove">×</button></figure>`)
                .join('')}
                <label class="btn small">📷 Add photo<input type="file" accept="image/*" capture="environment" hidden data-photo="${d.id}"></label>
              </div>
            </article>`;
          })
          .join('')}`;
      hydratePhotos(S.derive);
    },

    code() {
      S.code.innerHTML = `
        <h2>Code <span class="muted small">NumPy first, no AI; tests decide</span></h2>
        ${kataRoot ? `<p class="small muted">Run the tests from <code>${esc(kataRoot)}</code> with the Fundamentals venv.</p>` : ''}
        ${m.code
          .map((k) => {
            const st = kataStatus(m, k);
            const lvl = hintLevel(m, k.id);
            const stLabel = st === 'clean' ? pill('✓ Passed clean', 'good') : st === 'hints' ? pill('✓ Passed with hints', 'accent') : pill('To do', 'muted');
            let tests = '';
            if (k.tests === 'ready' && k.test)
              tests = `<div class="cmd"><code>${esc(k.test)}</code><button class="btn tiny" data-copy="${esc(k.test)}">copy</button></div>`;
            else if (k.tests === 'external' && k.external)
              tests = `<p class="small">Tests: <a href="${esc(k.external.url)}" target="_blank" rel="noopener">${esc(k.external.title)} ↗</a></p>`;
            else if (k.tests === 'none') tests = '<p class="small muted">No tests: a notebook task.</p>';
            else tests = '<p class="small muted">Tests not written yet: write the test first (compare with the library), then the code.</p>';
            return `
            <article class="item ${st !== 'todo' ? 'done' : ''}" id="${k.id}">
              <div class="row between"><b>${mdInline(k.title)}</b>${stLabel}</div>
              <div class="md prompt">${md(k.spec)}</div>
              ${k.file ? `<p class="small muted">File: <code>${esc(k.file)}</code></p>` : ''}
              ${tests}
              ${hintsHtml(k, lvl)}
              <div class="row">${
                st === 'todo'
                  ? `<button class="btn small primary" data-pass="${k.id}">Mark as passed</button>`
                  : `<button class="btn small" data-unpass="${k.id}">Undo</button>`
              }</div>
            </article>`;
          })
          .join('')}`;
    },

    know() {
      const mine = cards()
        .filter((c) => c.module === m.id)
        .sort((a, b) => (b.created || 0) - (a.created || 0));
      S.know.innerHTML = `
        <div class="row between"><h2>Cards <span class="muted small">${mine.length}</span></h2>
          <div class="row"><a class="btn small" href="#/review/${m.id}">Review these</a><button class="btn small primary" data-newcard>+ New card</button></div></div>
        <details${mine.length ? '' : ' open'}><summary>Prompts to turn into cards (you write the answer)</summary>
          <ul class="plain">${(m.cardPrompts || [])
            .map((p, i) => `<li class="row between"><span>${mdInline(p)}</span><button class="btn tiny" data-prompt="${i}">use</button></li>`)
            .join('')}</ul>
        </details>
        <ul class="plain cards">${mine
          .map(
            (c) => `<li><div class="md small">${md(c.front)}</div>
              <div class="row between small muted"><span>${c.state === 'new' ? 'new' : `due ${fmtDate(c.due)}`}</span>
              <span><button class="btn tiny" data-editcard="${c.id}">edit</button> <button class="btn tiny" data-delcard="${c.id}">delete</button></span></div></li>`
          )
          .join('')}</ul>`;
    },

    notes() {
      const path = notePath(m);
      S.notes.innerHTML = `
        <div class="row between"><h2>One-page sheet</h2><span class="small muted" data-notestate></span></div>
        <p class="small muted">Key equations, the 5-line summaries, failure modes, your exact questions. Markdown and LaTeX. Saved in <code>${esc(path)}</code>.</p>
        <div class="editor">
          <textarea data-note spellcheck="true" placeholder="# ${esc(m.title)}\n\n## Key equations\n$$ ... $$\n\n## Failure modes\n- ..."></textarea>
          <div class="preview md" data-notepreview></div>
        </div>`;
      const ta = S.notes.querySelector('[data-note]');
      const pv = S.notes.querySelector('[data-notepreview]');
      const stateEl = S.notes.querySelector('[data-notestate]');
      const show = () => {
        pv.innerHTML = md(ta.value) || '<p class="muted">Preview</p>';
        hydratePhotos(pv);
      };
      const save = debounce(async () => {
        await writeNote(path, ta.value);
        delete noteDrafts[path];
        stateEl.textContent = 'saved';
      }, 700);
      ta.addEventListener('input', () => {
        noteDrafts[path] = ta.value;
        stateEl.textContent = 'editing…';
        show();
        save();
      });
      (async () => {
        ta.value = noteDrafts[path] ?? (await readNote(path));
        show();
        try {
          const fresh = await refreshNote(path);
          if (fresh !== null && document.activeElement !== ta && noteDrafts[path] === undefined) {
            ta.value = fresh;
            show();
          }
        } catch (e) {
          stateEl.textContent = 'offline copy';
        }
      })();
    },

    explain() {
      S.explain.innerHTML = `
        <div class="row between"><h2>Explain it out loud</h2><button class="btn small" data-explain>🎙 Record</button></div>
        ${explanationList(explanations(m))}`;
    },

    check() {
      const ck = m.check;
      const list = checks(m);
      const f = failedCheck(m);
      const titles = (ids, arr) => ids.map((i) => mdInline((arr.find((x) => x.id === i) || {}).title || i)).join('; ');
      S.check.innerHTML = `
        <h2>Closed-book check</h2>
        <p>Blank page, no notes, no AI. ① Derive <b>${titles(ck.derive, m.derive)}</b> in ${ck.deriveMinutes} min.
          ② Re-code <b>${titles(ck.code, m.code)}</b> from memory in ${ck.codeMinutes} min, until the tests pass.</p>
        ${f ? `<p class="note warn">! Last attempt failed on ${fmtDate(f.at)}. Retry by ${fmtDate(f.at + 7 * DAY)}, then close the module either way.</p>` : ''}
        <div class="row"><button class="btn primary" data-startcheck>Start the check</button></div>
        ${
          list.length
            ? `<ul class="plain">${list
                .slice()
                .reverse()
                .map((c) => `<li>${c.result === 'pass' ? pill('✓ pass', 'good') : pill('fail', 'bad')} ${fmtDate(c.at)} · ${c.minutes || 0} min${c.note ? ` — ${esc(c.note)}` : ''}</li>`)
                .join('')}</ul>`
            : ''
        }`;
    },

    deeper() {
      S.deeper.innerHTML = `
        <h2>Go deeper <span class="muted small">ideas for later, not scheduled</span></h2>
        <ul class="plain">${m.deeper
          .map((d) => `<li>${d.url ? `<a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.title)} ↗</a>` : esc(d.title)}${d.note ? `<br><span class="muted small">${mdInline(d.note)}</span>` : ''}</li>`)
          .join('')}</ul>
        <div class="row">${
          isDeferred(m)
            ? '<button class="btn small" data-defer="0">Bring this module back into the plan</button>'
            : lastPass(m)
              ? ''
              : '<button class="btn small" data-defer="1">Move this whole module to Go deeper</button>'
        }</div>`;
    },
  };

  const refresh = (...names) => names.forEach((n) => draw[n]());
  Object.keys(draw).forEach((n) => draw[n]());

  // ---------------------------------------------------------------- actions
  el.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.derive) {
      setDerived(m, m.derive.find((d) => d.id === t.dataset.derive), t.checked);
      refresh('head', 'derive');
    } else if (t.dataset.photo && t.files[0]) {
      toast('Saving photo…');
      await addPhoto(m.id, t.dataset.photo, t.files[0]);
      refresh('derive');
    }
  });

  el.addEventListener('click', (e) => {
    const t = e.target.closest('button, a[data-jump]');
    if (!t) return;
    const d = t.dataset;
    if (d.jump) {
      e.preventDefault();
      const target = el.querySelector(`#${d.jump}`);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (d.hint) {
      const [itemId, level] = d.hint.split(':');
      const lv = Number(level);
      const msg = lv === 1
        ? 'Open hint 1 (where to look)?'
        : `Stuck for 20 minutes? Write your exact question in the notes first.\n\nOpen hint ${lv}? It will be counted.`;
      if (window.confirm(msg)) {
        openHint(m, itemId, lv);
        refresh(m.derive.some((x) => x.id === itemId) ? 'derive' : 'code');
      }
    } else if (d.pass || d.unpass) {
      const k = m.code.find((x) => x.id === (d.pass || d.unpass));
      setKata(m, k, !!d.pass);
      refresh('head', 'code');
    } else if (d.copy) copyText(d.copy);
    else if (d.rmphoto) {
      if (window.confirm('Remove this photo from the list? (The file stays in your repository.)')) {
        removePhoto(d.rmphoto);
        refresh('derive');
      }
    } else if (d.newcard !== undefined) openCardEditor({ moduleId: m.id, onSave: () => refresh('head', 'know') });
    else if (d.prompt !== undefined) openCardEditor({ moduleId: m.id, front: m.cardPrompts[Number(d.prompt)], onSave: () => refresh('head', 'know') });
    else if (d.editcard) {
      const c = cards().find((x) => x.id === d.editcard);
      if (c) openCardEditor({ card: c, onSave: () => refresh('know') });
    } else if (d.delcard) {
      if (window.confirm('Delete this card?')) {
        deleteCard(d.delcard);
        refresh('head', 'know');
      }
    } else if (d.explain !== undefined) {
      const w = m.weeks[weekOf(m) - 1];
      openExplain(m, w ? `This week: ${w.focus}` : null);
    } else if (d.startcheck !== undefined) startCheck(m, () => refresh('head', 'check', 'deeper'));
    else if (d.defer) {
      const yes = d.defer === '1';
      if (!yes || window.confirm('Move this module to Go deeper? The next module becomes current.')) {
        setDeferred(m, yes);
        refresh('head', 'deeper');
      }
    }
  });

  const off = onChange((kind) => {
    if (kind.startsWith('explain') || kind === 'progress.json') refresh('explain');
  });

  if (anchor) {
    setTimeout(() => {
      const target = el.querySelector(`#${CSS.escape(anchor)}`);
      if (target) target.scrollIntoView({ block: 'start' });
    }, 30);
  }
  ctx.anchor = anchor;

  // Un contrôle en cours (page rechargée, ordinateur en veille) reprend tout seul, chronomètre compris.
  const running = JSON.parse(localStorage.getItem(CHECK_KEY) || 'null');
  if (running && running.module === m.id && !document.querySelector('.overlay')) {
    startCheck(m, () => refresh('head', 'check', 'deeper'));
  }
  return () => off();
}

function hintsHtml(item, level) {
  const hints = item.hints || [];
  if (!hints.length) return '';
  const shown = hints.slice(0, level).map((h, i) => `<div class="hint"><span class="tag">hint ${i + 1}</span> ${mdInline(h)}</div>`).join('');
  const next = level < hints.length ? `<button class="btn tiny" data-hint="${item.id}:${level + 1}">Hint ${level + 1} of ${hints.length}</button>` : '';
  return `<div class="hints">${shown}${next}</div>`;
}

// ================================================================= vérification à livre fermé

const CHECK_KEY = 'cockpit.check';

function startCheck(m, done) {
  const ck = m.check;
  let st = JSON.parse(localStorage.getItem(CHECK_KEY) || 'null');
  if (!st || st.module !== m.id) {
    st = { module: m.id, start: Date.now(), phase: 'derive', phaseStart: Date.now() };
    localStorage.setItem(CHECK_KEY, JSON.stringify(st));
  }
  const save = () => localStorage.setItem(CHECK_KEY, JSON.stringify(st));
  let timer = null;
  const { el, close } = openModal('<div data-body></div>', { wide: true, dismissable: false, solid: true, onClose: () => clearInterval(timer) });
  const body = el.querySelector('[data-body]');

  const items = (ids, arr) => ids.map((i) => arr.find((x) => x.id === i)).filter(Boolean);

  function drawPhase() {
    clearInterval(timer);
    if (st.phase === 'result') {
      const all = [...items(ck.derive, m.derive), ...items(ck.code, m.code)];
      body.innerHTML = `
        <h2>Result · M${m.n}</h2>
        <p>Compare with the sources (not with AI). Tick what you got fully right.</p>
        <ul class="plain">${all.map((x) => `<li><label class="check"><input type="checkbox" data-ok="${x.id}"><span>${mdInline(x.title)}</span></label></li>`).join('')}</ul>
        <label>Note (what failed, what to re-read)<textarea rows="3" data-note></textarea></label>
        <div class="row end"><button class="btn" data-cancel>Abandon</button><button class="btn primary" data-finish>Save result</button></div>`;
      return;
    }
    const derive = st.phase === 'derive';
    const limit = (derive ? ck.deriveMinutes : ck.codeMinutes) * 60000;
    const list = derive ? items(ck.derive, m.derive) : items(ck.code, m.code);
    body.innerHTML = `
      <div class="eyebrow">Closed-book check · M${m.n} · part ${derive ? '1 of 2: derive' : '2 of 2: code'}</div>
      <div class="clock huge" data-clock></div>
      <ul>${list.map((x) => `<li><b>${mdInline(x.title)}</b>${derive ? '' : x.test ? `<br><code>${esc(x.test)}</code>` : ''}</li>`).join('')}</ul>
      <p class="muted small">${derive ? 'Blank page. Write everything by hand.' : 'Empty file, tests only. No notes, no AI, no autocomplete.'}</p>
      <div class="row end"><button class="btn" data-cancel>Abandon</button><button class="btn primary" data-next>${derive ? 'Done: go to the code part' : 'Done: grade myself'}</button></div>`;
    const clock = body.querySelector('[data-clock]');
    const tickFn = () => {
      const left = limit - (Date.now() - st.phaseStart);
      clock.textContent = left >= 0 ? fmtClock(left) : `+${fmtClock(-left)}`;
      clock.classList.toggle('over', left < 0);
    };
    tickFn();
    timer = setInterval(tickFn, 500);
  }

  body.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.next !== undefined) {
      st.phase = st.phase === 'derive' ? 'code' : 'result';
      st.phaseStart = Date.now();
      save();
      drawPhase();
    } else if (t.dataset.cancel !== undefined) {
      if (window.confirm('Abandon this check? Nothing is recorded.')) {
        localStorage.removeItem(CHECK_KEY);
        close();
      }
    } else if (t.dataset.finish !== undefined) {
      const boxes = [...body.querySelectorAll('[data-ok]')];
      const passed = boxes.filter((b) => b.checked).map((b) => b.dataset.ok);
      const result = passed.length === boxes.length ? 'pass' : 'fail';
      const minutes = Math.round((Date.now() - st.start) / 60000);
      addCheck(m, { result, minutes, passed, note: body.querySelector('[data-note]').value.trim() });
      logSession({ module: m.id, kind: 'check', start: st.start, minutes });
      localStorage.removeItem(CHECK_KEY);
      close();
      toast(result === 'pass' ? `M${m.n} passed. Re-check in 8 weeks.` : 'Recorded as failed: one extra week at most.');
      done();
    }
  });
  drawPhase();
}
