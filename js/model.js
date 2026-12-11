// Logique métier dérivée du programme (curriculum.json) et de la progression.
//
// Clés de progress.json :
//   derive:<module>:<id>        { done }
//   code:<module>:<id>          { status: 'todo' | 'clean' | 'hints' }
//   hint:<module>:<id>          { level }          indices ouverts (0 à 3)
//   photo:<module>:<id>:<stamp> { path }
//   check:<module>:<stamp>      { result: 'pass' | 'fail', minutes, note, passed: [ids] }
//   module:<module>             { status: 'deferred' | 'active' }
//   session:<id>                { module, kind, start, minutes, device }
//   explain:<module>:<stamp>    { text, seconds }
//   rlog:<date>:<device>        { n, sec }         révisions de cartes du jour

import { state, entries, getItem, setItem } from './store.js';
import { DAY, startOfWeek, monthKey, uid, deviceId, isoDate, isPhone } from './util.js';
import { newCard, schedule } from './srs.js';

const P = 'progress.json';
const C = 'cards.json';

export const modules = () => (state.curriculum && state.curriculum.modules) || [];
export const moduleById = (id) => modules().find((m) => m.id === id);
export const newPerDay = () => state.settings.newPerDay || (state.curriculum && state.curriculum.newCardsPerDay) || 10;
export const weeklyHours = () => state.settings.weeklyHours || (state.curriculum && state.curriculum.weeklyHours) || 4;

// ---------------------------------------------------------------- éléments du module

export const isDerived = (m, d) => !!(getItem(P, `derive:${m.id}:${d.id}`) || {}).done;
export const setDerived = (m, d, done) => setItem(P, `derive:${m.id}:${d.id}`, { done });

export const kataStatus = (m, k) => (getItem(P, `code:${m.id}:${k.id}`) || {}).status || 'todo';
export function setKata(m, k, passed) {
  const status = passed ? (hintLevel(m, k.id) > 0 ? 'hints' : 'clean') : 'todo';
  setItem(P, `code:${m.id}:${k.id}`, { status });
}

export const hintLevel = (m, itemId) => (getItem(P, `hint:${m.id}:${itemId}`) || {}).level || 0;
export function openHint(m, itemId, level) {
  if (level > hintLevel(m, itemId)) setItem(P, `hint:${m.id}:${itemId}`, { level });
}

export const photos = (m, itemId) =>
  entries(P, `photo:${m.id}:${itemId}:`)
    .map(([key, v]) => ({ key, path: v.path }))
    .sort((a, b) => a.key.localeCompare(b.key));
export const removePhoto = (key) => setItem(P, key, { ...getItem(P, key), deleted: true });

export const checks = (m) =>
  entries(P, `check:${m.id}:`)
    .map(([key, v]) => ({ key, ...v }))
    .sort((a, b) => a.at - b.at);
export function addCheck(m, result) {
  setItem(P, `check:${m.id}:${Date.now()}`, { at: Date.now(), ...result });
}
export const lastPass = (m) => checks(m).filter((c) => c.result === 'pass').pop();

export const isDeferred = (m) => (getItem(P, `module:${m.id}`) || {}).status === 'deferred';
export const setDeferred = (m, deferred) => setItem(P, `module:${m.id}`, { status: deferred ? 'deferred' : 'active' });

/** 'done' (vérification réussie), 'deferred', 'active' (en cours) ou 'todo'. */
export function moduleStatus(m) {
  if (lastPass(m)) return 'done';
  if (isDeferred(m)) return 'deferred';
  const cur = currentModule();
  return cur && cur.id === m.id ? 'active' : 'todo';
}

export function moduleProgress(m) {
  const derived = m.derive.filter((d) => isDerived(m, d)).length;
  const testable = m.code;
  const passed = testable.filter((k) => kataStatus(m, k) !== 'todo').length;
  const clean = testable.filter((k) => kataStatus(m, k) === 'clean').length;
  const nCards = cards().filter((c) => c.module === m.id).length;
  const pass = !!lastPass(m);
  const total = m.derive.length + testable.length + 1;
  const done = derived + passed + (pass ? 1 : 0);
  return { derived, nDerive: m.derive.length, passed, clean, nCode: testable.length, nCards, pass, pct: Math.round((100 * done) / total) };
}

// ---------------------------------------------------------------- calendrier

/** Premier module (dans l'ordre) qui n'est ni réussi ni reporté. */
export function currentModule() {
  return modules().find((m) => !lastPass(m) && !isDeferred(m)) || null;
}

/** Module prévu pour le mois de `now`. */
export function plannedModule(now = Date.now()) {
  const key = monthKey(now);
  return modules().find((m) => m.month === key) || null;
}

/** Semaine (1 à 4) du module : selon le jour du mois, 4 si le mois est passé, 1 s'il n'a pas commencé. */
export function weekOf(m, now = Date.now()) {
  const key = monthKey(now);
  if (key > m.month) return 4;
  if (key < m.month) return 1;
  return Math.min(4, Math.floor((new Date(now).getDate() - 1) / 7) + 1);
}

/** Modules réussis dont la dernière réussite date de plus de 8 semaines : à revérifier. */
export function rechecksDue(now = Date.now()) {
  return modules().filter((m) => {
    const p = lastPass(m);
    return p && now - p.at >= 56 * DAY;
  });
}

/** Dernier échec non suivi d'une réussite : date limite = échec + 7 jours. */
export function failedCheck(m) {
  const all = checks(m);
  const last = all[all.length - 1];
  return last && last.result === 'fail' ? last : null;
}

// ---------------------------------------------------------------- temps

export const sessions = () =>
  entries(P, 'session:')
    .map(([key, v]) => ({ key, ...v }))
    .sort((a, b) => b.start - a.start);

export function logSession({ module, kind, start, minutes }) {
  if (minutes < 1) return;
  setItem(P, `session:${uid()}`, { module, kind, start, minutes: Math.round(minutes), device: isPhone() ? 'phone' : 'computer' });
}
export const removeSession = (key) => setItem(P, key, { ...getItem(P, key), deleted: true });

export function logReview(n, sec) {
  const key = `rlog:${isoDate()}:${deviceId()}`;
  const prev = getItem(P, key) || { n: 0, sec: 0 };
  setItem(P, key, { n: prev.n + n, sec: prev.sec + Math.round(sec) });
}

/** Minutes par semaine (sessions + révisions de cartes) pour les `count` dernières semaines. */
export function weeklyMinutes(count = 12, now = Date.now()) {
  const start0 = startOfWeek(now) - (count - 1) * 7 * DAY;
  const weeks = Array.from({ length: count }, (_, i) => ({ start: start0 + i * 7 * DAY, work: 0, cards: 0 }));
  const idx = (ts) => Math.floor((startOfWeek(ts) - start0) / (7 * DAY));
  for (const s of sessions()) {
    const i = idx(s.start);
    if (i >= 0 && i < count) weeks[i].work += s.minutes;
  }
  for (const [key, v] of entries(P, 'rlog:')) {
    const ts = new Date(`${key.split(':')[1]}T12:00:00`).getTime();
    const i = idx(ts);
    if (i >= 0 && i < count) weeks[i].cards += v.sec / 60;
  }
  return weeks;
}

export function minutesThisWeek(now = Date.now()) {
  const w = weeklyMinutes(1, now)[0];
  return w.work + w.cards;
}

// ---------------------------------------------------------------- cartes

export const cards = () =>
  Object.entries(state.docs[C].items)
    .filter(([, v]) => !v.deleted)
    .map(([id, v]) => ({ id, ...v }));

export function addCard(moduleId, front, back) {
  const id = uid();
  const { id: _ignored, ...fields } = newCard({ module: moduleId, front, back });
  setItem(C, id, fields);
  return id;
}

export function updateCard(id, patch) {
  const { id: _ignored, ...prev } = state.docs[C].items[id] || {};
  setItem(C, id, { ...prev, ...patch });
}

export const deleteCard = (id) => updateCard(id, { deleted: true });

export function gradeCard(card, grade) {
  const { id, ...rest } = schedule(card, grade);
  setItem(C, id, rest);
  return { id, ...rest };
}

export const explanations = (m) =>
  entries(P, `explain:${m.id}:`)
    .map(([key, v]) => ({ key, ...v }))
    .sort((a, b) => b.key.localeCompare(a.key));
export const addExplanation = (m, text, seconds) => setItem(P, `explain:${m.id}:${Date.now()}`, { text, seconds });

export const notePath = (m) => `notes/${m.id}.md`;
