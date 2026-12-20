// Live question sources, used in the browser.
import { normalizeOTDB, otdQuestion, birthQuestion, makeQ, shuffle, hashStr } from './shared.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url, timeout = 10000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

// ---------- Open Trivia Database (opentdb.com): free, no key, ~5k questions ----------
// It allows one request per 5 seconds per device, and a "session token" that stops
// it from repeating questions this device has already seen.
const OTDB = 'https://opentdb.com';
let lastOTDB = 0;
async function otdbToken(reset = false) {
  let t = localStorage.getItem('otdbToken');
  if (t && reset) {
    try { await getJSON(`${OTDB}/api_token.php?command=reset&token=${t}`); return t; } catch { t = null; }
  }
  if (!t) {
    const r = await getJSON(`${OTDB}/api_token.php?command=request`);
    t = r.token; localStorage.setItem('otdbToken', t);
  }
  return t;
}
export async function fetchOTDB(catIds, amount = 10) {
  const cat = catIds && catIds.length ? catIds[Math.floor(Math.random() * catIds.length)] : null;
  let token = await otdbToken().catch(() => null);
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = lastOTDB + 5200 - Date.now();
    if (wait > 0) await sleep(wait);
    lastOTDB = Date.now();
    const url = `${OTDB}/api.php?amount=${amount}&type=multiple&encode=url3986`
      + (cat ? `&category=${cat}` : '') + (token ? `&token=${token}` : '');
    const r = await getJSON(url);
    switch (r.response_code) {
      case 0: return normalizeOTDB(r.results);
      case 1: amount = Math.max(1, Math.floor(amount / 2)); break; // not enough left: ask for fewer
      case 3: localStorage.removeItem('otdbToken'); token = await otdbToken().catch(() => null); break;
      case 4: token = await otdbToken(true).catch(() => null); break; // seen everything: start over
      case 5: break; // rate limited: loop waits and retries
      default: throw new Error('Open Trivia DB error ' + r.response_code);
    }
  }
  throw new Error('Open Trivia DB unavailable');
}

// ---------- Wikipedia "On this day" ----------
const otdCache = new Map();
export async function fetchOnThisDay(dateKey) {
  const [, m, d] = dateKey.split('-');
  const key = `${m}/${d}`;
  if (!otdCache.has(key)) {
    otdCache.set(key, getJSON(`https://en.wikipedia.org/api/rest_v1/feed/onthisday/all/${key}`)
      .then(j => ({
        events: [...(j.selected || []), ...(j.events || [])].map(e => ({ text: e.text, year: e.year })),
        births: (j.births || []).map(e => ({ text: e.text, year: e.year })),
      }))
      .catch(err => { otdCache.delete(key); throw err; }));
  }
  return otdCache.get(key);
}
const otdUsed = new Set();
export async function onThisDayBatch(dateKey, n = 8) {
  const { events, births } = await fetchOnThisDay(dateKey);
  const out = [];
  let guard = 0;
  while (out.length < n && guard++ < n * 6) {
    const q = Math.random() < 0.75 ? otdQuestion(events, dateKey, Math.random, otdUsed)
      : birthQuestion(births, dateKey, Math.random, otdUsed);
    if (q) out.push(q);
  }
  if (!out.length) { otdUsed.clear(); }
  return out;
}

// ---------- Name That Tune: Apple's free 30-second previews ----------
// Uses the iTunes Search API via JSONP (works from any website without a key).
let jsonpN = 0;
function jsonp(url, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const cb = '__jp' + (++jsonpN) + '_' + Date.now();
    const s = document.createElement('script');
    const timer = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, timeout);
    function cleanup() { clearTimeout(timer); delete window[cb]; s.remove(); }
    window[cb] = data => { cleanup(); resolve(data); };
    s.onerror = () => { cleanup(); reject(new Error('jsonp failed')); };
    s.src = url + (url.includes('?') ? '&' : '?') + 'callback=' + cb;
    document.head.appendChild(s);
  });
}
const norm = s => String(s).toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
export const songLabel = s => `${s.t.replace(/\s*\((feat|with|from)\b.*?\)|\s*\[.*?\]/gi, '')} · ${s.a}`;
export async function findPreview(song) {
  const term = encodeURIComponent(`${song.a} ${song.t.replace(/\(feat\..*?\)/i, '')}`);
  const r = await jsonp(`https://itunes.apple.com/search?term=${term}&entity=song&limit=15&country=US`);
  const results = (r.results || []).filter(x => x.previewUrl);
  const a = norm(song.a), t = norm(song.t).slice(0, 12);
  // Artist must match too, or we might play a cover or karaoke version.
  const best = results.find(x => norm(x.artistName).includes(a.slice(0, 8)) && norm(x.trackName).startsWith(t)) || null;
  if (!best) throw new Error('no preview');
  return { previewUrl: best.previewUrl, artwork: (best.artworkUrl100 || '').replace('100x100', '300x300'),
    trackUrl: best.trackViewUrl };
}
// Wrong answers that sound like the right one:
//  - one other song by the same artist, when the list has one (so knowing the band isn't enough)
//  - the rest from artists in the same style ("g" in songs.json), closest in era
export function tuneQuestion(song, all) {
  const wrong = [];
  const add = s => { const l = songLabel(s); if (!wrong.includes(l) && l !== songLabel(song)) wrong.push(l); };
  const sameArtist = shuffle(all.filter(s => s.a === song.a && s !== song));
  if (sameArtist.length) add(sameArtist[0]);
  const usedArtists = new Set([song.a]);
  const sameStyle = shuffle(all.filter(s => s.g === song.g && s.a !== song.a))
    .sort((x, y) => Math.abs(x.y - song.y) - Math.abs(y.y - song.y));
  // Take from the 8 nearest in era (shuffled), one song per artist.
  for (const s of shuffle(sameStyle.slice(0, 8)).concat(sameStyle.slice(8))) {
    if (wrong.length >= 3) break;
    if (!usedArtists.has(s.a)) { usedArtists.add(s.a); add(s); }
  }
  for (const s of shuffle(all)) { if (wrong.length >= 3) break; if (!usedArtists.has(s.a)) { usedArtists.add(s.a); add(s); } }
  return makeQ('Name That Tune', 'Name that tune!', songLabel(song), wrong, Math.random,
    { song, id: 'tune' + hashStr(song.a + song.t).toString(36),
      note: song.chart ? "Current hit: it's on Apple Music's Top 100 this week." : undefined });
}
