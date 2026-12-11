// Stockage : cache local (IndexedDB) + client minimal de l'API « contents » de GitHub.
// Les données vivent dans un dépôt privé sous forme de fichiers lisibles
// (JSON, Markdown, JPEG) : l'application n'est qu'une façon pratique de les éditer.

let dbPromise;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('learning-cockpit', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction('kv', mode);
    const req = fn(t.objectStore('kv'));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const idb = {
  get: (k) => tx('readonly', (s) => s.get(k)),
  set: (k, v) => tx('readwrite', (s) => s.put(v, k)),
  del: (k) => tx('readwrite', (s) => s.delete(k)),
  keys: () => tx('readonly', (s) => s.getAllKeys()),
  clear: () => tx('readwrite', (s) => s.clear()),
};

// ---------------------------------------------------------------- base64

export function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export function utf8ToB64(str) {
  return bytesToB64(new TextEncoder().encode(str));
}

export function b64ToUtf8(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export async function blobToB64(blob) {
  return bytesToB64(new Uint8Array(await blob.arrayBuffer()));
}

export function b64ToBlob(b64, type = 'image/jpeg') {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

// ---------------------------------------------------------------- GitHub

export class ConflictError extends Error {}
export class AuthError extends Error {}
export class OfflineError extends Error {}

async function httpError(r) {
  let detail = '';
  try {
    detail = (await r.json()).message || '';
  } catch (e) {
    /* corps non JSON */
  }
  return new Error(`GitHub ${r.status}${detail ? `: ${detail}` : ''}`);
}

export class GitHub {
  /** cfg = { owner, repo, branch, token, api } */
  constructor(cfg) {
    this.cfg = cfg;
    this.api = (cfg.api || 'https://api.github.com').replace(/\/+$/, '');
  }

  headers(extra = {}) {
    return {
      Authorization: `Bearer ${this.cfg.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...extra,
    };
  }

  repoUrl() {
    return `${this.api}/repos/${encodeURIComponent(this.cfg.owner)}/${encodeURIComponent(this.cfg.repo)}`;
  }

  fileUrl(path, withRef = true) {
    const p = path.split('/').map(encodeURIComponent).join('/');
    const ref = withRef && this.cfg.branch ? `?ref=${encodeURIComponent(this.cfg.branch)}` : '';
    return `${this.repoUrl()}/contents/${p}${ref}`;
  }

  async req(url, opts = {}) {
    let r;
    try {
      r = await fetch(url, { cache: 'no-store', ...opts });
    } catch (e) {
      throw new OfflineError('No connection to GitHub');
    }
    if (r.status === 401) throw new AuthError('GitHub refused the token (401). Check it in Settings.');
    return r;
  }

  /** Vérifie que le dépôt est joignable avec ce jeton. */
  async check() {
    const r = await this.req(this.repoUrl(), { headers: this.headers() });
    if (r.status === 404) throw new Error('Repository not found, or the token has no access to it (404).');
    if (!r.ok) throw await httpError(r);
    const j = await r.json();
    return { private: !!j.private, push: j.permissions ? !!j.permissions.push : true, defaultBranch: j.default_branch };
  }

  /** Lit un fichier texte. Renvoie null s'il n'existe pas. */
  async getText(path) {
    const r = await this.req(this.fileUrl(path), { headers: this.headers() });
    if (r.status === 404) return null;
    if (!r.ok) throw await httpError(r);
    const j = await r.json();
    let text;
    if (j.encoding === 'base64' && j.content) text = b64ToUtf8(j.content);
    else if (!j.size) text = '';
    else {
      // fichier > 1 Mo : l'API ne renvoie pas le contenu, on le relit en brut
      const raw = await this.req(this.fileUrl(path), { headers: this.headers({ Accept: 'application/vnd.github.raw' }) });
      if (!raw.ok) throw await httpError(raw);
      text = await raw.text();
    }
    return { text, sha: j.sha };
  }

  async getBlob(path) {
    const r = await this.req(this.fileUrl(path), { headers: this.headers({ Accept: 'application/vnd.github.raw' }) });
    if (r.status === 404) return null;
    if (!r.ok) throw await httpError(r);
    return r.blob();
  }

  /** Crée ou remplace un fichier ; `sha` = version lue (obligatoire si le fichier existe). */
  async put(path, b64, sha, message) {
    const body = { message: message || `cockpit: update ${path}`, content: b64 };
    if (sha) body.sha = sha;
    if (this.cfg.branch) body.branch = this.cfg.branch;
    const r = await this.req(this.fileUrl(path, false), {
      method: 'PUT',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
    if (r.status === 409 || r.status === 422) throw new ConflictError(`Conflict on ${path}`);
    if (!r.ok) throw await httpError(r);
    const j = await r.json();
    return j.content.sha;
  }
}
