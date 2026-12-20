// Shared weekly leaderboard, stored in Firebase Firestore (free tier).
import { FIREBASE_CONFIG } from './config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2';
let conn = null;

// Private groups ("crews"): a secret code in the link puts this phone on a
// separate board that only people with the same link can see.
export const CREW_RE = /^[A-Za-z0-9]{24,64}$/;
export function currentCrew() {
  try { const c = JSON.parse(localStorage.getItem('cge:crew') || 'null'); return c && CREW_RE.test(c.code) ? c : null; } catch { return null; }
}
const scoresPath = week => { const c = currentCrew(); return c ? ['crews', c.code, 'weeks', week, 'scores'] : ['weeks', week, 'scores']; };

export const leaderboardEnabled = () => !!(FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId);

function connect() {
  if (!conn) {
    conn = (async () => {
      const { initializeApp } = await import(`${SDK}/firebase-app.js`);
      const fs = await import(`${SDK}/firebase-firestore.js`);
      const app = initializeApp(FIREBASE_CONFIG);
      return { fs, db: fs.getFirestore(app) };
    })().catch(e => { conn = null; throw e; });
  }
  return conn;
}

export async function submitScore(week, { name, score, total, seconds }) {
  const { fs, db } = await connect();
  await fs.addDoc(fs.collection(db, ...scoresPath(week)), {
    name: String(name).slice(0, 20), score, total, seconds: Math.round(seconds),
    createdAt: fs.serverTimestamp(),
  });
}

// Small group, so fetch everything and sort here (avoids needing a database index).
export async function getScores(week) {
  const { fs, db } = await connect();
  const snap = await fs.getDocs(fs.query(fs.collection(db, ...scoresPath(week)), fs.limit(500)));
  return snap.docs.map(d => d.data())
    .sort((a, b) => (b.score - a.score) || (a.seconds - b.seconds));
}

// "Report a problem" inbox. Reports can only be created from the app;
// read them in the Firebase console (Firestore > reports).
export async function submitReport(r) {
  const { fs, db } = await connect();
  const cut = (v, n) => String(v ?? '').slice(0, n);
  await fs.addDoc(fs.collection(db, 'reports'), {
    kind: r.kind === 'question' ? 'question' : 'bug',
    reason: cut(r.reason, 40), note: cut(r.note, 1000),
    question: cut(r.question, 600), answer: cut(r.answer, 300), pick: cut(r.pick, 300), category: cut(r.category, 60),
    where: cut(r.where, 120), device: cut(navigator.userAgent, 300),
    createdAt: fs.serverTimestamp(),
  });
}
