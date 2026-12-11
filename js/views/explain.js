// « Explique-le à voix haute » : 2 minutes, transcription par la reconnaissance vocale
// du navigateur quand elle existe (Chrome Android, Safari iOS), sinon saisie au clavier.

import { state, saveSettings } from '../store.js';
import { addExplanation } from '../model.js';
import { esc, fmtClock } from '../util.js';
import { mdInline } from '../md.js';
import { openModal, toast } from '../ui.js';

export function openExplain(m, prompt) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const lang = state.settings.speechLang || 'en-US';
  const { el, close } = openModal(
    `
    <h2>Explain it out loud · M${m.n}</h2>
    <p class="muted">${prompt ? mdInline(prompt) : 'Explain this week’s idea as if to a colleague, in two minutes, without notes.'}</p>
    <div class="row">
      <button class="btn primary big" data-rec>${SR ? '● Start talking' : 'Start the 2-minute timer'}</button>
      <span class="clock" data-clock>02:00</span>
      ${SR ? `<select data-lang aria-label="Language"><option value="en-US"${lang === 'en-US' ? ' selected' : ''}>English</option><option value="fr-FR"${lang === 'fr-FR' ? ' selected' : ''}>Français</option></select>` : ''}
    </div>
    <textarea rows="7" data-text placeholder="${SR ? 'The transcript appears here. You can correct it.' : 'Speech-to-text is not available in this browser: say it out loud, then type the key sentences.'}"></textarea>
    <div class="row end"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div>`,
    { onClose: () => stop() }
  );
  const text = el.querySelector('[data-text]');
  const clock = el.querySelector('[data-clock]');
  const btn = el.querySelector('[data-rec]');
  let rec = null;
  let started = 0;
  let timer = null;
  let finalText = '';

  function stop() {
    clearInterval(timer);
    timer = null;
    if (rec) {
      rec.onend = null;
      try {
        rec.stop();
      } catch (e) {
        /* déjà arrêté */
      }
      rec = null;
    }
    btn.textContent = SR ? '● Start again' : 'Restart the timer';
    btn.classList.remove('recording');
  }

  function start() {
    started = Date.now();
    clearInterval(timer);
    timer = setInterval(() => {
      const left = 120000 - (Date.now() - started);
      clock.textContent = left >= 0 ? fmtClock(left) : `+${fmtClock(-left)}`;
      clock.classList.toggle('over', left < 0);
    }, 250);
    btn.textContent = '■ Stop';
    btn.classList.add('recording');
    if (!SR) return;
    finalText = text.value ? `${text.value.trim()} ` : '';
    rec = new SR();
    rec.lang = el.querySelector('[data-lang]').value;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += `${e.results[i][0].transcript.trim()} `;
        else interim += e.results[i][0].transcript;
      }
      text.value = finalText + interim;
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed') toast('Microphone permission refused');
    };
    rec.onend = () => {
      // certains navigateurs coupent après un silence : on relance tant que l'utilisateur n'a pas arrêté
      if (rec) {
        try {
          rec.start();
        } catch (e) {
          stop();
        }
      }
    };
    try {
      rec.start();
    } catch (e) {
      toast('Could not start the microphone');
      stop();
    }
  }

  btn.addEventListener('click', () => (timer ? stop() : start()));
  const langSel = el.querySelector('[data-lang]');
  if (langSel) langSel.addEventListener('change', () => saveSettings({ speechLang: langSel.value }));
  el.querySelector('[data-save]').addEventListener('click', () => {
    const seconds = started ? Math.round((Date.now() - started) / 1000) : 0;
    stop();
    const t = text.value.trim();
    if (!t) return toast('Nothing to save');
    addExplanation(m, t, seconds);
    toast('Explanation saved');
    close();
  });
}

export function explanationList(items) {
  if (!items.length) return '<p class="muted">No explanation recorded yet.</p>';
  return `<ul class="plain">${items
    .slice(0, 5)
    .map(
      (x) =>
        `<li><span class="muted">${new Date(Number(x.key.split(':').pop())).toLocaleDateString()} · ${Math.round((x.seconds || 0) / 60)} min</span><br>${esc(x.text.slice(0, 400))}${x.text.length > 400 ? '…' : ''}</li>`
    )
    .join('')}</ul>`;
}
