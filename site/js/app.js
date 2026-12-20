import * as S from './shared.js';
import { fetchOTDB, onThisDayBatch, fetchOnThisDay, findPreview, tuneQuestion } from './sources.js';
import { leaderboardEnabled, submitScore, getScores, submitReport } from './leaderboard.js';
import { GIFT } from './config.js';

// ============================================================
//  Setup
// ============================================================
const params = new URLSearchParams(location.search);
const PREVIEW = params.get('preview'); // 'sunday' or 'greeting' (for testing)
if ((params.get('for') || '').toLowerCase() === GIFT.recipient.toLowerCase()) localStorage.setItem('cge:isRecipient', 'true');

const store = {
  get(k, d) { try { const v = localStorage.getItem('cge:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('cge:' + k, JSON.stringify(v)); } catch { /* storage full or private mode */ } },
};
const isRecipient = () => store.get('isRecipient', false) === true;

const DATA = {};
async function loadData() {
  await Promise.all(['countries', 'maryland', 'food', 'classics', 'songs', 'elements'].map(async n => {
    const r = await fetch(`data/${n}.json`);
    DATA[n] = await r.json();
  }));
  // This week's Apple Music Top 100 (built by the Sunday job). Optional.
  try {
    const r = await fetch('data/charts.json?v=' + S.todayET());
    if (r.ok) DATA.songs = DATA.songs.concat(((await r.json()).songs || []).filter(s => s.a && s.t));
  } catch { /* no chart this week */ }
}

// Tiny DOM helper: h('div', {class: 'x', onclick: fn}, 'text', childNode)
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v; // only ever used with our own static markup
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(k => k != null && k !== false));
const app = document.getElementById('app');
function mount(...nodes) { stopAudio(); clearInterval(tick); document.body.classList.toggle('playing', !!nodes.find(n => n && n.classList && n.classList.contains('qcard'))); app.replaceChildren(...nodes.filter(Boolean)); window.scrollTo(0, 0); }
let tick = null;

const DIE_FACES = { 1: [[50, 50]], 2: [[30, 30], [70, 70]], 3: [[28, 28], [50, 50], [72, 72]],
  4: [[30, 30], [70, 30], [30, 70], [70, 70]], 5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[30, 26], [70, 26], [30, 50], [70, 50], [30, 74], [70, 74]] };
function dieSVG(face = 5, cls = 'die') {
  const pips = DIE_FACES[face].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8"/>`).join('');
  return h('span', { class: cls, 'aria-hidden': 'true',
    html: `<svg viewBox="0 0 100 100"><rect x="4" y="4" width="92" height="92" rx="18"/>${pips}</svg>` });
}

// ============================================================
//  Categories
// ============================================================
const CATS = [
  { id: 'history', name: 'History', icon: '📜', otdb: [23], label: 'History' },
  { id: 'onthisday', name: 'This Monday in History', icon: '📅', kind: 'otd', label: 'This Monday in History' },
  { id: 'science', name: 'Science', icon: '🔬', otdb: [17, 18, 19], label: 'Science' },
  { id: 'geography', name: 'Geography', icon: '🗺️', otdb: [22], gen: 'capital', label: 'Geography' },
  { id: 'flags', name: 'World Flags', icon: '🏳️', kind: 'flags', label: 'World Flags' },
  { id: 'literature', name: 'Literature', icon: '📚', otdb: [10], label: 'Literature' },
  { id: 'sports', name: 'Sports', icon: '🏈', otdb: [21], label: 'Sports' },
  { id: 'movies', name: 'Movies', icon: '🎬', otdb: [11], label: 'Movies' },
  { id: 'tv', name: 'Television', icon: '📺', otdb: [14], label: 'Television' },
  { id: 'popculture', name: 'Pop Culture', icon: '⭐', otdb: [26, 32], label: 'Pop Culture' },
  { id: 'tunes', name: 'Name That Tune', icon: '🎵', kind: 'tunes', label: 'Name That Tune' },
  { id: 'music', name: 'Music Trivia', icon: '🎸', otdb: [12], label: 'Music Trivia' },
  { id: 'food', name: 'Food & Drink', icon: '🦀', kind: 'local', bank: 'food', label: 'Food & Drink' },
  { id: 'maryland', name: 'Maryland & Local', icon: '🐢', kind: 'local', bank: 'maryland', label: 'Maryland & Local' },
  { id: 'general', name: 'General Knowledge', icon: '💡', otdb: [9], label: 'General Knowledge' },
  { id: 'artmyth', name: 'Art & Mythology', icon: '🎨', otdb: [25, 20], label: 'Art & Mythology' },
  { id: 'animals', name: 'Animals & Nature', icon: '🦅', otdb: [27], label: 'Animals & Nature' },
  { id: 'ptable', name: 'Periodic Table', icon: '⚗️', kind: 'elements', label: 'Periodic Table' },
];
const RANDOM = { id: 'random', name: 'Roll the Dice', icon: '🎲', label: 'Random Mix' };
const catById = id => id === 'random' ? RANDOM : CATS.find(c => c.id === id);

// ----- "Seen" tracking so the built-in banks don't repeat until exhausted -----
function seenSet(label) { return new Set(store.get('seen:' + label, [])); }
function markSeen(q) {
  const key = 'seen:' + q.cat;
  const arr = store.get(key, []);
  if (!arr.includes(q.id)) { arr.push(q.id); store.set(key, arr.slice(-3000)); }
}
function drawBank(rows, label, n) {
  const all = rows.map(r => S.bankQ(label, r));
  let seen = seenSet(label);
  let fresh = all.filter(q => !seen.has(q.id));
  if (fresh.length < n) { store.set('seen:' + label, []); seen = new Set(); fresh = all; } // start over
  return S.shuffle(fresh).slice(0, n);
}
const classics = label => DATA.classics[label] || [];
const notSeen = qs => { const out = []; for (const q of qs) { if (!seenSet(q.cat).has(q.id)) out.push(q); } return out; };

let offlineNotice = '';
async function batchFor(cat) {
  offlineNotice = '';
  const C = DATA.countries;
  if (cat.id === 'random') {
    const extras = [S.flagQ(C), S.capitalQ(C), S.elementQ(DATA.elements), ...drawBank(DATA.maryland, 'Maryland & Local', 1), ...drawBank(DATA.food, 'Food & Drink', 1)];
    try {
      return S.shuffle([...notSeen(await fetchOTDB(null, 8)), ...extras]);
    } catch {
      offlineNotice = "Couldn't reach the online question bank, so you're getting built-in questions.";
      const label = S.pick(Object.keys(DATA.classics));
      return S.shuffle([...drawBank(classics(label), label, 4), ...extras]);
    }
  }
  if (cat.kind === 'flags') return Array.from({ length: 10 }, () => S.flagQ(C));
  if (cat.kind === 'local') return drawBank(DATA[cat.bank], cat.label, 10);
  if (cat.kind === 'otd') {
    try {
      const qs = await onThisDayBatch(S.triviaMonday(), 8);
      if (qs.length) return qs;
      throw new Error('empty');
    } catch {
      offlineNotice = "Couldn't reach Wikipedia's history feed, so here are built-in history questions.";
      return drawBank(classics('History'), 'History', 10);
    }
  }
  if (cat.kind === 'tunes') return tuneBatch();
  if (cat.kind === 'elements') return Array.from({ length: 12 }, () => S.elementQ(DATA.elements));
  // Open Trivia DB categories
  const extra = cat.gen === 'capital' ? [S.capitalQ(C), S.capitalQ(C), S.capitalQ(C)] : [];
  try {
    const qs = notSeen(await fetchOTDB(cat.otdb, 10));
    return S.shuffle([...qs, ...extra]);
  } catch {
    offlineNotice = "Couldn't reach the online question bank, so you're getting built-in questions.";
    return S.shuffle([...drawBank(classics(cat.label), cat.label, 6), ...extra]);
  }
}

async function tuneBatch() {
  const songs = DATA.songs;
  const seen = seenSet('Name That Tune');
  let pool = songs.filter(s => !seen.has('tune' + S.hashStr(s.a + s.t).toString(36)));
  if (pool.length < 6) { store.set('seen:Name That Tune', []); pool = songs; }
  // Look up several songs at once; keep the ones Apple has a preview for.
  const tries = S.shuffle(pool).slice(0, 6);
  const found = await Promise.allSettled(tries.map(findPreview));
  const out = [];
  found.forEach((r, i) => {
    if (r.status !== 'fulfilled') return;
    const q = tuneQuestion(tries[i], songs);
    q.preview = r.value;
    out.push(q);
  });
  if (!out.length) offlineNotice = "Couldn't load music clips right now. Check your connection and try again.";
  return out;
}

// ============================================================
//  Audio (Name That Tune)
// ============================================================
const audio = new Audio();
audio.preload = 'auto';
let clipTimer = null;
const CLIP_SECONDS = 12;
function stopAudio() { clearTimeout(clipTimer); audio.pause(); document.querySelectorAll('.vinyl.spin').forEach(v => v.classList.remove('spin')); }
function playClip(url, vinyl, btn) {
  stopAudio();
  if (audio.src !== url) audio.src = url;
  audio.currentTime = 0;
  audio.play().then(() => {
    vinyl.classList.add('spin'); btn.textContent = '❚❚ Playing…';
    clipTimer = setTimeout(() => { stopAudio(); btn.textContent = '▶ Play again'; }, CLIP_SECONDS * 1000);
  }).catch(() => { btn.textContent = '▶ Tap to play'; });
}

// ============================================================
//  Question card (shared by practice and the Sunday quiz)
// ============================================================
function questionCard(q, { onAnswer, chosen = null }) {
  const long = q.options.some(o => String(o).length > 55);
  const opts = h('div', { class: 'options' + (q.flagOptions ? ' flag-options' : '') + (long ? ' long' : '') });
  const feedback = h('div', { class: 'feedback' });
  const card = h('section', { class: 'qcard' },
    h('div', { class: 'qcat' }, q.cat),
    h('h2', { class: 'qtext' }, ...String(q.q).split('\n\n').map((p, i) => i ? h('span', { class: 'qsub' }, p) : p)),
    q.big ? h('div', { class: 'bigflag' }, q.big) : null,
  );
  if (q.preview) {
    const vinyl = h('div', { class: 'vinyl' }, h('div', { class: 'label' }, dieSVG(6, 'die mini')));
    const btn = h('button', { class: 'btn play', onclick: () => playClip(q.preview.previewUrl, vinyl, btn) }, '▶ Play clip');
    card.append(h('div', { class: 'tune' }, vinyl, btn));
  }
  q.options.forEach(opt => {
    const b = h('button', { class: 'opt', onclick: () => choose(opt) }, opt);
    opts.append(b);
  });
  card.append(opts, feedback);

  function reveal(pick) {
    [...opts.children].forEach(b => {
      b.disabled = true;
      if (b.textContent === q.answer) b.classList.add('right');
      else if (b.textContent === pick) b.classList.add('wrong');
    });
    const ok = pick === q.answer;
    fill(feedback, 
      h('div', { class: 'verdict ' + (ok ? 'ok' : 'no') }, ok ? pick_ok() : 'Not quite.'),
      !ok ? h('div', { class: 'answer' }, 'Answer: ', h('strong', {}, q.answer)) : null,
      q.note ? h('div', { class: 'note' }, q.note) : null,
      q.preview ? h('div', { class: 'credit' },
        q.preview.artwork ? h('img', { src: q.preview.artwork, alt: '', width: 72, height: 72 }) : null,
        q.preview.trackUrl ? h('a', { href: q.preview.trackUrl, target: '_blank', rel: 'noopener' }, 'Listen on Apple Music ↗') : null,
      ) : null,
      leaderboardEnabled() ? h('button', { class: 'report-link', onclick: () => reportSheet({ q, pick }) }, '⚑ Report a problem with this question') : null,
    );
    return ok;
  }
  function choose(pick) {
    if (opts.dataset.done) return;
    opts.dataset.done = '1';
    const ok = reveal(pick);
    onAnswer(pick, ok, feedback);
  }
  if (chosen != null) { opts.dataset.done = '1'; reveal(chosen); }
  return card;
}
// ----- Report a problem (saved to Firebase; read in the Firebase console) -----
function reportSheet({ q = null, pick = null } = {}) {
  document.querySelector('.pt-sheet')?.remove();
  const reasons = q ? ['Wrong answer', 'Confusing question', 'Typo', 'Music clip problem', 'Other'] : null;
  let reason = reasons ? reasons[0] : 'Bug';
  const chips = reasons ? h('div', { class: 'report-reasons' }, reasons
    .filter(r => r !== 'Music clip problem' || q.preview)
    .map((r, i) => h('button', { class: 'pt-chip report-chip' + (i ? '' : ' on'), onclick: ev => {
      reason = r; chips.querySelectorAll('.report-chip').forEach(b => b.classList.toggle('on', b === ev.currentTarget));
    } }, r))) : null;
  const note = h('textarea', { class: 'report-note', rows: 4, maxlength: 1000,
    placeholder: q ? 'What\u2019s wrong? (optional, e.g. the right answer)' : 'What happened? What were you doing?' });
  const status = h('div', { class: 'report-status muted' });
  const send = h('button', { class: 'btn', onclick: async () => {
    if (!q && !note.value.trim()) { status.textContent = 'Please describe the problem.'; return; }
    send.disabled = true; status.textContent = 'Sending…';
    try {
      await submitReport({ kind: q ? 'question' : 'bug', reason, note: note.value.trim(),
        question: q?.q, answer: q?.answer, pick, category: q?.cat, where: location.hash || 'home' });
      fill(card, h('h2', {}, 'Thanks!'), h('p', {}, 'Your report was sent. It helps keep the questions honest.'),
        h('button', { class: 'btn', onclick: () => sheet.remove() }, 'Done'));
    } catch {
      send.disabled = false; status.textContent = 'Couldn\u2019t send right now. Check your connection and try again.';
    }
  } }, 'Send report');
  const card = h('div', { class: 'pt-card report-card' },
    h('div', { class: 'pt-card-top' }, h('h2', {}, q ? 'Report this question' : 'Report a bug'),
      h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => sheet.remove() }, '✕')),
    q ? h('p', { class: 'report-q muted' }, String(q.q).replace(/\n+/g, ' '), h('br'), 'Our answer: ', h('strong', {}, q.answer)) : null,
    chips, note, status, send);
  const sheet = h('div', { class: 'pt-sheet', role: 'dialog', 'aria-modal': 'true', onclick: ev => { if (ev.target === sheet) sheet.remove(); } }, card);
  document.body.append(sheet);
}

const CHEERS = ['Nailed it!', 'Correct!', 'Straight shooter!', "That's right!", 'Rock on!', 'Bang on!'];
const pick_ok = () => S.pick(CHEERS);

// ============================================================
//  Practice play
// ============================================================
let session = null;
const ROUND = 10;
function startPlay(catId) {
  const cat = catById(catId);
  if (!cat) return go('');
  session = { cat, queue: [], loading: null, round: 0, roundScore: 0, roundCount: 0, streak: 0, failed: false };
  refill();
  showNext();
}
function refill() {
  if (session.loading) return session.loading;
  const s = session;
  s.loading = batchFor(s.cat).then(qs => {
    if (session !== s) return;
    const have = new Set(s.queue.map(q => q.id));
    s.queue.push(...qs.filter(q => !have.has(q.id)));
    if (!qs.length) s.failed = true;
  }).catch(() => { s.failed = true; }).finally(() => { s.loading = null; });
  return s.loading;
}
function playHeader() {
  const s = session;
  return h('header', { class: 'bar' },
    h('button', { class: 'icon-btn', 'aria-label': 'Home', onclick: () => go('') }, '✕'),
    h('div', { class: 'bar-title' }, `${s.cat.icon} ${s.cat.kind === 'otd' ? 'Monday ' + S.prettyDate(S.triviaMonday()) : s.cat.name}`),
    h('div', { class: 'bar-score' }, `${s.roundScore}/${s.roundCount}`),
  );
}
async function showNext() {
  const s = session;
  if (s.roundCount >= ROUND) return roundSummary();
  if (s.queue.length < 3) refill();
  if (!s.queue.length) {
    mount(playHeader(), h('div', { class: 'loading' }, dieSVG(3, 'die rolling'), h('p', {}, s.cat.kind === 'tunes' ? 'Finding songs…' : 'Shuffling questions…')));
    await s.loading;
    if (session !== s) return;
    if (!s.queue.length) {
      return mount(playHeader(), h('div', { class: 'empty' },
        h('p', {}, offlineNotice || "Couldn't load questions right now."),
        h('button', { class: 'btn', onclick: () => startPlay(s.cat.id) }, 'Try again'),
        h('button', { class: 'btn ghost', onclick: () => go('') }, 'Home')));
    }
  }
  const q = s.queue.shift();
  const nextBtn = h('button', { class: 'btn next' }, s.roundCount + 1 >= ROUND ? 'See results' : 'Next question →');
  nextBtn.addEventListener('click', () => showNext());
  const card = questionCard(q, {
    onAnswer: (pick, ok, fb) => {
      markSeen(q);
      s.roundCount++; if (ok) { s.roundScore++; s.streak++; } else s.streak = 0;
      const st = store.get('stats', { answered: 0, correct: 0, best: 0 });
      st.answered++; if (ok) st.correct++; st.best = Math.max(st.best, s.streak);
      store.set('stats', st);
      app.querySelector('.bar-score').textContent = `${s.roundScore}/${s.roundCount}`;
      if (s.streak >= 3 && ok) fb.prepend(h('div', { class: 'streak' }, `🔥 ${s.streak} in a row`));
      fb.append(nextBtn);
    },
  });
  mount(playHeader(),
    h('div', { class: 'progress' }, h('span', { style: `width:${(s.roundCount / ROUND) * 100}%` })),
    offlineNotice ? h('div', { class: 'notice' }, offlineNotice) : null,
    card);
}
function roundSummary() {
  const s = session;
  const msg = s.roundScore >= 9 ? 'Bar tab is yours.' : s.roundScore >= 7 ? 'Bad Company is in good shape.'
    : s.roundScore >= 5 ? 'Solid. Keep training.' : 'Shake it off and roll again.';
  mount(playHeader(), h('section', { class: 'summary' },
    h('div', { class: 'big-score' }, `${s.roundScore}`, h('small', {}, ` / ${ROUND}`)),
    h('p', { class: 'summary-msg' }, msg),
    h('button', { class: 'btn', onclick: () => { s.roundScore = 0; s.roundCount = 0; showNext(); } }, `Play ${ROUND} more`),
    h('button', { class: 'btn ghost', onclick: () => go('') }, 'Pick another category'),
  ));
}

// ============================================================
//  Sunday Pop Quiz
// ============================================================
async function getWeekly() {
  try {
    const r = await fetch('data/weekly.json?v=' + Date.now(), { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
// Returns { key, quiz, progKey, board }
async function sundaySetup() {
  const st = S.quizStatus();
  const weekly = await getWeekly();
  if (PREVIEW === 'sunday') {
    const key = weekly?.weekKey || st.nextKey;
    return { key, weekly, progKey: 'preview', board: 'preview', quiz: await quizFor(key, weekly) };
  }
  if (!st.open) return null;
  return { key: st.liveKey, weekly, progKey: st.liveKey, board: st.liveKey, quiz: null };
}
async function quizFor(key, weekly) {
  if (weekly && weekly.weekKey === key && weekly.quiz?.length) return weekly.quiz;
  // Fallback: build it on the phone from the built-in banks. Seeded by the date,
  // so everyone still gets the same questions.
  let otdEvents = [];
  try { otdEvents = (await fetchOnThisDay(S.addDays(key, 1))).events; } catch { /* use built-in history */ }
  return S.assembleSundayQuiz(key, { ...DATA, otdb: [], otdEvents });
}
async function showSunday() {
  mount(h('div', { class: 'loading' }, dieSVG(4, 'die rolling'), h('p', {}, 'Loading the Pop Quiz…')));
  const setup = await sundaySetup();
  if (!setup) return showSundayClosed();
  let prog = store.get('sunday:' + setup.progKey, null);
  if (!prog || prog.key !== setup.key) {
    const quiz = setup.quiz || await quizFor(setup.key, setup.weekly);
    prog = { key: setup.key, quiz, idx: 0, answers: [], startedAt: Date.now(), done: false, submitted: false };
    store.set('sunday:' + setup.progKey, prog);
  }
  runSunday(setup, prog);
}
function showSundayClosed() {
  const st = S.quizStatus();
  mount(h('header', { class: 'bar' },
    h('button', { class: 'icon-btn', 'aria-label': 'Home', onclick: () => go('') }, '✕'),
    h('div', { class: 'bar-title' }, '🎲 Sunday Pop Quiz'), h('div')),
  h('section', { class: 'summary' },
    h('p', {}, 'The Pop Quiz is closed right now.'),
    h('p', { class: 'muted' }, `Next one opens ${fmtWhen(st.opensAt)} (in ${fmtCountdown(st.opensAt - Date.now())}).`),
    h('button', { class: 'btn', onclick: () => go('board') }, "Last week's leaderboard"),
    h('button', { class: 'btn ghost', onclick: () => go('') }, 'Home')));
}
function sundayHeader(prog) {
  return h('header', { class: 'bar' },
    h('button', { class: 'icon-btn', 'aria-label': 'Home', onclick: () => go('') }, '✕'),
    h('div', { class: 'bar-title' }, '🎲 Sunday Pop Quiz'),
    h('div', { class: 'bar-score' }, `${Math.min(prog.idx + 1, prog.quiz.length)}/${prog.quiz.length}`));
}
function runSunday(setup, prog) {
  const save = () => store.set('sunday:' + setup.progKey, prog);
  if (prog.done) return sundayResults(setup, prog);
  const q = prog.quiz[prog.idx];
  const last = prog.idx === prog.quiz.length - 1;
  const nextBtn = h('button', { class: 'btn next', onclick: () => {
    if (last) { prog.done = true; prog.seconds = Math.round((Date.now() - prog.startedAt) / 1000); save(); return sundayResults(setup, prog); }
    prog.idx++; save(); runSunday(setup, prog);
  } }, last ? 'See my score' : 'Next question →');
  const answered = prog.answers[prog.idx];
  const card = questionCard(q, {
    chosen: answered ? answered.pick : null,
    onAnswer: (pick, ok, fb) => {
      prog.answers[prog.idx] = { pick, ok }; save();
      fb.append(nextBtn);
    },
  });
  if (answered) card.querySelector('.feedback').append(nextBtn);
  mount(sundayHeader(prog),
    h('div', { class: 'progress' }, h('span', { style: `width:${(prog.idx / prog.quiz.length) * 100}%` })),
    PREVIEW === 'sunday' ? h('div', { class: 'notice' }, 'Preview: practice run (test leaderboard).') : null,
    card);
}
function sundayResults(setup, prog) {
  const score = prog.answers.filter(a => a && a.ok).length;
  const total = prog.quiz.length;
  const box = h('div', { class: 'board-box' });
  const save = () => store.set('sunday:' + setup.progKey, prog);
  const review = h('details', { class: 'review' }, h('summary', {}, 'Review answers'),
    h('ol', {}, prog.quiz.map((q, i) => h('li', { class: prog.answers[i]?.ok ? 'ok' : 'no' },
      h('div', {}, q.q.replace(/\n+/g, ' ')),
      prog.answers[i]?.ok
        ? h('div', { class: 'ans right' }, '✓ ' + q.answer)
        : [h('div', { class: 'ans wrong' }, '✗ Your answer: ' + (prog.answers[i]?.pick ?? 'no answer')),
           h('div', { class: 'ans right' }, '✓ Right answer: ' + q.answer)]))));
  mount(sundayHeader({ ...prog, idx: total - 1 }), h('section', { class: 'summary' },
    h('div', { class: 'big-score' }, `${score}`, h('small', {}, ` / ${total}`)),
    h('p', { class: 'muted' }, `Finished in ${fmtDuration(prog.seconds || 0)}`),
    box, review,
    h('button', { class: 'btn ghost', onclick: () => go('briefing') }, "📰 This week's briefing"),
    h('button', { class: 'btn ghost', onclick: () => go('') }, 'Home')));

  if (!leaderboardEnabled()) {
    box.append(h('p', { class: 'muted' }, 'The shared leaderboard isn\u2019t switched on yet.'));
    return;
  }
  if (prog.submitted) { renderBoard(box, setup.board, prog.myName); return; }
  const input = h('input', { type: 'text', maxlength: 20, placeholder: 'Your name', value: store.get('name', isRecipient() ? GIFT.recipient : '') });
  const err = h('p', { class: 'error' });
  const btn = h('button', { class: 'btn', onclick: async () => {
    const name = input.value.trim();
    if (!name) { err.textContent = 'Enter a name first.'; return; }
    btn.disabled = true; btn.textContent = 'Posting…';
    try {
      await submitScore(setup.board, { name, score, total, seconds: prog.seconds || 0 });
      store.set('name', name); prog.submitted = true; prog.myName = name; save();
      fill(box); renderBoard(box, setup.board, name);
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Post my score';
      err.textContent = "Couldn't post your score. Check your connection and try again.";
    }
  } }, 'Post my score');
  box.append(h('h3', {}, 'Post to the leaderboard'), input, btn, err);
}
async function renderBoard(box, week, myName) {
  box.append(h('p', { class: 'muted' }, 'Loading leaderboard…'));
  try {
    const rows = await getScores(week);
    fill(box, h('h3', {}, week === 'preview' ? 'Test leaderboard' : `Leaderboard · week of ${S.prettyDate(week)}`),
      rows.length ? h('ol', { class: 'board' }, rows.map((r, i) => h('li', { class: r.name === myName ? 'me' : '' },
        h('span', { class: 'rank' }, i === 0 ? '🏆' : String(i + 1)),
        h('span', { class: 'name' }, r.name),
        h('span', { class: 'pts' }, `${r.score}/${r.total}`),
        h('span', { class: 'time' }, fmtDuration(r.seconds)))))
        : h('p', { class: 'muted' }, 'No scores yet. Be the first!'));
  } catch {
    fill(box, h('p', { class: 'error' }, "Couldn't load the leaderboard right now."));
  }
}
function showBoardPage() {
  const st = S.quizStatus();
  const week = PREVIEW === 'sunday' ? 'preview' : (st.open ? st.liveKey : st.lastKey);
  const box = h('div', { class: 'board-box' });
  mount(h('header', { class: 'bar' },
    h('button', { class: 'icon-btn', 'aria-label': 'Home', onclick: () => go('') }, '✕'),
    h('div', { class: 'bar-title' }, '🏆 Leaderboard'), h('div')),
  h('section', { class: 'summary' }, box));
  if (!leaderboardEnabled()) box.append(h('p', { class: 'muted' }, 'The shared leaderboard isn\u2019t switched on yet. See README.md for setup.'));
  else renderBoard(box, week, store.get('name', ''));
}

// ============================================================
//  Weekly Briefing
// ============================================================
async function showBriefing() {
  mount(h('div', { class: 'loading' }, dieSVG(2, 'die rolling'), h('p', {}, 'Loading the briefing…')));
  const w = await getWeekly();
  const b = w && w.briefing;
  const head = h('header', { class: 'bar' },
    h('button', { class: 'icon-btn', 'aria-label': 'Home', onclick: () => go('') }, '✕'),
    h('div', { class: 'bar-title' }, '📰 Weekly Briefing'), h('div'));
  if (!b || !b.items?.length) {
    return mount(head, h('section', { class: 'summary' },
      h('p', {}, "This week's briefing isn't out yet."),
      h('p', { class: 'muted' }, 'It arrives every Sunday before the Pop Quiz opens at 6 PM.')));
  }
  mount(head, h('section', { class: 'briefing' },
    h('p', { class: 'muted' }, `Top stories, ${S.prettyDate(b.from)} – ${S.prettyDate(b.to)}. Read these before Sunday trivia.`),
    h('ol', { class: 'news' }, b.items.map(it => h('li', {},
      h('div', { class: 'news-cat' }, `${it.emoji || '📰'} ${it.category}`),
      h('p', {}, it.text),
      h('div', { class: 'news-links' },
        it.topicUrl ? h('a', { href: it.topicUrl, target: '_blank', rel: 'noopener' }, 'Background ↗') : null,
        it.sourceUrl ? h('a', { href: it.sourceUrl, target: '_blank', rel: 'noopener' }, `${it.sourceName || 'Source'} ↗`) : null)))),
    h('p', { class: 'credit-line' }, 'Stories from Wikipedia\u2019s Current Events portal (CC BY-SA).')));
}

// ============================================================
//  Periodic Table (study view + element cards)
// ============================================================
let tableExpanded = false;
function showTable() {
  const els = DATA.elements;
  const legend = h('div', { class: 'pt-legend' }, Object.entries(S.ELEMENT_CATS).map(([k, v]) =>
    h('span', { class: 'pt-chip c-' + k }, v.replace(' (properties unknown)', ''))));
  const grid = h('div', { class: 'pt-grid' },
    els.map(e => h('button', { class: `pt-cell c-${e.c}`, style: `grid-column:${e.x};grid-row:${e.y > 7 ? e.y + 1 : e.y}`,
      'aria-label': `${e.name}, ${e.n}`, onclick: () => elementCard(e.n) },
      h('span', { class: 'pt-n' }, e.n), h('span', { class: 'pt-s' }, e.s), h('span', { class: 'pt-name' }, e.name))),
    h('div', { class: 'pt-gap', style: 'grid-column:3;grid-row:6' }, '57–71'),
    h('div', { class: 'pt-gap', style: 'grid-column:3;grid-row:7' }, '89–103'));
  const wrap = h('div', { class: 'pt-wrap' + (tableExpanded ? ' expanded' : '') }, grid);
  const toggle = h('button', { class: 'btn ghost small', onclick: () => {
    tableExpanded = !tableExpanded;
    wrap.classList.toggle('expanded', tableExpanded);
    toggle.textContent = tableExpanded ? '⤡ Fit to screen' : '⤢ Expand';
  } }, tableExpanded ? '⤡ Fit to screen' : '⤢ Expand');
  mount(h('header', { class: 'bar' },
      h('button', { class: 'icon-btn', 'aria-label': 'Home', onclick: () => go('') }, '✕'),
      h('div', { class: 'bar-title' }, '⚗️ Periodic Table'), h('div')),
    h('p', { class: 'pt-hint' }, 'Tap any element to learn about it. Expand (or turn your phone sideways) for bigger squares.'),
    h('div', { class: 'pt-actions' }, toggle, h('button', { class: 'btn small', onclick: () => go('play/ptable') }, 'Quiz me')),
    wrap, legend);
}

const wikiCache = {};
function elementCard(n) {
  const els = DATA.elements;
  const e = els[n - 1];
  document.querySelector('.pt-sheet')?.remove();
  const blurb = h('div', { class: 'pt-blurb muted' }, 'Loading from Wikipedia…');
  const row = (k, v) => v ? h('div', { class: 'pt-row' }, h('span', {}, k), h('strong', {}, v)) : null;
  const close = () => sheet.remove();
  const step = d => { const m = n + d; if (m >= 1 && m <= els.length) elementCard(m); };
  const sheet = h('div', { class: 'pt-sheet', role: 'dialog', 'aria-modal': 'true', onclick: ev => { if (ev.target === sheet) close(); } },
    h('div', { class: 'pt-card' },
      h('div', { class: 'pt-card-top' },
        h('div', { class: `pt-tile c-${e.c}` }, h('span', { class: 'pt-n' }, e.n), h('span', { class: 'pt-s' }, e.s)),
        h('div', {}, h('h2', {}, e.name), h('div', { class: 'muted' }, S.ELEMENT_CATS[e.c])),
        h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: close }, '✕')),
      h('p', { class: 'pt-fact' }, e.fact),
      h('div', { class: 'pt-rows' },
        row('Atomic number', String(e.n)), row('Atomic mass', String(e.mass)), row('State at room temp', e.phase),
        row('Discovered', e.found), row('Discovered by', e.by), row('Named by', e.named)),
      blurb,
      h('div', { class: 'pt-nav' },
        h('button', { class: 'btn ghost small', disabled: n === 1, onclick: () => step(-1) }, '← ' + (els[n - 2]?.s || '')),
        h('button', { class: 'btn ghost small', disabled: n === els.length, onclick: () => step(1) }, (els[n]?.s || '') + ' →'))));
  document.body.append(sheet);
  const title = { Mercury: 'Mercury (element)', Aluminum: 'Aluminium', Cesium: 'Caesium' }[e.name] || e.name;
  const show = d => {
    if (!d?.extract) throw new Error('no summary');
    fill(blurb, d.thumbnail ? h('img', { src: d.thumbnail.source, alt: '', class: 'pt-img', onerror: ev => ev.target.remove() }) : null,
      h('p', {}, d.extract),
      h('a', { href: d.content_urls?.mobile?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`, target: '_blank', rel: 'noopener' }, 'Read more on Wikipedia ↗'));
  };
  (wikiCache[n] ||= fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`).then(r => r.ok ? r.json() : Promise.reject(r.status)))
    .then(show).catch(() => { delete wikiCache[n]; fill(blurb, 'Wikipedia summary unavailable right now (check your connection).'); });
}

// ============================================================
//  Home
// ============================================================
function fmtCountdown(ms) {
  if (ms <= 0) return 'now';
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), hr = Math.floor((m % 1440) / 60), mi = m % 60;
  return d ? `${d}d ${hr}h` : hr ? `${hr}h ${mi}m` : `${mi}m`;
}
function fmtWhen(date) {
  return date.toLocaleString('en-US', { timeZone: S.TZ, weekday: 'long', hour: 'numeric', minute: '2-digit' })
    .replace(':00', '') + ' ET';
}
function fmtDuration(s) { const m = Math.floor(s / 60); return m ? `${m}m ${s % 60}s` : `${s}s`; }

function showHome() {
  const st = S.quizStatus();
  const live = st.open || PREVIEW === 'sunday';
  const doneLive = live && store.get('sunday:' + (PREVIEW === 'sunday' ? 'preview' : st.liveKey), null)?.done;
  const countdown = h('span', {}, fmtCountdown(st.opensAt - Date.now()));
  const stats = store.get('stats', { answered: 0, correct: 0, best: 0 });

  const sunday = h('button', { class: 'quiz-card' + (live ? ' live' : ''), onclick: () => go(live ? 'sunday' : 'board') },
    dieSVG(live ? 6 : 1, 'die big'),
    h('div', {},
      h('div', { class: 'quiz-kicker' }, live ? (doneLive ? 'YOU PLAYED THIS WEEK' : '● LIVE NOW') : 'SUNDAY POP QUIZ'),
      h('div', { class: 'quiz-title' }, live ? (doneLive ? 'See the leaderboard' : 'Sunday Pop Quiz') : 'Next quiz in ', live ? null : countdown),
      h('div', { class: 'quiz-sub' }, live
        ? (st.closesAt ? `15 questions · closes ${fmtWhen(st.closesAt)}` : '15 questions · preview mode')
        : `Opens ${fmtWhen(st.opensAt)} · tap for last week's scores`)));

  const grid = h('div', { class: 'grid' }, CATS.map(c =>
    h('button', { class: 'cat', onclick: () => go(c.kind === 'elements' ? 'ptable' : 'play/' + c.id) }, h('span', { class: 'cat-icon' }, c.icon), h('span', {}, c.name))));

  const roll = h('button', { class: 'roll', onclick: () => {
    roll.classList.add('rolling');
    setTimeout(() => go('play/random'), 650);
  } }, dieSVG(5, 'die'), dieSVG(3, 'die'), h('span', {}, 'Roll the Dice', h('small', {}, 'Random mix of everything')));

  mount(
    h('header', { class: 'hero' },
      h('h1', { class: 'logo' }, "Can't Get Enough"),
      h('p', { class: 'tagline' }, 'Bad Company Trivia Training'),
      isRecipient() ? h('p', { class: 'hello' }, `Welcome back, ${GIFT.recipient}.`) : null),
    sunday,
    h('button', { class: 'brief-card', onclick: () => go('briefing') },
      h('span', { class: 'cat-icon' }, '📰'),
      h('span', {}, h('strong', {}, 'Weekly Briefing'), h('small', {}, 'Top 10 stories of the week, out every Sunday'))),
    roll,
    h('h3', { class: 'section-h' }, 'Pick a category'),
    grid,
    stats.answered ? h('div', { class: 'stats' },
      h('div', {}, h('strong', {}, stats.answered), h('small', {}, 'answered')),
      h('div', {}, h('strong', {}, Math.round((stats.correct / stats.answered) * 100) + '%'), h('small', {}, 'correct')),
      h('div', {}, h('strong', {}, stats.best), h('small', {}, 'best streak'))) : null,
    h('footer', { class: 'foot' },
      h('a', { href: '#about' }, 'Add to Home Screen & credits')),
  );
  if (!live) tick = setInterval(() => { countdown.textContent = fmtCountdown(st.opensAt - Date.now()); if (S.quizStatus().open) showHome(); }, 30000);
}

function showAbout() {
  mount(h('header', { class: 'bar' },
    h('button', { class: 'icon-btn', 'aria-label': 'Home', onclick: () => go('') }, '✕'),
    h('div', { class: 'bar-title' }, 'About'), h('div')),
  h('section', { class: 'about' },
    h('h3', {}, 'Put it on your iPhone home screen'),
    h('ol', {},
      h('li', {}, 'Open this page in Safari.'),
      h('li', {}, 'Tap the Share button (the square with an arrow).'),
      h('li', {}, 'Scroll down and tap “Add to Home Screen”, then “Add”.')),
    h('h3', {}, 'How it works'),
    h('p', {}, 'Practice any category as long as you like. Every Sunday at 6 PM Eastern a 15-question Pop Quiz opens (12 random, 3 from This Monday in History). Everyone gets the same questions, and it closes Monday at 7 PM.'),
    h('h3', {}, 'Credits'),
    h('p', { class: 'muted' }, 'Questions from the Open Trivia Database (opentdb.com, CC BY-SA 4.0) plus hand-written ones. On This Day, the Weekly Briefing and element summaries come from Wikipedia (CC BY-SA). Element data from the open Periodic-Table-JSON and PubChem-based datasets. Song previews are provided courtesy of Apple Music. Not affiliated with the band Bad Company.'),
    leaderboardEnabled() ? h('h3', {}, 'Found a problem?') : null,
    leaderboardEnabled() ? h('p', { class: 'muted' }, 'Spot a wrong answer? Tap \u201c⚑ Report a problem\u201d under any question. For anything else:') : null,
    leaderboardEnabled() ? h('button', { class: 'btn', onclick: () => reportSheet() }, 'Report a bug') : null,
    h('button', { class: 'btn ghost', onclick: () => { if (confirm('Reset your stats and seen-question history on this phone?')) { Object.keys(localStorage).filter(k => k.startsWith('cge:seen') || k === 'cge:stats').forEach(k => localStorage.removeItem(k)); go(''); } } }, 'Reset my stats')));
}

// ============================================================
//  Christmas greeting (only for the recipient's special link)
// ============================================================
function maybeGreet() {
  if (!(PREVIEW === 'greeting' || (isRecipient() && !store.get('greeted', false)))) return;
  const flakes = h('div', { class: 'snow', 'aria-hidden': 'true' },
    Array.from({ length: 28 }, (_, i) => h('i', { style: `left:${(i * 37) % 100}%;animation-delay:${(i * 0.37) % 6}s;animation-duration:${6 + (i % 5)}s` }, '❄')));
  const close = () => { if (PREVIEW !== 'greeting') store.set('greeted', true); overlay.remove(); };
  const overlay = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true' }, flakes,
    h('div', { class: 'gift' },
      h('div', { class: 'gift-dice' }, dieSVG(1, 'die big'), dieSVG(2, 'die big')),
      h('h2', {}, `Merry Christmas, ${GIFT.recipient}!`),
      GIFT.message.map(p => h('p', {}, p)),
      GIFT.from ? h('p', { class: 'from' }, GIFT.from) : null,
      h('button', { class: 'btn', onclick: close }, "Let's play")));
  document.body.append(overlay);
}

// ============================================================
//  Router
// ============================================================
function go(route) {
  if (location.hash.replace(/^#/, '') === route) route_();
  else location.hash = route ? '#' + route : '';
}
function route_() {
  const r = location.hash.replace(/^#/, '');
  if (r.startsWith('play/')) return startPlay(r.slice(5));
  if (r === 'sunday') return showSunday();
  if (r === 'briefing') return showBriefing();
  if (r === 'board') return showBoardPage();
  if (r === 'about') return showAbout();
  if (r === 'ptable') return showTable();
  showHome();
}
window.addEventListener('hashchange', route_);

(async function init() {
  if (PREVIEW === 'sunday') localStorage.removeItem('cge:sunday:preview');
  try { await loadData(); } catch {
    fill(app, h('p', { class: 'error' }, "Couldn't load the app. Check your connection and reload."));
    return;
  }
  route_();
  maybeGreet();
})();
