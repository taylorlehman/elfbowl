# Elf Bowling

[![▶ PLAY ELF BOWLING IN BROWSER (ZERO INSTALL)](https://img.shields.io/badge/%E2%96%B6%20PLAY%20ELF%20BOWLING%20IN%20BROWSER%20(ZERO%20INSTALL)-c62828?style=for-the-badge)](https://taylorlehman.com/elfbowl/)

**[▶ PLAY ELF BOWLING IN BROWSER (ZERO INSTALL)](https://taylorlehman.com/elfbowl/)**

![Elf Bowling split-screen gameplay: ETMU Local 542 union picket line, 10-elf strike scatter, and moon gag](docs/gameplay.gif)

Classic 1999 holiday lane bowling arcade game rebuilt with zero-build vanilla HTML5 Canvas, Web Audio, offline asset bundles, mobile portrait thumb controls, instant `?cup=` office leaderboards, Firebase Analytics, a Cloud Firestore high score board, and a native landscape iOS app.

## Fork an Office Holiday Edition in 2 Minutes

Want to turn the North Pole picket line into your own team's Q4 sprint or holiday party gag? The entire web build is zero-build vanilla ES5 (`index.html`, `styles.css`, `src/`, `assets/`), and `src/firebase.js` automatically falls back to **Local Session** high scores whenever `/__/firebase/init.json` is not present—so you can fork and host on GitHub Pages with zero config:

1. **Fork** this repository and enable **Settings → Pages → Deploy from a branch (`main` / `/ (root)`)**.
2. **Customize the live Canvas story & rules scrolls** in [`src/renderer.js`](src/renderer.js):
   - **`STORY_LINES`** (`src/renderer.js:6-36`) — the parchment poem on the Title screen (swap in your team's holiday poem or `"Engineering Local 404"` striking over Q4 scope creep).
   - **`RULES_LINES`** (`src/renderer.js:38-65`) — the union strike lore and rules scroll.
   - **`SPLASH_MATURE`** (`_renderSplashMature`, `src/renderer.js:203-225`) — the opening red-on-black disclaimer screen.
   - *(Note: The in-lane picket sign slogans `"ELVES LOCAL 542 ON STRIKE!"`, `"SANTA SUX!"`, and `"FEWER TOYS! HIGHER WAGES!"` are baked into PNG sprite strips inside `assets/graphics_bundle.js`; `STORY_LINES`, `RULES_LINES`, and `SPLASH_MATURE` are rendered as live Canvas text and update immediately on reload.)*
3. **Or run an Office Cup without forking:** Share `https://taylorlehman.com/elfbowl/?cup=YOURTEAM` (or create a cup from the **SCORES** modal) to get an instant `#YOURTEAM` mini-leaderboard and copyable Slack/Teams standings.

## Controls
- **Aim & Bowl:** Tap the lane (or the portrait thumb button on mobile), click, or press `Space` when the yellow indicator lines up (`6`, `7`, `8` lights up both stacked center triangles for a solid strike window).
- **Audio Mute:** `M` or tap the top-right mute icon.
- **High Scores & Group Cups:** Tap `SCORES` on the title screen (or `Click Here to Register Your Score` after Frame 10) to view Global Top 10, join/create a `#CUP` leaderboard (`?cup=CODE`), and copy standings.
- **Classic Keyboard Secrets:**
  - `Ctrl+X`: Guaranteed Strike toggle *(records locally; excluded from global Cloud Firestore leaderboard)*
  - `Ctrl+S`: 7-10 Split
  - `Ctrl+D`: Reindeer shot
  - `Ctrl+F`: Frog shot
  - `Ctrl+G`: Gutter ball
  - `Shift+1..5`: Trigger Elf lane gags (Moon, Fart, Dance, Picket Sign, Rabbit)

## iOS App (`ios/ElfBowling/`)
- Native Swift / UIKit / WKWebView wrapper (`com.taylorlehman.elfbowl`) locked to landscape with hidden status bar & home indicator, silent-switch-bypassing `AVAudioSession (.playback)`, CoreHaptics feedback on throws/crashes/strikes, safe-area & zero-latency `touchstart` support, and a custom 1024×1024 cartoon character app icon.
- Embedded `LocalWebServer` (`Network.NWListener`) serves the bundled `WebApp/` resources offline and proxies `/__/firebase/init.json` when online so Firebase Analytics and the Global Leaderboard work natively on iPhone without hardcoded keys.
- Open [ElfBowling.xcodeproj](ios/ElfBowling/ElfBowling.xcodeproj) in Xcode to build & run on iPhone or iOS Simulator.

## Firebase Integration
- **Analytics (`src/firebase.js`):** Automatically initializes Firebase Web Analytics (`page_view`, `game_start`, `game_complete`, `leaderboard_open`, `post_score`) when running with `/__/firebase/init.json` and `measurementId`.
- **High Scores & Group Cups (`elfbowl_scores`):** Uses Cloud Firestore (`addDoc`, `getDocs`, `orderBy('score', 'desc')`, `limit(10)`) with append-only security rules in `firestore.rules`. Group Cup entries use `[CUP] Name` prefixes within the existing schema, cheated games stay local-only, and offline / `file://` runs fall back cleanly to local session scores.

## Local Tests
```bash
node tests/run_tests.js
```
