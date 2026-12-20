// Runs every Sunday on GitHub (see .github/workflows/deploy.yml).
// Writes site/data/weekly.json with this week's Pop Quiz and Weekly Briefing,
// so every player gets exactly the same questions.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as S from '../site/js/shared.js';
import { parseDay, pickTop } from './briefing.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'site', 'data');
const UA = 'CantGetEnoughTrivia/1.0 (hobby trivia app; GitHub Actions)';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJSON(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA } });
      if (r.ok) return await r.json();
      console.warn(`HTTP ${r.status} for ${url}`);
    } catch (e) { console.warn(`Fetch failed for ${url}: ${e.message}`); }
    await sleep(3000 * (i + 1));
  }
  throw new Error('Gave up on ' + url);
}
const readData = async n => JSON.parse(await readFile(path.join(dataDir, n + '.json'), 'utf8'));

// Too niche for a mixed crowd on a Sunday night.
const SUNDAY_SKIP = ['Entertainment: Video Games', 'Entertainment: Comics', 'Entertainment: Board Games'];
async function openTriviaQuestions(rng) {
  try {
    // Bar-trivia level: easy and medium only (Open Trivia DB allows one request per 5 seconds).
    const out = [];
    for (const level of ['easy', 'medium']) {
      if (out.length) await sleep(5500);
      const r = await getJSON(`https://opentdb.com/api.php?amount=15&type=multiple&difficulty=${level}&encode=url3986`);
      if (r.response_code !== 0) throw new Error('response_code ' + r.response_code);
      out.push(...S.normalizeOTDB(r.results, rng, SUNDAY_SKIP));
    }
    return S.shuffle(out, rng);
  } catch (e) {
    console.warn('Open Trivia DB unavailable, using built-in questions:', e.message);
    return [];
  }
}
async function onThisDay(key) {
  const [, m, d] = key.split('-');
  try {
    const j = await getJSON(`https://en.wikipedia.org/api/rest_v1/feed/onthisday/all/${m}/${d}`);
    // "selected" are Wikipedia's hand-picked notable events for the date: best for trivia.
    const sel = (j.selected || []).map(e => ({ text: e.text, year: e.year }));
    return sel.length >= 6 ? sel : [...sel, ...(j.events || []).map(e => ({ text: e.text, year: e.year }))];
  } catch (e) {
    console.warn('On This Day unavailable, using built-in history:', e.message);
    return [];
  }
}
async function briefing(key) {
  const days = Array.from({ length: 7 }, (_, i) => S.addDays(key, i - 7)); // previous Sunday..Saturday
  const all = [];
  for (const day of days) {
    const [y, m, d] = day.split('-').map(Number);
    const title = `Portal:Current events/${y} ${S.MONTHS[m - 1]} ${d}`;
    try {
      const j = await getJSON(`https://en.wikipedia.org/w/api.php?action=parse&format=json&formatversion=2&prop=wikitext&page=${encodeURIComponent(title)}`);
      const text = j.parse?.wikitext;
      if (text) all.push(...parseDay(text, day));
    } catch (e) { console.warn('Skipping', title, e.message); }
  }
  console.log(`Parsed ${all.length} news items across ${days.length} days`);
  return { from: days[0], to: days[days.length - 1], items: pickTop(all, 10) };
}

// ---------- Apple Music Top 100 (for Name That Tune) ----------
const CHART_URL = 'https://rss.marketingtools.apple.com/api/v2/us/music/most-played/100/songs.json';
const SKIP_GENRES = /hip-hop|rap|r&b|soul|holiday|christmas|children/i;
function chartGroup(genres) {
  const g = genres.filter(x => x !== 'Music')[0] || '';
  if (/country/i.test(g)) return 'country';
  if (/rock|alternative|metal|indie|singer/i.test(g)) return 'modern-rock';
  return 'pop';
}
const normKey = (a, t) => (a + '|' + t.replace(/\(.*?\)|\[.*?\]/g, '')).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9|]/g, '');
const HOLIDAY_RE = /christmas|xmas|santa|rudolph|reindeer|sleigh|jingle|mistletoe|snow|holiday|noel|navidad|feliz|merry|winter wonderland|silent night|let it snow|new year/i;

async function charts() {
  const out = path.join(dataDir, 'charts.json');
  try {
    const j = await getJSON(CHART_URL);
    const own = new Set((await readData('songs')).map(s => normKey(s.a, s.t)));
    const songs = [];
    for (const r of j.feed?.results || []) {
      const genres = (r.genres || []).map(g => g.name);
      if (r.contentAdvisoryRating && /expli/i.test(r.contentAdvisoryRating)) continue; // keep clips clean
      if (genres.some(g => SKIP_GENRES.test(g))) continue;
      // Apple files most holiday songs under Pop or Rock, so check titles too.
      if (HOLIDAY_RE.test(r.name)) continue;
      // Old catalog songs that chart again in December are seasonal; keep only recent releases.
      const yr = +(r.releaseDate || '').slice(0, 4);
      if (yr && yr < new Date().getFullYear() - 3) continue;
      const song = { a: r.artistName, t: r.name, y: +(r.releaseDate || '').slice(0, 4) || new Date().getFullYear(), g: chartGroup(genres), chart: true };
      if (!own.has(normKey(song.a, song.t))) songs.push(song);
    }
    await writeFile(out, JSON.stringify({ updated: new Date().toISOString(), songs }, null, 1) + '\n');
    console.log(`Saved ${songs.length} chart songs for Name That Tune.`);
  } catch (e) {
    console.warn('Apple chart unavailable, keeping last week\'s:', e.message);
  }
}

async function main() {
  await charts();
  const key = process.env.WEEK_KEY || S.targetQuizKey();
  const out = path.join(dataDir, 'weekly.json');
  let existing = null;
  try { existing = JSON.parse(await readFile(out, 'utf8')); } catch { /* first run */ }
  if (existing?.weekKey === key && existing.quiz?.length && !process.env.FORCE) {
    console.log(`weekly.json already built for ${key}; nothing to do (set FORCE=1 to rebuild).`);
    return;
  }
  console.log('Building Pop Quiz and Briefing for Sunday', key);
  const rng = S.seededRng('otdb-' + key);
  const [countries, maryland, food, classics, elements] = await Promise.all(
    ['countries', 'maryland', 'food', 'classics', 'elements'].map(readData));
  const [otdb, otdEvents, brief] = await Promise.all([openTriviaQuestions(rng), onThisDay(S.addDays(key, 1)), briefing(key)]);
  const quiz = S.assembleSundayQuiz(key, { otdb, countries, maryland, food, classics, elements, otdEvents });
  const weekly = { weekKey: key, generatedAt: new Date().toISOString(), quiz, briefing: brief };
  await writeFile(out, JSON.stringify(weekly, null, 1) + '\n');
  console.log(`Wrote ${quiz.length} questions and ${brief.items.length} briefing stories.`);
}
main().catch(e => { console.error(e); process.exit(1); });
