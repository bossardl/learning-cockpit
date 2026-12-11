// Réglages : dépôt GitHub, préférences, export / import.

import { state, saveSettings, testConnection, sync, exportAll, importAll, resetLocal, setCurriculum } from '../store.js';
import { cards, moduleById, newPerDay, weeklyHours } from '../model.js';
import { esc, download, isoDate } from '../util.js';
import { toast } from '../ui.js';

/** Anki : texte séparé par des tabulations, formules au format MathJax \( \) et \[ \]. */
function toAnki() {
  // #html:true : Anki lit les champs comme du HTML, donc « a < b » doit être échappé d'abord.
  const conv = (s) =>
    esc(String(s))
      .replace(/\$\$([\s\S]+?)\$\$/g, (m, t) => `\\[${t}\\]`)
      .replace(/\$([^$\n]+?)\$/g, (m, t) => `\\(${t}\\)`)
      .replace(/\t/g, ' ')
      .replace(/\r?\n/g, '<br>');
  const lines = cards().map((c) => {
    const m = moduleById(c.module);
    return [conv(c.front), conv(c.back), m ? `M${m.n}` : ''].join('\t');
  });
  return `#separator:tab\n#html:true\n#tags column:3\n${lines.join('\n')}\n`;
}

export function renderSettings(el, arg, ctx) {
  const s = state.settings;
  const gh = s.mode === 'github';
  el.innerHTML = `
    <h1>Settings</h1>

    <section class="card">
      <h2>Where your data lives</h2>
      <fieldset class="seg">
        <label><input type="radio" name="mode" value="local"${gh ? '' : ' checked'}> This browser only</label>
        <label><input type="radio" name="mode" value="github"${gh ? ' checked' : ''}> My private GitHub repository</label>
      </fieldset>
      <div data-gh ${gh ? '' : 'hidden'}>
        <div class="two">
          <label>GitHub user<input name="owner" value="${esc(s.owner)}" autocomplete="username" placeholder="your-github-name"></label>
          <label>Repository<input name="repo" value="${esc(s.repo)}" placeholder="learning-data"></label>
        </div>
        <label>Access token<input name="token" type="password" value="${esc(s.token)}" autocomplete="off" placeholder="github_pat_…"></label>
        <details class="small"><summary>How to create the token (2 minutes, once per device or shared)</summary>
          <ol>
            <li>On github.com: your avatar → <b>Settings</b> → <b>Developer settings</b> → <b>Personal access tokens</b> → <b>Fine-grained tokens</b> → <b>Generate new token</b>.</li>
            <li>Repository access: <b>Only select repositories</b> → your data repository only.</li>
            <li>Permissions → Repository permissions → <b>Contents: Read and write</b>. Nothing else.</li>
            <li>Pick an expiry you will remember (for example one year), generate, copy it here.</li>
          </ol>
          <p>The token stays in this browser's storage and is only sent to the GitHub API. It can read and write that one repository, nothing else.</p>
        </details>
        <details class="small"><summary>Advanced</summary>
          <label>Branch (empty = default)<input name="branch" value="${esc(s.branch)}"></label>
          <label>API address (for local testing)<input name="api" value="${esc(s.api)}" placeholder="https://api.github.com"></label>
        </details>
        <div class="row"><button class="btn primary" data-test>Test and save</button><button class="btn" data-sync>Sync now</button></div>
        <p class="small" data-status>${state.sync.last ? `Last sync: ${new Date(state.sync.last).toLocaleString()}` : ''}${state.sync.message ? ` · ${esc(state.sync.message)}` : ''}</p>
      </div>
    </section>

    <section class="card">
      <h2>Learning</h2>
      <div class="two">
        <label>New cards per day<input type="number" min="0" max="100" name="newPerDay" value="${newPerDay()}"></label>
        <label>Weekly budget (hours)<input type="number" min="1" max="40" step="0.5" name="weeklyHours" value="${weeklyHours()}"></label>
      </div>
      <button class="btn" data-prefs>Save</button>
    </section>

    <section class="card">
      <h2>Your data</h2>
      <p class="small muted">Everything is plain files: <code>curriculum.json</code>, <code>progress.json</code>, <code>cards.json</code>, <code>notes/*.md</code>, <code>photos/</code>. If this app ever disappears, the repository still opens in VS Code or Obsidian, and the cards import into Anki.</p>
      <div class="row wrap">
        <button class="btn" data-export>Download a full backup (.json)</button>
        <button class="btn" data-anki>Export cards for Anki (.txt)</button>
        <label class="btn">Import a backup or a curriculum<input type="file" accept="application/json,.json" hidden data-import></label>
      </div>
      <details class="small"><summary>Danger zone</summary>
        <p>Forget everything stored in this browser. Your GitHub repository is not touched; unsynced changes are lost.</p>
        <button class="btn danger" data-reset>Clear this browser's data</button>
      </details>
    </section>

    <p class="small muted center">Learning Cockpit · free and open, no account other than GitHub · ${esc(location.host || 'local file')}</p>`;

  const val = (n) => el.querySelector(`[name=${n}]`).value.trim();
  el.addEventListener('change', (e) => {
    if (e.target.name === 'mode') {
      el.querySelector('[data-gh]').hidden = e.target.value !== 'github';
      if (e.target.value === 'local') {
        saveSettings({ mode: 'local' });
        toast('Data now stays in this browser');
      }
    }
  });

  el.addEventListener('click', async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const status = el.querySelector('[data-status]');
    if (t.dataset.test !== undefined) {
      const cfg = { owner: val('owner'), repo: val('repo'), token: val('token'), branch: val('branch'), api: val('api') };
      if (!cfg.owner || !cfg.repo || !cfg.token) return toast('User, repository and token are needed');
      status.textContent = 'Testing…';
      try {
        const info = await testConnection(cfg);
        if (!info.push) throw new Error('This token can read but not write: give it Contents “Read and write”.');
        saveSettings({ mode: 'github', ...cfg });
        status.textContent = `Connected${info.private ? ' (private repository)' : ' — warning: this repository is PUBLIC'}. Syncing…`;
        await sync();
        status.textContent = state.sync.status === 'ok' ? 'Connected and synced.' : `Connected, but sync failed: ${state.sync.message}`;
        ctx.rerender();
      } catch (err) {
        status.textContent = `Failed: ${err.message}`;
      }
    } else if (t.dataset.sync !== undefined) {
      status.textContent = 'Syncing…';
      await sync();
      status.textContent = state.sync.status === 'ok' ? `Synced at ${new Date().toLocaleTimeString()}` : `Sync failed: ${state.sync.message}`;
    } else if (t.dataset.prefs !== undefined) {
      saveSettings({ newPerDay: Number(val('newPerDay')) || null, weeklyHours: Number(val('weeklyHours')) || null });
      toast('Saved');
    } else if (t.dataset.export !== undefined) {
      download(`learning-cockpit-backup-${isoDate()}.json`, JSON.stringify(await exportAll(), null, 1));
    } else if (t.dataset.anki !== undefined) {
      download(`cards-anki-${isoDate()}.txt`, toAnki(), 'text/plain');
    } else if (t.dataset.reset !== undefined) {
      if (window.confirm('Clear all data stored in this browser? Unsynced changes will be lost.')) {
        await resetLocal();
        toast('Browser data cleared');
        ctx.rerender();
      }
    }
  });

  el.querySelector('[data-import]').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data.modules) {
        await setCurriculum(data);
        toast('Curriculum loaded');
      } else if (data.app === 'learning-cockpit') {
        if (!window.confirm('Merge this backup into the current data?')) return;
        await importAll(data);
        toast('Backup merged');
      } else throw new Error('unknown file');
      ctx.rerender();
    } catch (err) {
      toast(`Import failed: ${err.message}`);
    }
  });
}
