// Logic shared by the app (browser) and the weekly GitHub job (Node).
// Keep this file free of browser-only or Node-only APIs.

export const TZ = 'America/New_York';
export const QUIZ_OPEN_HOUR = 18;   // Sunday 6 PM Eastern
export const QUIZ_CLOSE_HOUR = 19;  // Monday 7 PM Eastern
export const QUIZ_RANDOM_COUNT = 12;
export const QUIZ_HISTORY_COUNT = 3;

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

// ---------- Eastern-time helpers ----------
export function etParts(date = new Date()) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(date).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, min: +p.minute, wd: WD.indexOf(p.weekday) };
}
export const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
export function todayET(now = new Date()) { const p = etParts(now); return ymd(p.y, p.m, p.d); }
// The real instant for a wall-clock hour in Eastern time on a given date.
export function etToDate(key, hour) {
  const [y, m, d] = key.split('-').map(Number);
  let t = Date.UTC(y, m - 1, d, hour + 5);
  for (let i = 0; i < 2; i++) {
    const p = etParts(new Date(t));
    const diff = (Date.UTC(y, m - 1, d, hour) - Date.UTC(p.y, p.m - 1, p.d, p.h)) / 3600000;
    if (!diff) break;
    t += diff * 3600000;
  }
  return new Date(t);
}
// The Monday of the next trivia night: today if it's Monday (until 11:59 PM
// Eastern), otherwise the coming Monday. Starting Tuesday it moves ahead a week.
export function triviaMonday(today = todayET()) {
  const [y, m, d] = today.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday, 1 = Monday
  return addDays(today, (8 - dow) % 7);
}
export function prettyDate(key) {
  const [, m, d] = key.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

// Where are we in the weekly cycle?
//  open:     is the Sunday pop quiz live right now?
//  liveKey:  the Sunday (YYYY-MM-DD) of the live quiz
//  nextKey:  the Sunday of the next quiz to open (when not open)
//  lastKey:  the most recent Sunday whose quiz has opened
export function quizStatus(now = new Date()) {
  const p = etParts(now);
  const today = ymd(p.y, p.m, p.d);
  const open = (p.wd === 0 && p.h >= QUIZ_OPEN_HOUR) || (p.wd === 1 && p.h < QUIZ_CLOSE_HOUR);
  const liveKey = open ? (p.wd === 0 ? today : addDays(today, -1)) : null;
  const nextKey = (p.wd === 0 && p.h < QUIZ_OPEN_HOUR) ? today : addDays(today, 7 - p.wd);
  const lastKey = (p.wd === 0 && p.h >= QUIZ_OPEN_HOUR) ? today
    : addDays(today, p.wd === 0 ? -7 : -p.wd);
  return {
    open, liveKey, nextKey: open ? addDays(liveKey, 7) : nextKey, lastKey,
    opensAt: etToDate(open ? addDays(liveKey, 7) : nextKey, QUIZ_OPEN_HOUR),
    closesAt: open ? etToDate(addDays(liveKey, 1), QUIZ_CLOSE_HOUR) : null,
  };
}
// The Sunday a quiz built right now should be for (used by the weekly job).
export function targetQuizKey(now = new Date()) {
  const s = quizStatus(now);
  return s.open ? s.liveKey : s.nextKey;
}

// ---------- Seeded randomness (same seed => same quiz for everyone) ----------
export function hashStr(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0) * 4294967296 + (h1 >>> 0);
}
export function seededRng(seed) {
  let a = hashStr(String(seed)) >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export const pick = (arr, rng = Math.random) => arr[Math.floor(rng() * arr.length)];
function pickDistinct(pool, n, exclude, rng) {
  const out = [];
  for (const x of shuffle(pool, rng)) {
    if (out.length >= n) break;
    if (!exclude.includes(x) && !out.includes(x)) out.push(x);
  }
  return out;
}

// ---------- Question objects ----------
// { id, cat, q, answer, options[4], big?, note? }
export function makeQ(cat, q, answer, wrong, rng = Math.random, extra = {}) {
  return { id: 'q' + hashStr(cat + '|' + q + '|' + answer).toString(36), cat, q, answer,
    options: shuffle([answer, ...wrong.slice(0, 3)], rng), ...extra };
}
// Bank rows look like ["question", "right answer", "wrong 1", "wrong 2", "wrong 3"]
export const bankQ = (cat, row, rng) => makeQ(cat, row[0], row[1], row.slice(2), rng);

export function flagEmoji(code) {
  return String.fromCodePoint(...code.toUpperCase().split('').map(c => 0x1F1E6 + c.charCodeAt(0) - 65));
}
// countries rows: [ISO2, name, capital|null, region]
export function flagQ(countries, rng = Math.random) {
  const c = pick(countries, rng);
  const sameRegion = countries.filter(x => x[3] === c[3] && x !== c);
  const pool = sameRegion.length >= 3 ? sameRegion : countries.filter(x => x !== c);
  const wrong = pickDistinct(pool, 3, [c], rng);
  if (rng() < 0.7) {
    return makeQ('World Flags', "Which country's flag is this?", c[1], wrong.map(x => x[1]), rng,
      { big: flagEmoji(c[0]) });
  }
  return makeQ('World Flags', `Which of these is the flag of ${c[1]}?`, flagEmoji(c[0]),
    wrong.map(x => flagEmoji(x[0])), rng, { flagOptions: true });
}
export function capitalQ(countries, rng = Math.random) {
  const withCap = countries.filter(x => x[2]);
  const c = pick(withCap, rng);
  const pool = withCap.filter(x => x[3] === c[3] && x !== c);
  const wrong = pickDistinct(pool.length >= 3 ? pool : withCap.filter(x => x !== c), 3, [c], rng);
  if (rng() < 0.75) {
    return makeQ('Geography', `What is the capital of ${c[1]}?`, c[2], wrong.map(x => x[2]), rng);
  }
  return makeQ('Geography', `${c[2]} is the capital of which country?`, c[1], wrong.map(x => x[1]), rng);
}

// ---------- "On This Day" questions from Wikipedia's feed ----------
// events: [{ text, year }]  births: [{ text, year }]
// Steer away from deaths and disasters when lighter options exist.
const GRIM = /\b(kill|killed|killing|dead|death|deaths|died|murder|murdered|massacre|crash|crashed|disappeared|body|bodies|bomb|bombing|shooting|shot|executed|execution|genocide|terrorist|suicide|abducted|raped?)\b/i;
const cleanEvt = s => String(s || '').replace(/\s+/g, ' ').trim();
export function otdQuestion(events, dateKey, rng = Math.random, used = new Set()) {
  const day = prettyDate(dateKey);
  const evs = events.filter(e => e && e.text && Number.isFinite(+e.year) && +e.year > 0)
    .map(e => ({ text: cleanEvt(e.text), year: +e.year }));
  const fresh = evs.filter(e => !used.has(e.text));
  if (fresh.length < 1 || evs.length < 4) return null;
  // Prefer events from 1700 on: more recognisable at a bar trivia night.
  const modern = fresh.filter(e => e.year >= 1700);
  const base = modern.length ? modern : fresh;
  const pleasant = base.filter(e => !GRIM.test(e.text));
  const e = pick(pleasant.length ? pleasant : base, rng);
  used.add(e.text);
  const others = evs.filter(x => x.year !== e.year && x.text !== e.text);
  const fresh3 = others.filter(x => x.text.length <= 120 && !GRIM.test(x.text) && !used.has(x.text));
  if (rng() < 0.5 && e.text.length <= 120 && fresh3.length >= 3) {
    const wrong = pickDistinct(fresh3, 3, [], rng).map(x => x.text);
    wrong.forEach(t => used.add(t)); // don't reuse these events in later questions
    return makeQ('This Monday in History', `Which of these happened on ${day}, ${e.year}?`, e.text, wrong, rng,
      { note: 'Every option happened on this date, in different years.' });
  }
  if (e.text.includes(String(e.year))) return null;
  const years = new Set([e.year]);
  const spread = Math.max(6, Math.round((new Date().getFullYear() - e.year) / 6));
  let guard = 0;
  while (years.size < 4 && guard++ < 50) {
    const off = Math.round((rng() * 2 - 1) * spread);
    const y = e.year + off;
    if (off !== 0 && y > 0 && y <= new Date().getFullYear()) years.add(y);
  }
  if (years.size < 4) return null;
  const wrong = [...years].filter(y => y !== e.year).map(String);
  return makeQ('This Monday in History', `On ${day}: ${e.text}\n\nIn what year did this happen?`, String(e.year), wrong, rng);
}
export function birthQuestion(births, dateKey, rng = Math.random, used = new Set()) {
  const day = prettyDate(dateKey);
  const people = births.filter(b => b && b.text && +b.year >= 1800).map(b => {
    const [name, ...rest] = cleanEvt(b.text).split(',');
    return { name: name.trim(), what: rest.join(',').replace(/\(.*?\)/g, '').trim(), year: +b.year };
  }).filter(p => p.name && p.what && p.name.length < 40);
  const fresh = people.filter(p => !used.has(p.name));
  if (!fresh.length || people.length < 4) return null;
  const p = pick(fresh, rng);
  used.add(p.name);
  const wrong = pickDistinct(people.filter(x => x.name !== p.name), 3, [], rng).map(x => x.name);
  return makeQ('This Monday in History', `Born on ${day}, ${p.year}: which ${p.what} is it?`, p.name, wrong, rng,
    { note: 'Every option was born on this date, in a different year.' });
}

// ---------- The Sunday pop quiz ----------
// data: { otdb: [question objects], countries, maryland, food, classics: {cat: rows}, otdEvents: [] }
// Walk a fixed shuffled order, one row per week, so a question can't repeat
// until the whole bank has been used (102 weeks for Maryland, 82 for food).
function weeklyRow(rows, name, weekKey) {
  const order = shuffle(rows.map((_, i) => i), seededRng('order-' + name));
  const week = Math.round((Date.parse(weekKey) - Date.parse('2026-12-20')) / (7 * 864e5));
  return rows[order[((week % rows.length) + rows.length) % rows.length]];
}
export function assembleSundayQuiz(weekKey, data) {
  const rng = seededRng('sunday-' + weekKey);
  const seen = new Set();
  const take = (q) => { if (q && !seen.has(q.id)) { seen.add(q.id); return q; } return null; };
  const randoms = [];
  for (const q of (data.otdb || [])) {
    if (randoms.length >= 8) break;
    if (take(q)) randoms.push(q);
  }
  // Fill any shortfall from the built-in classic questions (deterministic).
  const classicRows = Object.entries(data.classics || {})
    .filter(([cat]) => cat !== 'History')
    .flatMap(([cat, rows]) => rows.map(r => [cat, r]));
  for (const [cat, row] of shuffle(classicRows, rng)) {
    if (randoms.length >= 8) break;
    const q = take(bankQ(cat, row, rng)); if (q) randoms.push(q);
  }
  randoms.push(flagQ(data.countries, rng));
  if (data.elements?.length) randoms.push(elementQ(data.elements, rng));
  randoms.push(bankQ('Maryland & Local', weeklyRow(data.maryland, 'maryland', weekKey), rng));
  randoms.push(bankQ('Food & Drink', weeklyRow(data.food, 'food', weekKey), rng));

  const history = [];
  const used = new Set();
  const events = data.otdEvents || [];
  let guard = 0;
  while (history.length < QUIZ_HISTORY_COUNT && events.length >= 4 && guard++ < 40) {
    const q = take(otdQuestion(events, addDays(weekKey, 1), rng, used)); // trivia is Monday
    if (q) history.push(q);
  }
  for (const row of shuffle((data.classics && data.classics.History) || [], rng)) {
    if (history.length >= QUIZ_HISTORY_COUNT) break;
    const q = take(bankQ('History', row, rng)); if (q) history.push(q);
  }
  return shuffle([...randoms.slice(0, QUIZ_RANDOM_COUNT), ...history], rng);
}

// ---------- Open Trivia DB ----------
export const OTDB_CATS = {
  9: 'General Knowledge', 10: 'Literature', 11: 'Movies', 12: 'Music Trivia', 14: 'Television',
  15: 'Pop Culture', 17: 'Science', 18: 'Science', 19: 'Science', 20: 'Art & Mythology',
  21: 'Sports', 22: 'Geography', 23: 'History', 25: 'Art & Mythology', 26: 'Pop Culture', 32: 'Pop Culture',
  27: 'Animals & Nature', 28: 'General Knowledge',
};
const OTDB_NAME_TO_CAT = {
  'General Knowledge': 'General Knowledge', 'Entertainment: Books': 'Literature',
  'Entertainment: Film': 'Movies', 'Entertainment: Music': 'Music Trivia',
  'Entertainment: Television': 'Television', 'Entertainment: Video Games': 'Pop Culture',
  'Entertainment: Board Games': 'Pop Culture', 'Entertainment: Comics': 'Pop Culture',
  'Entertainment: Japanese Anime & Manga': 'Pop Culture', 'Entertainment: Cartoon & Animations': 'Pop Culture',
  'Entertainment: Musicals & Theatres': 'Pop Culture', 'Science & Nature': 'Science',
  'Science: Computers': 'Science', 'Science: Mathematics': 'Science', 'Science: Gadgets': 'Science',
  'Mythology': 'Art & Mythology', 'Art': 'Art & Mythology', 'Sports': 'Sports',
  'Geography': 'Geography', 'History': 'History', 'Politics': 'History',
  'Celebrities': 'Pop Culture', 'Animals': 'Animals & Nature', 'Vehicles': 'General Knowledge',
};
const dec = s => { try { return decodeURIComponent(s); } catch { return s; } };
// Turn Open Trivia DB results (encode=url3986) into our question objects.
// Anime/manga questions are too niche for bar trivia, so they're always skipped.
const ALWAYS_SKIP = ['Entertainment: Japanese Anime & Manga'];
export function normalizeOTDB(results, rng = Math.random, skip = []) {
  const drop = new Set([...ALWAYS_SKIP, ...skip]);
  return (results || []).filter(r => r.type === 'multiple' && r.incorrect_answers?.length >= 3
    && !drop.has(dec(r.category))).map(r => {
    const cat = OTDB_NAME_TO_CAT[dec(r.category)] || 'General Knowledge';
    return makeQ(cat, dec(r.question), dec(r.correct_answer), r.incorrect_answers.map(dec), rng);
  });
}

// ----- Periodic Table questions -----
// elements rows: {n, s, name, mass, c (category), fact, ...}
export const ELEMENT_CATS = {
  alkali: 'alkali metal', alkaline: 'alkaline earth metal', transition: 'transition metal', post: 'post-transition metal',
  metalloid: 'metalloid', nonmetal: 'nonmetal', halogen: 'halogen', noble: 'noble gas',
  lanthanide: 'lanthanide', actinide: 'actinide', unknown: 'superheavy (properties unknown)',
};
// Elements that come up at bar trivia; the rest still appear, just less often.
const FAMOUS = new Set([...Array.from({ length: 56 }, (_, i) => i + 1), 74, 78, 79, 80, 82, 83, 86, 88, 92, 94]);
export function elementQ(els, rng = Math.random) {
  const famous = els.filter(e => FAMOUS.has(e.n));
  const e = rng() < 0.85 ? pick(famous, rng) : pick(els, rng);
  const near = els.filter(x => x !== e && Math.abs(x.n - e.n) <= 20);
  const pool = near.length >= 3 ? near : els.filter(x => x !== e);
  const wrong = (rows) => pickDistinct(rows.length >= 3 ? rows : pool, 3, [e], rng);
  const cat = 'Periodic Table';
  const r = rng();
  const stem = e.name.toLowerCase().slice(0, 5);
  if (r < 0.3) {
    // Symbol -> name; prefer names starting with the same letter as the symbol
    const alike = els.filter(x => x !== e && x.name[0] === e.s[0]);
    return makeQ(cat, `Which element has the symbol ${e.s}?`, e.name, wrong(alike).map(x => x.name), rng, { elementN: e.n });
  }
  if (r < 0.55) {
    // Name -> symbol; prefer symbols sharing the first letter
    const alike = els.filter(x => x !== e && x.s[0] === e.s[0] || x.s[0] === e.name[0]).filter(x => x !== e);
    return makeQ(cat, `What is the chemical symbol for ${e.name}?`, e.s, wrong(alike).map(x => x.s), rng, { elementN: e.n });
  }
  if (r < 0.85 && !e.fact.toLowerCase().includes(stem)) {
    const sameCat = els.filter(x => x !== e && x.c === e.c);
    return makeQ(cat, `Which element is this?\n\n${e.fact}`, e.name, wrong(near.length ? near : sameCat).map(x => x.name), rng, { elementN: e.n });
  }
  if (r < 0.93) {
    return makeQ(cat, `Which element has atomic number ${e.n}?`, e.name, wrong(near).map(x => x.name), rng, { elementN: e.n });
  }
  // "Which of these is a noble gas?"
  const others = els.filter(x => x.c !== e.c && x.c !== 'unknown');
  return makeQ(cat, `Which of these is a ${ELEMENT_CATS[e.c]}?`, e.name, pickDistinct(others, 3, [e], rng).map(x => x.name), rng, { elementN: e.n });
}

// ----- State capitals -----
// states rows: [name, abbr, capital, largestCity, nickname, year, region, fact]
export function stateQ(states, rng = Math.random) {
  const s = pick(states, rng);
  const near = states.filter(x => x !== s && x[6] === s[6]);
  const others = n => pickDistinct(near.length >= n ? near : states.filter(x => x !== s), n, [s], rng);
  if (rng() < 0.7) {
    // The classic trap: offer the state's biggest city when it isn't the capital.
    const trap = s[3] !== s[2] ? [s[3]] : [];
    const wrong = [...trap, ...others(3).map(x => x[2]).filter(c => c !== s[3])].slice(0, 3);
    return makeQ('State Capitals', `What is the capital of ${s[0]}?`, s[2], wrong, rng);
  }
  return makeQ('State Capitals', `${s[2]} is the capital of which state?`, s[0], others(3).map(x => x[0]), rng);
}

// ----- Season standings -----
// Sundays (quiz weeks) of a calendar-year season, up to and including lastKey.
export function seasonWeeks(year, lastKey) {
  let d = `${year}-01-01`;
  const [y, m, dd] = d.split('-').map(Number);
  d = addDays(d, (7 - new Date(Date.UTC(y, m - 1, dd)).getUTCDay()) % 7); // first Sunday
  const out = [];
  while (d.startsWith(String(year)) && d <= lastKey) { out.push(d); d = addDays(d, 7); }
  return out;
}
export const playerKey = name => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
// weeks: [{ week, rows: [{name, score, total, seconds}] }]. Total correct answers,
// ties broken by total time; a player's best entry counts if they posted twice in a week.
export function seasonStandings(weeks) {
  const players = new Map();
  for (const { week, rows } of weeks) {
    const best = new Map();
    for (const r of rows) {
      const k = playerKey(r.name);
      if (!k) continue;
      const b = best.get(k);
      if (!b || r.score > b.score || (r.score === b.score && r.seconds < b.seconds)) best.set(k, r);
    }
    for (const [k, r] of best) {
      const p = players.get(k) || { name: r.name.trim(), points: 0, seconds: 0, weeks: 0, best: 0, last: '' };
      p.points += r.score; p.seconds += r.seconds; p.weeks++; p.best = Math.max(p.best, r.score);
      if (week >= p.last) { p.last = week; p.name = r.name.trim(); } // show their latest spelling
      players.set(k, p);
    }
  }
  return [...players.values()].sort((a, b) => b.points - a.points || a.seconds - b.seconds || a.name.localeCompare(b.name));
}
