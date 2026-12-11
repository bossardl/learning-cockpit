// Tests unitaires exécutés dans le navigateur : ouvrir tests/index.html via dev/serve.py.

import { schedule, newCard, buildQueue, previewLabel, dueToday } from '../js/srs.js';
import { mergeDocs } from '../js/store.js';
import { md, mdInline } from '../js/md.js';
import { utf8ToB64, b64ToUtf8 } from '../js/backend.js';
import { DAY, MIN, startOfDay } from '../js/util.js';

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push([name, true, '']);
  } catch (e) {
    results.push([name, false, e.message]);
  }
}
function eq(a, b, msg = '') {
  const A = JSON.stringify(a);
  const B = JSON.stringify(b);
  if (A !== B) throw new Error(`${msg} expected ${B}, got ${A}`);
}
function ok(v, msg = 'expected truthy') {
  if (!v) throw new Error(msg);
}

const NOW = new Date('2027-03-10T09:00:00').getTime();

// ---------------------------------------------------------------- SRS
test('new card: Again → due in 1 min, learning', () => {
  const c = schedule(newCard({}, NOW), 1, NOW);
  eq(c.state, 'learning');
  eq(c.due, NOW + MIN);
});
test('new card: Good → review, due tomorrow 00:00', () => {
  const c = schedule(newCard({}, NOW), 3, NOW);
  eq([c.state, c.ivl, c.due], ['review', 1, startOfDay(NOW) + DAY]);
});
test('new card: Easy → 4 days, ease up', () => {
  const c = schedule(newCard({}, NOW), 4, NOW);
  eq([c.ivl, c.ease], [4, 2.65]);
});
test('review Good multiplies by ease', () => {
  const c = schedule({ state: 'review', ivl: 10, ease: 2.5, reps: 3 }, 3, NOW);
  eq([c.ivl, c.ease], [25, 2.5]);
});
test('review Hard: ×1.2 at least +1, ease −0.15', () => {
  const c = schedule({ state: 'review', ivl: 2, ease: 2.5, reps: 3 }, 2, NOW);
  eq([c.ivl, c.ease], [3, 2.35]);
});
test('review Again: lapse, relearn in 10 min, ease floor 1.3', () => {
  const c = schedule({ state: 'review', ivl: 30, ease: 1.4, reps: 9, lapses: 0 }, 1, NOW);
  eq([c.state, c.lapses, c.ease, c.due], ['learning', 1, 1.3, NOW + 10 * MIN]);
});
test('interval is capped at 10 years', () => {
  const c = schedule({ state: 'review', ivl: 3000, ease: 3, reps: 30 }, 4, NOW);
  eq(c.ivl, 3650);
});
test('preview labels', () => {
  const card = newCard({}, NOW);
  eq([1, 2, 3, 4].map((g) => previewLabel(card, g, NOW)), ['1m', '6m', '1d', '4d']);
});
test('queue: learning first, then reviews, then new within the daily limit', () => {
  const cards = [
    { id: 'n1', state: 'new', created: 1 },
    { id: 'n2', state: 'new', created: 2 },
    { id: 'r1', state: 'review', due: NOW - DAY },
    { id: 'l1', state: 'learning', due: NOW - MIN },
    { id: 'f1', state: 'review', due: NOW + 3 * DAY },
    { id: 'seen', state: 'review', due: NOW + DAY, first: NOW - 1000 },
  ];
  eq(buildQueue(cards, NOW, 2).map((c) => c.id), ['l1', 'r1', 'n1']);
  eq(dueToday(cards, NOW, 2), { due: 2, fresh: 1, total: 3 });
});
test('queue ignores deleted cards and filters by module', () => {
  const cards = [
    { id: 'a', state: 'review', due: 0, module: 'm01' },
    { id: 'b', state: 'review', due: 0, module: 'm02' },
    { id: 'c', state: 'review', due: 0, module: 'm01', deleted: true },
  ];
  eq(buildQueue(cards, NOW, 10, 'm01').map((c) => c.id), ['a']);
});

// ---------------------------------------------------------------- fusion
test('merge keeps the newest version of each key and the union of keys', () => {
  const a = { items: { x: { v: 1, t: 10 }, y: { v: 'a', t: 5 } } };
  const b = { items: { x: { v: 2, t: 9 }, y: { v: 'b', t: 6 }, z: { v: 3, t: 1 } } };
  eq(mergeDocs(a, b).items, { x: { v: 1, t: 10 }, y: { v: 'b', t: 6 }, z: { v: 3, t: 1 } });
});
test('merge is commutative for distinct timestamps', () => {
  const a = { items: { x: { v: 1, t: 10 }, y: { v: 'a', t: 5 } } };
  const b = { items: { x: { v: 2, t: 9 }, y: { v: 'b', t: 6 } } };
  eq(mergeDocs(a, b), mergeDocs(b, a));
});
test('deletions travel as tombstones', () => {
  const a = { items: { c: { front: 'q', t: 1 } } };
  const b = { items: { c: { front: 'q', deleted: true, t: 2 } } };
  ok(mergeDocs(a, b).items.c.deleted);
});

// ---------------------------------------------------------------- markdown
test('underscores inside math are not italics', () => {
  const h = md('$a_i b_j$ and _real italics_');
  ok(!h.includes('<em>i b</em>'), 'math was mangled');
  ok(h.includes('<em>real italics</em>'), 'italics missing');
});
test('dollar amounts are not math', () => {
  const h = md('costs $5 and $6 today');
  ok(!h.includes('katex') && !h.includes('class="tex"'), h);
});
test('HTML is escaped', () => {
  const h = md('<script>alert(1)</script> <img src=x onerror=y>');
  ok(!h.includes('<script>') && !h.includes('<img src=x'), h);
});
test('javascript: links are dropped', () => {
  const h = md('[x](javascript:alert(1))');
  ok(!h.includes('href="javascript'), h);
});
test('dollar signs inside code stay code', () => {
  const h = md('`echo $HOME $PATH`');
  ok(h.includes('<code>echo $HOME $PATH</code>'), h);
});
test('display math and lists', () => {
  const h = md('# Title\n\n- one $x$\n- two\n\n$$\\sum_i x_i$$');
  ok(h.includes('<h1>Title</h1>') && h.includes('<ul><li>') && (h.includes('katex-display') || h.includes('$$')), h);
});
test('fenced code block is not a paragraph', () => {
  const h = md('```\nW = U @ S\n```');
  ok(h.startsWith('<pre><code>') && !h.includes('<p><pre>'), h);
});
test('tables', () => {
  const h = md('| a | b |\n|---|---|\n| 1 | 2 |');
  ok(h.includes('<table>') && h.includes('<td>2</td>'), h);
});
test('photo images are deferred to the store', () => {
  const h = md('![d1](photos/m01/d1-1.jpg)');
  ok(h.includes('data-path="photos/m01/d1-1.jpg"') && !h.includes('src='), h);
});
test('inline renderer has no paragraphs', () => {
  ok(!mdInline('**PCA** → fPCA').includes('<p>'));
});

// ---------------------------------------------------------------- base64
test('UTF-8 base64 round trip (accents, math symbols)', () => {
  const s = 'Équation : ∫ φ(t) dt = λ · σ² — ok';
  eq(b64ToUtf8(utf8ToB64(s)), s);
});
test('large text base64 round trip', () => {
  const s = 'x'.repeat(200000) + 'é';
  eq(b64ToUtf8(utf8ToB64(s)), s);
});

// ---------------------------------------------------------------- rapport
const failed = results.filter((r) => !r[1]);
document.getElementById('out').innerHTML =
  `<h1>${failed.length ? `✗ ${failed.length} failed` : '✓ all passed'} (${results.length} tests)</h1>` +
  results.map(([n, p, m]) => `<div class="${p ? 'ok' : 'ko'}">${p ? '✓' : '✗'} ${n}${m ? ` — <code>${m.replace(/</g, '&lt;')}</code>` : ''}</div>`).join('');
window.TEST_RESULTS = { total: results.length, failed: failed.map((r) => `${r[0]}: ${r[2]}`) };
