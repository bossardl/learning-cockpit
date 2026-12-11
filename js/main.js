// Point d'entrée : en-tête, navigation, routeur, minuteur de session.

import { state, init, onChange, sync, flushSoon, isGitHub, photoUrl } from './store.js';
import { modules, moduleById, currentModule, logSession } from './model.js';
import { esc, fmtClock, fmtMinutes } from './util.js';
import { openModal, toast } from './ui.js';
import { renderToday } from './views/today.js';
import { renderReview } from './views/review.js';
import { renderModules, renderModule } from './views/modules.js';
import { renderProgress } from './views/progress.js';
import { renderSettings } from './views/settings.js';
import { dueToday } from './srs.js';
import { cards, newPerDay } from './model.js';

const ROUTES = {
  today: renderToday,
  review: renderReview,
  modules: renderModules,
  module: renderModule,
  progress: renderProgress,
  settings: renderSettings,
};

const NAV = [
  ['today', 'Today', '◎'],
  ['review', 'Cards', '▤'],
  ['modules', 'Modules', '☰'],
  ['progress', 'Progress', '▮'],
  ['settings', 'Settings', '⚙'],
];

const view = document.getElementById('view');
let cleanup = null;
let pendingRerender = false;

function parseHash() {
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  return { name: ROUTES[name] ? name : 'today', arg: arg ? decodeURIComponent(arg) : null };
}

export function route({ keepScroll = false } = {}) {
  const { name, arg } = parseHash();
  const y = window.scrollY;
  if (cleanup) {
    try {
      cleanup();
    } catch (e) {
      console.error(e);
    }
    cleanup = null;
  }
  pendingRerender = false;
  // Conteneur neuf à chaque rendu : les écouteurs posés par la vue précédente disparaissent avec lui.
  const host = document.createElement('div');
  view.replaceChildren(host);
  const ctx = { rerender: () => route({ keepScroll: true }), arg };
  try {
    cleanup = ROUTES[name](host, arg, ctx) || null;
  } catch (e) {
    console.error(e);
    host.innerHTML = `<div class="card error"><h2>Something went wrong</h2><pre>${esc(e.stack || e.message)}</pre></div>`;
  }
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === name || (name === 'module' && a.dataset.route === 'modules')));
  window.scrollTo(0, keepScroll ? y : 0);
  hydratePhotos(view);
  renderNavBadges();
}

/** Remplace les images « photos/... » par leur contenu (dépôt privé : lecture authentifiée). */
export async function hydratePhotos(root) {
  for (const img of root.querySelectorAll('img[data-path]:not([src])')) {
    try {
      const url = await photoUrl(img.dataset.path);
      if (url) img.src = url;
      else img.alt = 'photo not available offline';
    } catch (e) {
      img.alt = 'photo could not be loaded';
    }
  }
}

function editing() {
  const a = document.activeElement;
  return a && view.contains(a) && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && a.type !== 'checkbox'));
}

// ---------------------------------------------------------------- en-tête

function renderShell() {
  document.getElementById('nav').innerHTML = NAV.map(
    ([r, label, icon]) => `<a href="#/${r}" data-route="${r}"><span class="ico" aria-hidden="true">${icon}</span><span>${label}</span><span class="badge" data-badge="${r}"></span></a>`
  ).join('');
  renderSyncPill();
  renderTimer();
}

function renderNavBadges() {
  const b = document.querySelector('[data-badge="review"]');
  if (!b) return;
  const n = state.curriculum ? dueToday(cards(), Date.now(), newPerDay()).total : 0;
  b.textContent = n ? String(n) : '';
}

function renderSyncPill() {
  const el = document.getElementById('sync');
  const s = state.sync;
  let text;
  let kind = '';
  if (!isGitHub()) {
    text = 'Local only';
    kind = 'muted';
  } else if (s.status === 'syncing') text = 'Syncing…';
  else if (s.status === 'offline') {
    text = s.pending ? `Offline · ${s.pending} waiting` : 'Offline';
    kind = 'warn';
  } else if (s.status === 'error') {
    text = 'Sync error';
    kind = 'bad';
  } else if (s.pending) text = `${s.pending} to save`;
  else text = 'Saved';
  el.className = `sync ${kind}`;
  el.textContent = text;
  el.title = s.message || (s.last ? `Last sync ${new Date(s.last).toLocaleString()}` : '');
}

// ---------------------------------------------------------------- minuteur

const TIMER_KEY = 'cockpit.timer';
const getTimer = () => JSON.parse(localStorage.getItem(TIMER_KEY) || 'null');
let tick = null;

function renderTimer() {
  const el = document.getElementById('timer');
  const t = getTimer();
  clearInterval(tick);
  if (!t) {
    el.innerHTML = `<button class="btn small" data-timer="start" title="Time a work session">▶ Session</button>`;
    return;
  }
  const m = moduleById(t.module);
  const draw = () => {
    el.innerHTML = `<button class="btn small running" data-timer="stop" title="Stop and log this session">■ ${fmtClock(Date.now() - t.start)}<span class="hide-phone"> · ${esc(t.kind)}${m ? ` · M${m.n}` : ''}</span></button>`;
  };
  draw();
  tick = setInterval(draw, 1000);
}

export function startTimer(defaults = {}) {
  if (getTimer()) return toast('A session is already running');
  const cur = defaults.module || (currentModule() || {}).id || '';
  const opts = modules()
    .map((m) => `<option value="${m.id}"${m.id === cur ? ' selected' : ''}>M${m.n} · ${esc(m.title)}</option>`)
    .join('');
  const { el, close } = openModal(`
    <h2>Start a session</h2>
    <label>Module<select name="module"><option value="">—</option>${opts}</select></label>
    <fieldset class="seg"><legend>Kind</legend>
      ${['theory', 'code', 'reading', 'other']
        .map((k, i) => `<label><input type="radio" name="kind" value="${k}"${(defaults.kind || 'theory') === k || (!defaults.kind && i === 0) ? ' checked' : ''}> ${k}</label>`)
        .join('')}
    </fieldset>
    <p class="muted">The timer keeps running if you close the app. Stop it from the header.</p>
    <div class="row end"><button class="btn" data-close>Cancel</button><button class="btn primary" data-go>Start</button></div>`);
  el.querySelector('[data-go]').addEventListener('click', () => {
    const module = el.querySelector('[name=module]').value;
    const kind = el.querySelector('[name=kind]:checked').value;
    localStorage.setItem(TIMER_KEY, JSON.stringify({ start: Date.now(), module, kind }));
    close();
    renderTimer();
  });
}

function stopTimer() {
  const t = getTimer();
  if (!t) return;
  const minutes = (Date.now() - t.start) / 60000;
  const { el, close } = openModal(`
    <h2>Stop session</h2>
    <p>${fmtMinutes(minutes)} of ${esc(t.kind)}.</p>
    <label>Minutes to log<input type="number" name="min" min="0" value="${Math.round(minutes)}"></label>
    <div class="row end"><button class="btn" data-close>Keep running</button><button class="btn danger" data-discard>Discard</button><button class="btn primary" data-log>Log it</button></div>`);
  const finish = (log) => {
    if (log) {
      const min = Number(el.querySelector('[name=min]').value) || 0;
      logSession({ module: t.module, kind: t.kind, start: t.start, minutes: min });
      toast(min >= 1 ? `Logged ${fmtMinutes(min)}` : 'Less than a minute: not logged');
    }
    localStorage.removeItem(TIMER_KEY);
    close();
    renderTimer();
    if (parseHash().name === 'progress' || parseHash().name === 'today') route({ keepScroll: true });
  };
  el.querySelector('[data-log]').addEventListener('click', () => finish(true));
  el.querySelector('[data-discard]').addEventListener('click', () => finish(false));
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-timer]');
  if (!b) return;
  if (b.dataset.timer === 'start') startTimer();
  else stopTimer();
});

// ---------------------------------------------------------------- démarrage

onChange((kind, source) => {
  if (kind === 'sync' || kind === 'settings') {
    renderSyncPill();
    return;
  }
  renderNavBadges();
  if (source !== 'remote') return;
  if (editing()) pendingRerender = true;
  else route({ keepScroll: true });
});

view.addEventListener('focusout', () => {
  setTimeout(() => {
    if (pendingRerender && !editing()) route({ keepScroll: true });
  }, 50);
});

window.addEventListener('hashchange', () => route());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushSoon();
  else if (isGitHub()) sync();
});
window.addEventListener('online', () => sync());

async function boot() {
  renderShell();
  await init();
  route();
  if (isGitHub()) sync();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('service worker', e));
  }
}

boot();
