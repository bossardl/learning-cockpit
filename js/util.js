// Petites fonctions utilitaires partagées par toute l'application.

export const MIN = 60e3;
export const DAY = 864e5;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Échappe une chaîne pour l'insérer dans du HTML. */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
}

/** N'autorise que les liens http(s), mailto, ancres et chemins relatifs du dépôt. */
export function safeHref(u) {
  const s = String(u || '').trim();
  return /^(https?:\/\/|mailto:|#|\.\/|photos\/|notes\/)/i.test(s) ? s : '';
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Identifiant stable de l'appareil (sert à séparer les journaux de révision). */
export function deviceId() {
  let id = localStorage.getItem('cockpit.device');
  if (!id) {
    id = Math.random().toString(36).slice(2, 8);
    localStorage.setItem('cockpit.device', id);
  }
  return id;
}

export function isPhone() {
  return window.matchMedia('(max-width: 760px)').matches;
}

export function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Lundi 00:00 de la semaine contenant ts. */
export function startOfWeek(ts) {
  const d = new Date(startOfDay(ts));
  const shift = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - shift);
  return d.getTime();
}

export function isoDate(ts = Date.now()) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function monthKey(ts = Date.now()) {
  return isoDate(ts).slice(0, 7);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function monthLabel(key, long = false) {
  const [y, m] = key.split('-').map(Number);
  const names = long
    ? ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
    : MONTHS;
  return `${names[m - 1]} ${y}`;
}

export function fmtMinutes(min) {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
}

export function fmtClock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h ? `${h}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}` : `${p(Math.floor(s / 60))}:${p(s % 60)}`;
}

export function fmtDate(ts) {
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function download(filename, text, type = 'application/json') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}
