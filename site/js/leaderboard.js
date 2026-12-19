// Shared weekly leaderboard, stored in Firebase Firestore (free tier).
import { FIREBASE_CONFIG } from './config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2';
let conn = null;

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
  await fs.addDoc(fs.collection(db, 'weeks', week, 'scores'), {
    name: String(name).slice(0, 20), score, total, seconds: Math.round(seconds),
    createdAt: fs.serverTimestamp(),
  });
}

// Small group, so fetch everything and sort here (avoids needing a database index).
export async function getScores(week) {
  const { fs, db } = await connect();
  const snap = await fs.getDocs(fs.query(fs.collection(db, 'weeks', week, 'scores'), fs.limit(500)));
  return snap.docs.map(d => d.data())
    .sort((a, b) => (b.score - a.score) || (a.seconds - b.seconds));
}
