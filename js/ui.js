// Composants d'interface partagés : notifications, fenêtres modales, barres de progression.

import { esc } from './util.js';

export function toast(message, ms = 2600) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = message;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, ms);
}

/** Ouvre une fenêtre modale. Renvoie { el, close }. `onClose` est appelé à la fermeture. */
export function openModal(html, { wide = false, onClose = null, dismissable = true, solid = false } = {}) {
  const overlay = document.createElement('div');
  overlay.className = solid ? 'overlay solid' : 'overlay'; // solid : cache la page (contrôle à livre fermé)
  overlay.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(overlay);
  document.body.classList.add('modal-open');
  const el = overlay.firstElementChild;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    if (!document.querySelector('.overlay')) document.body.classList.remove('modal-open');
    if (onClose) onClose();
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && dismissable) close();
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay && dismissable) close();
  });
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
  });
  const first = el.querySelector('textarea, input, select, button:not([data-close])');
  if (first) setTimeout(() => first.focus(), 30);
  return { el, close };
}

export function bar(pct, label = '') {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  return `<div class="bar" role="progressbar" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100"${label ? ` aria-label="${esc(label)}"` : ''}><span style="width:${p}%"></span></div>`;
}

export function pill(text, kind = '') {
  return `<span class="pill ${kind}">${esc(text)}</span>`;
}

export const ICON = {
  done: '✓',
  warn: '!',
  photo: '📷',
  mic: '🎙',
  link: '↗',
  copy: '⧉',
};

export function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(() => toast('Copied'), () => toast('Copy failed'));
  } else {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast('Copied');
  }
}
