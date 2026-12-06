# Elf Bowling

Classic holiday lane bowling arcade game rebuilt with HTML5 Canvas, Web Audio, offline asset bundles, Firebase Analytics, and a Cloud Firestore high score leaderboard.

Live URL: https://taylorlehman.com/elfbowl/

## Controls
- **Aim & Bowl:** `Space` or click on the lane when the yellow indicator lines up (`6`, `7`, `8` lights up both stacked center triangles for a high-chance strike).
- **Audio Mute:** `M` or click the top-right mute icon.
- **High Scores:** Click `SCORES` on the title screen or `Click Here to Register Your Score` after a 10-frame game.
- **Classic Keyboard Secrets:**
  - `Ctrl+X`: Guaranteed Strike toggle
  - `Ctrl+S`: 7-10 Split
  - `Ctrl+D`: Reindeer shot
  - `Ctrl+F`: Frog shot
  - `Ctrl+G`: Gutter ball
  - `Shift+1..5`: Trigger Elf lane gags (Moon, Fart, Dance, Picket Sign, Rabbit)

## Firebase Integration
- **Analytics (`src/firebase.js`):** Automatically initializes Firebase Web Analytics (`page_view`, `game_start`, `game_complete`, `leaderboard_open`, `post_score`) when running on Firebase Hosting (`/__/firebase/init.json` with `measurementId` enabled).
- **High Scores (`elfbowl_scores`):** Uses Cloud Firestore (`addDoc`, `getDocs`, `orderBy('score', 'desc')`, `limit(10)`) with append-only security rules in `firestore.rules`. Falls back to local session scores when running offline or over `file://`.

## Local Tests
```bash
node tests/run_tests.js
```
