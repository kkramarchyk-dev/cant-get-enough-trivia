# Can't Get Enough: Bad Company Trivia Training

A trivia web app for iPhone (or any phone). Free to run, hosted on GitHub Pages.

- **17 practice categories** plus "Roll the Dice" (random mix). Questions come from the free
  Open Trivia Database, Wikipedia's "On this day" feed, generated flag/capital questions, and
  hand-written Maryland & Local, Food & Drink and Potent Potables banks.
- **Name That Tune**: 12-second clips from Apple's free song previews.
- **Sunday Pop Quiz**: opens Sunday 6 PM Eastern, closes Monday 7 PM. 15 questions
  (12 random + 3 "This Monday in History" questions about the Monday of trivia night), the same for everyone, with a shared leaderboard.
- **Weekly Briefing**: 10 top stories from the past week (world, politics, business, tech,
  pop culture, sports…), from Wikipedia's Current Events portal.
- **Christmas greeting** only for whoever opens the link ending in `?for=marty`.

## Folder map

| Path | What it is |
|---|---|
| `site/` | The app itself (this is what gets published) |
| `site/js/config.js` | **Edit me:** greeting text and the Firebase leaderboard settings |
| `site/data/maryland.json`, `food.json`, `classics.json`, `songs.json` | Question banks and song list: add your own here |
| `scripts/build-weekly.mjs` | Builds the Sunday quiz and briefing (run automatically by GitHub) |
| `.github/workflows/deploy.yml` | Publishes the site on every change and every Sunday |
| `firestore.rules` | Security rules to paste into Firebase |

Question bank format, one per line: `["Question?", "Right answer", "Wrong 1", "Wrong 2", "Wrong 3"]`.
Songs: `{"a": "Artist", "t": "Exact song title", "y": 1975}`.

## 1. Publish it on GitHub (one time, ~10 minutes)

1. Put this project in a GitHub repository (it must be **public** for free GitHub Pages).
2. In the repository, go to **Settings → Pages**. Under "Build and deployment", set **Source**
   to **GitHub Actions**.
3. Go to the **Actions** tab. If asked, click to enable workflows. Open **Build & publish**
   and click **Run workflow**. This publishes the site and builds the first Pop Quiz and Briefing.
4. When it finishes (green check, ~1 minute), the address is shown on the run's summary and under
   Settings → Pages. It looks like `https://YOUR-USERNAME.github.io/REPO-NAME/`.

## 2. Set up the leaderboard (one time, ~20 minutes, free)

1. Go to https://console.firebase.google.com and sign in with a Google account.
2. **Create a project** (any name, e.g. `bad-company-trivia`). You can turn Google Analytics off.
3. In the left menu: **Build → Firestore Database → Create database**. Pick a location
   (e.g. `us-east`), then choose **Start in production mode**.
4. Open the **Rules** tab, delete what's there, paste the contents of `firestore.rules`
   from this project, and click **Publish**.
5. Click the gear icon → **Project settings**. Under "Your apps", click the **web** icon (`</>`),
   give it a nickname, and **Register app** (skip Firebase Hosting).
6. It shows a `firebaseConfig = { apiKey: ..., ... }` block. Copy those six values into
   `FIREBASE_CONFIG` in `site/js/config.js`, commit, and push. The site republishes by itself.

These values are meant to be public; the rules file is what protects the data. People can
type any name, so it's an honor-system leaderboard. To remove a bad score, delete it in the
Firebase console under Firestore → `weeks` → (date) → `scores`.

## 3. Give it to Marty

- **Marty's link:** `https://YOUR-USERNAME.github.io/REPO-NAME/?for=marty` (shows the greeting once)
- **Friends' link:** `https://YOUR-USERNAME.github.io/REPO-NAME/`

On iPhone: open the link in **Safari** → Share button → **Add to Home Screen** → Add.
Have Marty add it from his special link so the home-screen app knows it's him.

## Testing tools

- `?preview=sunday` opens a practice copy of the Sunday quiz any day of the week.
  Its scores go to a separate "test" leaderboard.
- `?preview=greeting` shows the Christmas greeting without using up Marty's one-time view.

## Fixing things

- **No new Pop Quiz/Briefing on Sunday:** check the **Actions** tab. GitHub pauses scheduled
  jobs in repositories with no activity for 60 days. The weekly commits should prevent that,
  but if it happens, click **Enable workflow**, then **Run workflow**. If the weekly job ever
  fails, the app still builds the same quiz for everyone from its built-in questions.
- **Rebuild this week's quiz:** Actions → Build & publish → Run workflow → tick "Rebuild".
- **A song never shows up in Name That Tune:** Apple didn't find it. Check the title spelling
  in `songs.json`.
- **Categories say "built-in questions":** the Open Trivia Database was unreachable. The app
  falls back to its own questions automatically.

## Credits

Questions partly from the Open Trivia Database (opentdb.com, CC BY-SA 4.0). On This Day and
the Weekly Briefing come from Wikipedia (CC BY-SA). Song previews courtesy of Apple Music.
Not affiliated with the band Bad Company.
