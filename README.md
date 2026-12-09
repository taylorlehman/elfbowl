# Elf Bowling

Classic holiday lane bowling arcade game rebuilt with HTML5 Canvas, Web Audio, offline asset bundles, Firebase Analytics, a Cloud Firestore high score leaderboard, and a native landscape iOS app.

Live Web URL: https://taylorlehman.com/elfbowl/

## Controls
- **Aim & Bowl:** Tap the lane (touch/click) or press `Space` when the yellow indicator lines up (`6`, `7`, `8` lights up both stacked center triangles for a solid strike window).
- **Audio Mute:** `M` or tap the top-right mute icon.
- **High Scores:** Tap `SCORES` on the title screen or `Click Here to Register Your Score` after a 10-frame game.
- **Classic Keyboard Secrets:**
  - `Ctrl+X`: Guaranteed Strike toggle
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
- **High Scores (`elfbowl_scores`):** Uses Cloud Firestore (`addDoc`, `getDocs`, `orderBy('score', 'desc')`, `limit(10)`) with append-only security rules in `firestore.rules`. Falls back to local session scores when running offline or over `file://`.

## Local Tests
```bash
node tests/run_tests.js
```
