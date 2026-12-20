// Builds the Weekly Briefing from Wikipedia's "Portal:Current events" daily pages.
// Each day's page is a bulleted list grouped under headings like
// "Politics and elections" or "Arts and culture".

const SECTIONS = [
  [/armed conflict|attack/i, 'World', '🌍'],
  [/international relations/i, 'World', '🌍'],
  [/politic|election/i, 'Politics', '🏛️'],
  [/business|econom/i, 'Business', '💼'],
  [/science|technolog/i, 'Science & Tech', '🔬'],
  [/arts|culture|entertainment/i, 'Pop Culture', '🎬'],
  [/sport/i, 'Sports', '🏅'],
  [/disaster|accident/i, 'Disasters', '🌪️'],
  [/law|crime/i, 'Law & Crime', '⚖️'],
  [/health|environment/i, 'Health & Environment', '🩺'],
];
function sectionInfo(name) {
  for (const [re, cat, emoji] of SECTIONS) if (re.test(name)) return { category: cat, emoji };
  return { category: 'News', emoji: '📰' };
}

function stripTemplates(s) {
  let prev;
  do { prev = s; s = s.replace(/\{\{[^{}]*\}\}/g, ''); } while (s !== prev);
  return s;
}
export function cleanWikitext(s) {
  s = s.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>]*\/>/gi, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
  s = stripTemplates(s);
  s = s.replace(/\[https?:\/\/[^\s\]]+(?:\s+[^\]]*)?\]/g, '')         // external links (sources)
    .replace(/\[\[(?:File|Image):[^\]]*\]\]/gi, '')
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')                        // [[target|label]]
    .replace(/\[\[([^\]]*)\]\]/g, '$1')                                 // [[target]]
    .replace(/'{2,}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ').trim();
  return s;
}
function firstWikiTarget(s) {
  const m = s.match(/\[\[([^\]|#]+)/);
  return m ? m[1].trim() : null;
}
function firstSource(s) {
  const m = s.match(/\[(https?:\/\/[^\s\]]+)(?:\s+([^\]]*))?\]/);
  if (!m) return {};
  const name = (m[2] || '').replace(/'{2,}/g, '').replace(/[()]/g, '').trim();
  return { sourceUrl: m[1], sourceName: name || new URL(m[1]).hostname.replace(/^www\./, '') };
}
// Stories Americans at a Maryland trivia night are most likely to be asked about.
const US_RE = /\b(United States|U\.S\.|US|American|Americans|Congress|Senate|House of Representatives|Supreme Court|White House|President Trump|Trump|Pentagon|Federal Reserve|NASA|NFL|NBA|MLB|NHL|Hollywood|Grammy|Oscar|Emmy|Golden Globe|Taylor Swift|Apple|Google|Microsoft|Amazon|Meta|OpenAI|Tesla|Nvidia|Maryland|Baltimore|Washington, D\.C\.|New York|California|Texas|Florida)\b/;
const wikiUrl = t => t ? 'https://en.wikipedia.org/wiki/' + encodeURIComponent(t.replace(/ /g, '_')) : null;
const isStory = t => t.split(' ').length >= 7 && /[.!?]$/.test(t);

export function parseDay(wikitext, dateKey) {
  let body = wikitext;
  const s = body.indexOf('<!-- All news items below this line -->');
  const e = body.indexOf('<!-- All news items above this line -->');
  if (s >= 0) body = body.slice(s, e > s ? e : undefined);
  const items = [];
  let section = 'News';
  const stack = [];
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    const head = line.match(/^'''([^']+)'''\s*:?\s*$/) || line.match(/^;\s*(.+)$/) || line.match(/^==+\s*(.+?)\s*==+$/);
    if (head) { section = cleanWikitext(head[1]); stack.length = 0; continue; }
    const b = line.match(/^(\*+)\s*(.*)$/);
    if (!b) continue;
    const depth = b[1].length, content = b[2];
    const text = cleanWikitext(content);
    stack.length = depth - 1;
    stack[depth - 1] = { text, wiki: firstWikiTarget(content) };
    if (!isStory(text)) continue;
    const top = stack.find(x => x && !isStory(x.text) && x.wiki);
    const topic = top ? top.wiki : (firstWikiTarget(content) || text.slice(0, 60));
    items.push({ date: dateKey, section, ...sectionInfo(section), text, topic,
      topicUrl: wikiUrl(top ? top.wiki : firstWikiTarget(content)), ...firstSource(content) });
  }
  return items;
}

// Pick 10 stories: favor topics that stayed in the news across several days,
// and spread across categories so pop culture and tech always get a spot.
const SLOTS = ['World', 'Politics', 'Pop Culture', 'Science & Tech', 'Business', 'Sports',
  'World', 'Pop Culture', 'Health & Environment', 'Law & Crime', 'Disasters', 'Politics'];
const ORDER = ['World', 'Politics', 'Business', 'Science & Tech', 'Pop Culture', 'Sports',
  'Health & Environment', 'Law & Crime', 'Disasters', 'News'];
export function pickTop(items, n = 10) {
  const topics = new Map();
  for (const it of items) {
    const k = it.category + '|' + it.topic;
    if (!topics.has(k)) topics.set(k, { category: it.category, items: [], days: new Set() });
    const t = topics.get(k); t.items.push(it); t.days.add(it.date);
  }
  const ranked = [...topics.values()].map(t => {
    const latest = t.items.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
    const us = t.items.some(i => US_RE.test(i.text) || US_RE.test(i.topic)) ? 6 : 0;
    return { ...t, score: t.days.size * 3 + t.items.length + us, pick: latest };
  }).sort((a, b) => b.score - a.score || b.pick.date.localeCompare(a.pick.date));
  const chosen = [];
  for (const slot of SLOTS) {
    if (chosen.length >= n) break;
    const t = ranked.find(r => r.category === slot && !chosen.includes(r));
    if (t) chosen.push(t);
  }
  for (const t of ranked) { if (chosen.length >= n) break; if (!chosen.includes(t)) chosen.push(t); }
  return chosen
    .sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category))
    .map(t => {
      const p = t.pick;
      return { category: p.category, emoji: p.emoji, date: p.date,
        text: p.text.length > 320 ? p.text.slice(0, 317).replace(/\s+\S*$/, '') + '…' : p.text,
        topicUrl: p.topicUrl, sourceUrl: p.sourceUrl, sourceName: p.sourceName };
    });
}
