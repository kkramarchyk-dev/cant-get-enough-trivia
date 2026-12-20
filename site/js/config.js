// ============================================================
//  Settings you may want to edit
// ============================================================

// The Christmas greeting. It only appears for whoever opens the app
// from the special link that ends in  ?for=marty
export const GIFT = {
  recipient: 'Marty',
  // Sign-off line at the bottom of the greeting, e.g. 'Love, Sam'. Leave '' for none.
  from: 'Love, Kat',
  message: [
    "Here's a little training camp for Bad Company.",
    'Practice any category, any time: history, sports, music clips, Maryland trivia and more. It never runs out.',
    "And every Sunday at 6 PM there's a new 15-question Pop Quiz, with the same questions for the whole crew, plus a leaderboard to settle the arguments.",
    "Now go win that bar tab.",
  ],
};

// Shared leaderboard (Firebase). Paste the config from your Firebase project here.
// See README.md, "Set up the leaderboard". Leave apiKey '' to switch the leaderboard off.
// (These values are safe to be public: access is controlled by firestore.rules.)
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBoUOupCZxKS212SAlfbV-0JMQqvE4NS1g',
  authDomain: 'bad-company-trivia.firebaseapp.com',
  projectId: 'bad-company-trivia',
  storageBucket: 'bad-company-trivia.firebasestorage.app',
  messagingSenderId: '399918326067',
  appId: '1:399918326067:web:c46eeb048e86029298de46',
};
