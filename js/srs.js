// Répétition espacée : variante simple de SM-2 (celle d'Anki), sans tirage aléatoire
// pour rester testable. Note : 1 = Again, 2 = Hard, 3 = Good, 4 = Easy.

import { MIN, DAY, startOfDay } from './util.js';

export const GRADES = [
  { g: 1, label: 'Again', key: '1' },
  { g: 2, label: 'Hard', key: '2' },
  { g: 3, label: 'Good', key: '3' },
  { g: 4, label: 'Easy', key: '4' },
];

const MAX_IVL = 3650;

/** Nouvelle carte : due tout de suite, état « new ». */
export function newCard(fields, now = Date.now()) {
  return { state: 'new', due: now, ivl: 0, ease: 2.5, reps: 0, lapses: 0, created: now, ...fields };
}

/** Renvoie une copie de la carte après la note `grade` donnée à l'instant `now`. */
export function schedule(card, grade, now = Date.now()) {
  const c = { ...card, reps: (card.reps || 0) + 1, last: now };
  if (!c.first) c.first = now;
  let ease = c.ease || 2.5;

  if (c.state === 'new' || c.state === 'learning') {
    if (grade === 1) {
      c.state = 'learning';
      c.due = now + 1 * MIN;
    } else if (grade === 2) {
      c.state = 'learning';
      c.due = now + 6 * MIN;
    } else {
      c.state = 'review';
      c.ivl = grade === 4 ? 4 : 1;
      if (grade === 4) ease += 0.15;
      c.due = startOfDay(now) + c.ivl * DAY;
    }
  } else {
    const ivl = c.ivl || 1;
    if (grade === 1) {
      c.lapses = (c.lapses || 0) + 1;
      ease = Math.max(1.3, ease - 0.2);
      c.state = 'learning';
      c.ivl = 1;
      c.due = now + 10 * MIN;
    } else {
      let next;
      if (grade === 2) {
        next = Math.max(ivl + 1, Math.round(ivl * 1.2));
        ease = Math.max(1.3, ease - 0.15);
      } else if (grade === 3) {
        next = Math.max(ivl + 1, Math.round(ivl * ease));
      } else {
        next = Math.max(ivl + 1, Math.round(ivl * ease * 1.3));
        ease += 0.15;
      }
      c.ivl = Math.min(next, MAX_IVL);
      c.due = startOfDay(now) + c.ivl * DAY;
    }
  }
  c.ease = Math.round(ease * 100) / 100;
  return c;
}

/** Libellé court de l'intervalle obtenu avec cette note (affiché sur les boutons). */
export function previewLabel(card, grade, now = Date.now()) {
  const due = schedule(card, grade, now).due;
  const ms = due - now;
  if (ms < 60 * MIN) return `${Math.max(1, Math.round(ms / MIN))}m`;
  const days = Math.round((due - startOfDay(now)) / DAY);
  if (days < 31) return `${days}d`;
  if (days < 365) return `${(days / 30).toFixed(1)}mo`;
  return `${(days / 365).toFixed(1)}y`;
}

/** Nombre de cartes nouvelles déjà vues aujourd'hui. */
export function newSeenToday(cards, now = Date.now()) {
  const sod = startOfDay(now);
  return cards.filter((c) => !c.deleted && c.first && c.first >= sod).length;
}

/**
 * File de révision : cartes en apprentissage dues, puis cartes en révision dues,
 * puis nouvelles cartes dans la limite quotidienne.
 */
export function buildQueue(cards, now = Date.now(), newLimit = 10, moduleId = null) {
  const live = cards.filter((c) => !c.deleted && (!moduleId || c.module === moduleId));
  const due = live.filter((c) => c.state !== 'new' && c.due <= now).sort((a, b) => a.due - b.due);
  const learning = due.filter((c) => c.state === 'learning');
  const review = due.filter((c) => c.state === 'review');
  const room = Math.max(0, newLimit - newSeenToday(cards, now));
  const fresh = live
    .filter((c) => c.state === 'new')
    .sort((a, b) => (a.created || 0) - (b.created || 0))
    .slice(0, room);
  return [...learning, ...review, ...fresh];
}

/** Cartes à voir aujourd'hui (y compris celles qui tombent plus tard dans la journée). */
export function dueToday(cards, now = Date.now(), newLimit = 10) {
  const eod = startOfDay(now) + DAY - 1;
  const live = cards.filter((c) => !c.deleted);
  const due = live.filter((c) => c.state !== 'new' && c.due <= eod).length;
  const fresh = Math.min(live.filter((c) => c.state === 'new').length, Math.max(0, newLimit - newSeenToday(cards, now)));
  return { due, fresh, total: due + fresh };
}
