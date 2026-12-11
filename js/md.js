// Rendu Markdown minimal + formules LaTeX (KaTeX chargé depuis le CDN).
// Le texte de l'utilisateur est toujours échappé : aucun HTML brut n'est accepté.
//
// Ordre : on met de côté les blocs de code, le code en ligne et les formules
// (remplacés par des marqueurs), on échappe le reste, on analyse les blocs,
// puis on remet les morceaux mis de côté.

import { esc, safeHref } from './util.js';

const PH = '\u0000';

export function renderMath(tex, display) {
  if (window.katex) {
    try {
      return window.katex.renderToString(tex, { displayMode: display, throwOnError: false });
    } catch (e) {
      /* rendu de secours ci-dessous */
    }
  }
  return `<code class="tex">${esc(display ? `$$${tex}$$` : `$${tex}$`)}</code>`;
}

function inlineMath(s, put) {
  let out = '';
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '$') {
      out += '$';
      i += 2;
      continue;
    }
    if (ch === '$' && s[i + 1] && !/\s/.test(s[i + 1])) {
      let j = i + 1;
      while (j < s.length) {
        if (s[j] === '\\') {
          j += 2;
          continue;
        }
        if (s[j] === '\n' && s[j + 1] === '\n') {
          j = s.length;
          break;
        }
        if (s[j] === '$') break;
        j++;
      }
      if (j < s.length && s[j] === '$' && !/\s/.test(s[j - 1]) && !/\d/.test(s[j + 1] || '')) {
        out += put(renderMath(s.slice(i + 1, j), false));
        i = j + 1;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

function protect(src) {
  const store = [];
  const put = (html) => `${PH}${store.push(html) - 1}${PH}`;
  const putBlock = (html) => `\n${PH}B${store.push(html) - 1}${PH}\n`;
  let s = src.replace(/\r\n?/g, '\n');
  s = s.replace(/^```[^\n]*\n([\s\S]*?)\n?```[ \t]*$/gm, (m, code) => putBlock(`<pre><code>${esc(code)}</code></pre>`));
  s = s.replace(/`([^`\n]+)`/g, (m, code) => put(`<code>${esc(code)}</code>`));
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (m, tex) => put(renderMath(tex.trim(), true)));
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (m, tex) => put(renderMath(tex.trim(), true)));
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (m, tex) => put(renderMath(tex.trim(), false)));
  s = inlineMath(s, put);
  return { s, store };
}

function restore(html, store) {
  let out = html;
  // deux passes : un marqueur peut en contenir un autre (code dans un lien, etc.)
  for (let pass = 0; pass < 2 && out.includes(PH); pass++) {
    out = out.replace(/\u0000B?(\d+)\u0000/g, (m, i) => store[Number(i)] ?? '');
  }
  return out;
}

function link(text, href) {
  const h = safeHref(href.replace(/&amp;/g, '&'));
  if (!h) return text;
  const ext = /^https?:/i.test(h);
  return `<a href="${esc(h)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${text}</a>`;
}

function image(alt, src) {
  const s = src.replace(/&amp;/g, '&');
  if (/^photos\//.test(s)) return `<img class="photo" data-path="${esc(s)}" alt="${alt}">`;
  if (/^https?:\/\//i.test(s)) return `<img src="${esc(s)}" alt="${alt}" loading="lazy">`;
  return alt;
}

function inl(t) {
  return t
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => image(alt, src))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, txt, href) => link(txt, href))
    .replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:)])/g, (m, pre, url) => pre + link(url, url))
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/\n/g, '<br>');
}

const LIST = /^\s*([-*+]|\d+[.)])\s+/;

function table(rows) {
  const cells = (r) => r.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());
  const head = cells(rows[0]);
  const body = rows.slice(2).map(cells);
  return (
    `<table><thead><tr>${head.map((c) => `<th>${inl(c)}</th>`).join('')}</tr></thead><tbody>` +
    body.map((r) => `<tr>${r.map((c) => `<td>${inl(c)}</td>`).join('')}</tr>`).join('') +
    `</tbody></table>`
  );
}

function blocks(text) {
  const lines = text.split('\n');
  let html = '';
  const para = [];
  const flush = () => {
    if (!para.length) return;
    const t = para.join('\n').trim();
    para.length = 0;
    if (!t) return;
    html += new RegExp(`^${PH}B\\d+${PH}$`).test(t) ? t : `<p>${inl(t)}</p>`;
  };
  let i = 0;
  while (i < lines.length) {
    const L = lines[i];
    let m;
    if (/^\s*$/.test(L)) {
      flush();
      i++;
    } else if (new RegExp(`^${PH}B\\d+${PH}$`).test(L.trim())) {
      flush();
      html += L.trim();
      i++;
    } else if ((m = L.match(/^(#{1,6})\s+(.*)$/))) {
      flush();
      const n = m[1].length;
      html += `<h${n}>${inl(m[2])}</h${n}>`;
      i++;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(L)) {
      flush();
      html += '<hr>';
      i++;
    } else if (/^&gt;\s?/.test(L)) {
      flush();
      const q = [];
      while (i < lines.length && /^&gt;\s?/.test(lines[i])) q.push(lines[i++].replace(/^&gt;\s?/, ''));
      html += `<blockquote>${blocks(q.join('\n'))}</blockquote>`;
    } else if (LIST.test(L)) {
      flush();
      const ordered = /^\s*\d+[.)]\s+/.test(L);
      const items = [];
      while (i < lines.length && (LIST.test(lines[i]) || (items.length && /^\s{2,}\S/.test(lines[i])))) {
        if (LIST.test(lines[i])) items.push(lines[i].replace(LIST, ''));
        else items[items.length - 1] += `\n${lines[i].trim()}`;
        i++;
      }
      const tag = ordered ? 'ol' : 'ul';
      html += `<${tag}>${items
        .map((t) => `<li>${inl(t.replace(/^\[( |x|X)\]\s/, (mm, x) => (x.trim() ? '☑ ' : '☐ ')))}</li>`)
        .join('')}</${tag}>`;
    } else if (/^\s*\|.*\|\s*$/.test(L) && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      flush();
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      html += table(rows);
    } else {
      para.push(L);
      i++;
    }
  }
  flush();
  return html;
}

/** Markdown complet (titres, listes, citations, tableaux, code, formules). */
export function md(src) {
  const { s, store } = protect(String(src ?? ''));
  return restore(blocks(esc(s)), store);
}

/** Version « en ligne » pour les titres et textes courts : pas de paragraphes. */
export function mdInline(src) {
  const { s, store } = protect(String(src ?? ''));
  return restore(inl(esc(s)), store);
}
