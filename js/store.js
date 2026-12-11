// État de l'application et synchronisation.
//
// Documents fusionnables : progress.json et cards.json ont la forme
// { version: 1, items: { clé: { ..., t: horodatage } } }. Deux appareils qui
// modifient des clés différentes ne se gênent jamais ; sur une même clé, la
// modification la plus récente gagne. Les notes (Markdown) et les photos sont
// des fichiers à part.

import { idb, GitHub, ConflictError, OfflineError, utf8ToB64, blobToB64, b64ToBlob } from './backend.js';
import { debounce } from './util.js';

export const DOCS = ['progress.json', 'cards.json'];
const SETTINGS_KEY = 'cockpit.settings';

const emptyDoc = () => ({ version: 1, items: {} });

export const state = {
  curriculum: null,
  docs: { 'progress.json': emptyDoc(), 'cards.json': emptyDoc() },
  settings: loadSettings(),
  sync: { status: 'idle', message: '', last: Number(localStorage.getItem('cockpit.lastSync')) || null, pending: 0 },
};

const meta = {
  'progress.json': { sha: null, dirty: false, rev: 0 },
  'cards.json': { sha: null, dirty: false, rev: 0 },
  'curriculum.json': { sha: null },
};

// ---------------------------------------------------------------- évènements

const listeners = new Set();
export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit(kind, source = 'local') {
  for (const fn of listeners) fn(kind, source);
}

// ---------------------------------------------------------------- réglages

export function loadSettings() {
  const defaults = { mode: 'local', owner: '', repo: 'learning-data', branch: '', token: '', api: '', newPerDay: null, weeklyHours: null, speechLang: 'en-US' };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch (e) {
    return defaults;
  }
}

export function saveSettings(patch) {
  Object.assign(state.settings, patch);
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  emit('settings');
}

export function isGitHub() {
  const s = state.settings;
  return s.mode === 'github' && s.owner && s.repo && s.token;
}

function github() {
  const s = state.settings;
  return new GitHub({ owner: s.owner.trim(), repo: s.repo.trim(), branch: s.branch.trim(), token: s.token.trim(), api: s.api.trim() });
}

export async function testConnection(cfg) {
  return new GitHub(cfg).check();
}

// ---------------------------------------------------------------- documents

export function mergeDocs(a, b) {
  const items = { ...((a && a.items) || {}) };
  for (const [k, v] of Object.entries((b && b.items) || {})) {
    const cur = items[k];
    if (!cur || (v.t || 0) > (cur.t || 0)) items[k] = v;
  }
  return { version: 1, items };
}

function parseDoc(text) {
  try {
    const d = JSON.parse(text);
    return d && typeof d.items === 'object' ? d : emptyDoc();
  } catch (e) {
    return emptyDoc();
  }
}

async function persist(name) {
  await idb.set(`doc:${name}`, { data: state.docs[name], sha: meta[name].sha, dirty: meta[name].dirty });
}

export async function init() {
  for (const name of DOCS) {
    const rec = await idb.get(`doc:${name}`);
    if (rec) {
      state.docs[name] = rec.data;
      meta[name].sha = rec.sha;
      meta[name].dirty = rec.dirty;
    }
  }
  const cur = await idb.get('doc:curriculum.json');
  if (cur) {
    state.curriculum = cur.data;
    meta['curriculum.json'].sha = cur.sha;
  }
  await updatePending();
}

export function getItem(doc, key) {
  return state.docs[doc].items[key];
}

/** Toutes les entrées dont la clé commence par `prefix` (sans les supprimées). */
export function entries(doc, prefix = '') {
  return Object.entries(state.docs[doc].items).filter(([k, v]) => k.startsWith(prefix) && !v.deleted);
}

export function setItem(doc, key, value) {
  const prev = state.docs[doc].items[key];
  const t = Math.max(Date.now(), prev ? (prev.t || 0) + 1 : 0);
  state.docs[doc].items[key] = { ...value, t };
  meta[doc].dirty = true;
  meta[doc].rev++;
  persist(doc).then(updatePending);
  emit(doc);
  scheduleSync();
}

export async function setCurriculum(data) {
  state.curriculum = data;
  await idb.set('doc:curriculum.json', { data, sha: meta['curriculum.json'].sha });
  emit('curriculum');
}

// ---------------------------------------------------------------- notes

const noteKey = (path) => `note:${path}`;

/** Lecture immédiate depuis le cache local. */
export async function readNote(path) {
  const rec = await idb.get(noteKey(path));
  return rec ? rec.text : '';
}

/** Va chercher la dernière version sur GitHub si la note locale n'a pas de modification en attente. */
export async function refreshNote(path) {
  if (!isGitHub()) return null;
  const rec = (await idb.get(noteKey(path))) || { text: '', sha: null, dirty: false, rev: 0 };
  if (rec.dirty) return null;
  const remote = await github().getText(path);
  if (remote && remote.sha !== rec.sha) {
    await idb.set(noteKey(path), { text: remote.text, sha: remote.sha, dirty: false, rev: rec.rev || 0 });
    return remote.text;
  }
  return null;
}

export async function writeNote(path, text) {
  const rec = (await idb.get(noteKey(path))) || { text: '', sha: null, dirty: false, rev: 0 };
  await idb.set(noteKey(path), { ...rec, text, dirty: true, rev: (rec.rev || 0) + 1 });
  await updatePending();
  scheduleSync(8000);
}

async function syncNote(gh, path) {
  const rec = await idb.get(noteKey(path));
  if (!rec || !rec.dirty) return;
  const remote = await gh.getText(path);
  let text = rec.text;
  let conflicted = false;
  if (remote && remote.sha !== rec.sha && remote.text !== rec.text) {
    conflicted = true;
    const stamp = new Date().toLocaleString('sv-SE').slice(0, 16); // heure locale, format AAAA-MM-JJ HH:MM
    text = `${rec.text}\n\n---\n> Conflict (${stamp}): the text below was saved from another device. Merge it by hand, then delete this block.\n\n${remote.text}`;
    await idb.set(noteKey(path), { ...rec, text });
  }
  const sha = await gh.put(path, utf8ToB64(text), remote ? remote.sha : undefined, `cockpit: ${path}`);
  const cur = await idb.get(noteKey(path));
  const unchanged = cur.rev === rec.rev;
  await idb.set(noteKey(path), { text: cur.text, sha, dirty: !unchanged, rev: cur.rev });
  if (conflicted) emit(`note:${path}`, 'remote');
}

// ---------------------------------------------------------------- photos

async function compressImage(file, maxSide = 1600, quality = 0.8) {
  let src;
  try {
    src = await createImageBitmap(file);
  } catch (e) {
    src = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }
  const w = src.width;
  const h = src.height;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

export async function addPhoto(moduleId, itemId, file) {
  const blob = await compressImage(file);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const path = `photos/${moduleId}/${itemId}-${stamp}.jpg`;
  await idb.set(`blob:${path}`, { blob, dirty: true });
  setItem('progress.json', `photo:${moduleId}:${itemId}:${stamp}`, { path });
  scheduleSync(1500);
  return path;
}

const urlCache = new Map();
export async function photoUrl(path) {
  if (urlCache.has(path)) return urlCache.get(path);
  let rec = await idb.get(`blob:${path}`);
  if (!rec && isGitHub()) {
    const blob = await github().getBlob(path);
    if (blob) {
      rec = { blob, dirty: false };
      await idb.set(`blob:${path}`, rec);
    }
  }
  if (!rec) return null;
  const url = URL.createObjectURL(rec.blob);
  urlCache.set(path, url);
  return url;
}

async function syncBlob(gh, path) {
  const rec = await idb.get(`blob:${path}`);
  if (!rec || !rec.dirty) return;
  try {
    await gh.put(path, await blobToB64(rec.blob), undefined, `cockpit: ${path}`);
  } catch (e) {
    if (!(e instanceof ConflictError)) throw e; // déjà présent : rien à faire
  }
  await idb.set(`blob:${path}`, { ...rec, dirty: false });
}

// ---------------------------------------------------------------- synchronisation

function setSync(status, message = '') {
  state.sync.status = status;
  state.sync.message = message;
  emit('sync');
}

export async function updatePending() {
  let n = DOCS.filter((d) => meta[d].dirty).length;
  for (const k of await idb.keys()) {
    if (typeof k !== 'string' || !(k.startsWith('note:') || k.startsWith('blob:'))) continue;
    const rec = await idb.get(k);
    if (rec && rec.dirty) n++;
  }
  if (n !== state.sync.pending) {
    state.sync.pending = n;
    emit('sync');
  }
  return n;
}

async function pullCurriculum(gh) {
  const r = await gh.getText('curriculum.json');
  if (!r) throw new Error('curriculum.json is missing from the repository.');
  if (r.sha === meta['curriculum.json'].sha && state.curriculum) return;
  let data;
  try {
    data = JSON.parse(r.text);
  } catch (e) {
    throw new Error(`curriculum.json is not valid JSON: ${e.message}`);
  }
  meta['curriculum.json'].sha = r.sha;
  state.curriculum = data;
  await idb.set('doc:curriculum.json', { data, sha: r.sha });
  emit('curriculum', 'remote');
}

async function syncDoc(gh, name) {
  const m = meta[name];
  for (let attempt = 0; attempt < 4; attempt++) {
    const remote = await gh.getText(name);
    if (!m.dirty) {
      if (remote && remote.sha !== m.sha) {
        state.docs[name] = parseDoc(remote.text);
        m.sha = remote.sha;
        await persist(name);
        emit(name, 'remote');
      } else if (!remote && Object.keys(state.docs[name].items).length) {
        m.dirty = true; // le dépôt n'a pas encore ce fichier : on l'envoie
        continue;
      }
      return;
    }
    const rev = m.rev;
    const merged = mergeDocs(remote ? parseDoc(remote.text) : emptyDoc(), state.docs[name]);
    try {
      m.sha = await gh.put(name, utf8ToB64(`${JSON.stringify(merged, null, 1)}\n`), remote ? remote.sha : undefined, `cockpit: ${name}`);
    } catch (e) {
      if (e instanceof ConflictError) continue;
      throw e;
    }
    const before = JSON.stringify(state.docs[name].items);
    state.docs[name] = mergeDocs(merged, state.docs[name]);
    if (m.rev === rev) m.dirty = false;
    await persist(name);
    if (JSON.stringify(state.docs[name].items) !== before) emit(name, 'remote');
    return;
  }
  throw new Error(`Could not save ${name}: too many conflicts.`);
}

let running = null;
let again = false;

export async function sync() {
  if (!isGitHub()) return;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    setSync('syncing');
    try {
      const gh = github();
      await pullCurriculum(gh);
      for (const name of DOCS) await syncDoc(gh, name);
      for (const k of await idb.keys()) {
        if (typeof k !== 'string') continue;
        if (k.startsWith('note:')) await syncNote(gh, k.slice(5));
        else if (k.startsWith('blob:')) await syncBlob(gh, k.slice(5));
      }
      state.sync.last = Date.now();
      localStorage.setItem('cockpit.lastSync', String(state.sync.last));
      await updatePending();
      setSync('ok');
    } catch (e) {
      await updatePending();
      setSync(e instanceof OfflineError ? 'offline' : 'error', e.message);
    } finally {
      running = null;
    }
    if (again) {
      again = false;
      sync();
    }
  })();
  return running;
}

let syncTimer = null;
export function scheduleSync(ms = 15000) {
  if (!isGitHub()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, ms);
}

/** Envoie tout de suite ce qui est en attente (appelé quand l'onglet passe en arrière-plan). */
export const flushSoon = debounce(() => {
  if (state.sync.pending) sync();
}, 300);

// ---------------------------------------------------------------- export / import

export async function exportAll() {
  const notes = {};
  const photos = {};
  for (const k of await idb.keys()) {
    if (typeof k !== 'string') continue;
    if (k.startsWith('note:')) notes[k.slice(5)] = (await idb.get(k)).text;
    if (k.startsWith('blob:')) photos[k.slice(5)] = await blobToB64((await idb.get(k)).blob);
  }
  return {
    exportedAt: new Date().toISOString(),
    app: 'learning-cockpit',
    curriculum: state.curriculum,
    progress: state.docs['progress.json'],
    cards: state.docs['cards.json'],
    notes,
    photos,
  };
}

export async function importAll(data) {
  if (data.curriculum) await setCurriculum(data.curriculum);
  for (const [name, key] of [['progress.json', 'progress'], ['cards.json', 'cards']]) {
    if (!data[key]) continue;
    state.docs[name] = mergeDocs(state.docs[name], data[key]);
    meta[name].dirty = true;
    meta[name].rev++;
    await persist(name);
    emit(name, 'remote');
  }
  for (const [path, text] of Object.entries(data.notes || {})) await writeNote(path, text);
  for (const [path, b64] of Object.entries(data.photos || {})) await idb.set(`blob:${path}`, { blob: b64ToBlob(b64), dirty: true });
  await updatePending();
  scheduleSync(1000);
}

/** Oublie les données de ce navigateur (le dépôt GitHub n'est pas touché). */
export async function resetLocal() {
  await idb.clear();
  for (const name of DOCS) {
    state.docs[name] = emptyDoc();
    Object.assign(meta[name], { sha: null, dirty: false, rev: 0 });
  }
  meta['curriculum.json'].sha = null;
  state.curriculum = null;
  await updatePending();
  emit('curriculum', 'remote');
}
