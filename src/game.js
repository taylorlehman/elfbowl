(function (global) {
  'use strict';

  var ElfBowl = (global.ElfBowl = global.ElfBowl || {});

  var SHARE_BASE_URL = 'https://taylorlehman.com/elfbowl/';

  function parseQueryParams(loc) {
    var out = {};
    if (!loc) return out;
    var raw = '';
    if (typeof loc.search === 'string' && loc.search.length > 0) {
      raw = loc.search;
    } else if (typeof loc.href === 'string') {
      var qIdx = loc.href.indexOf('?');
      if (qIdx >= 0) {
        raw = loc.href.slice(qIdx);
        var hIdx = raw.indexOf('#');
        if (hIdx >= 0) raw = raw.slice(0, hIdx);
      }
    }
    if (!raw) return out;
    if (raw.charAt(0) === '?') raw = raw.slice(1);
    if (!raw) return out;
    var parts = raw.split('&');
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part) continue;
      var eq = part.indexOf('=');
      var k = eq >= 0 ? part.slice(0, eq) : part;
      var v = eq >= 0 ? part.slice(eq + 1) : '';
      try {
        k = decodeURIComponent(k.replace(/\+/g, ' '));
        v = decodeURIComponent(v.replace(/\+/g, ' '));
      } catch (_e) {}
      if (k) out[k] = v;
    }
    return out;
  }

  function sanitizeCupCodeFallback(raw) {
    var cleaned = String(raw == null ? '' : raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 2 || cleaned.length > 5) return null;
    return cleaned;
  }

  function loadSavedPlayerName() {
    try {
      if (global.localStorage && typeof global.localStorage.getItem === 'function') {
        var saved = global.localStorage.getItem('elfbowl_name');
        if (typeof saved === 'string' && saved.trim()) {
          return saved.trim().slice(0, 18);
        }
      }
    } catch (_e) {}
    return '';
  }

  function savePlayerName(name) {
    try {
      if (global.localStorage && typeof global.localStorage.setItem === 'function') {
        var clean = String(name || '').replace(/^\[[A-Za-z0-9]{2,5}\]\s*/, '').trim().slice(0, 18);
        if (clean) global.localStorage.setItem('elfbowl_name', clean);
      }
    } catch (_e) {}
  }

  function copyTextToClipboard(text, cb) {
    var done = typeof cb === 'function' ? cb : function () {};
    try {
      if (global.navigator && global.navigator.clipboard && typeof global.navigator.clipboard.writeText === 'function') {
        global.navigator.clipboard.writeText(text).then(
          function () { done(true); },
          function () { done(_copyFallback(text)); }
        );
        return;
      }
    } catch (_e) {}
    done(_copyFallback(text));
  }

  function _copyFallback(text) {
    try {
      if (typeof document !== 'undefined' && document.body && typeof document.createElement === 'function') {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        if (typeof ta.select === 'function') ta.select();
        var ok = typeof document.execCommand === 'function' ? !!document.execCommand('copy') : false;
        if (document.body.removeChild) document.body.removeChild(ta);
        return ok;
      }
    } catch (_e) {}
    return false;
  }

  function createGameEngine(canvas) {
    var audio = new ElfBowl.AudioEngine();
    audio.init();
    var scorer = new ElfBowl.BowlingScorer();
    var aim = new ElfBowl.Physics.AimController();
    var world = ElfBowl.Entities.createEntityWorld();
    var renderer = new ElfBowl.Renderer();
    var fb = ElfBowl.Firebase || null;
    if (fb && typeof fb.init === 'function') {
      fb.init();
    }

    var queryParams = parseQueryParams(global.location);
    var sanitizeCup = (fb && typeof fb.sanitizeCupCode === 'function')
      ? fb.sanitizeCupCode
      : sanitizeCupCodeFallback;
    var initialCup = sanitizeCup(queryParams.cup);

    var state = {
      screen: initialCup ? 'TITLE' : 'SPLASH_MATURE', // SPLASH_MATURE, TITLE, RULES, GAMEPLAY, GAME_OVER
      phase: 'SPLASH',         // PINSETTER_DEPLOY, AIMING_IDLE, BALL_THROWING, POST_THROW_REACTION, PINSETTER_MID_CLEAR, PINSETTER_END_CLEAR, FINALE_OUTRO
      stateTimer: 0,
      phaseTimer: 0,
      globalTime: 0,
      gameCount: 0,
      scrollTextY: 464,
      scrollPauseTimer: 0,
      hoverButtonId: null,
      uiButtons: [],
      showTooltip: false,
      tooltipDismissed: false,
      splashZapsPlayed: [false, false],
      idleGagScheduled: false,
      idleGagFired: false,
      activeGag: null,
      impatienceStage: 0,
      impatienceTimer: 0,
      lastHurtsFrame: -99,
      lastHurtsTime: -999,
      headDodgeUsedThisGame: false,
      muted: false,
      toast: null,
      modal: null,
      sessionScores: [],
      cupScores: [],
      cupCode: initialCup,
      scoreBoardTab: initialCup ? 'cup' : 'global',
      cupCreateOpen: false,
      cheatedThisGame: false,
      registeredCurrentGame: false,
      finaleHookTimer: 0,
      finaleChimePlayed: false,
      lastRollResult: null,
      throwState: null,
      cheats: {
        strike: false,
        split: false,
        reindeer: false,
        frog: false,
        gutter: false
      },
      scorer: scorer,
      aim: aim,
      world: world
    };

    function showToast(text, duration) {
      state.toast = { text: text, timer: duration || 2.0 };
    }

    function syncDomControls() {
      if (typeof document === 'undefined') return;
      var muteBtn = document.getElementById('btn-mute');
      var svgOn = document.getElementById('mute-svg-on');
      var svgOff = document.getElementById('mute-svg-off');
      if (muteBtn) {
        muteBtn.classList.toggle('is-muted', !!state.muted);
        if (typeof muteBtn.setAttribute === 'function') {
          muteBtn.setAttribute('aria-pressed', state.muted ? 'true' : 'false');
          muteBtn.setAttribute('aria-label', state.muted ? 'Unmute audio' : 'Mute audio');
        }
      }
      if (svgOn) svgOn.hidden = !!state.muted;
      if (svgOff) svgOff.hidden = !state.muted;

      var thumbBtn = document.getElementById('mobile-thumb-btn');
      var thumbHint = document.getElementById('mobile-thumb-hint');
      if (thumbBtn) {
        var btnLabel = 'TAP TO PLAY 🎳';
        var hintLabel = 'Tap when the yellow center cones light up!';
        var isWaiting = false;
        var isCta = false;
        if (state.screen === 'SPLASH_MATURE') {
          btnLabel = 'TAP TO CONTINUE 🎳';
          hintLabel = 'Tap anywhere to jump right in';
        } else if (state.screen === 'TITLE' || state.screen === 'RULES') {
          btnLabel = state.cupCode ? ('PLAY #' + state.cupCode + ' CUP 🎳') : 'TAP TO PLAY 🎳';
          hintLabel = '10 frames • 2 mins • 1999 arcade sound';
        } else if (state.screen === 'GAMEPLAY') {
          if (state.phase === 'AIMING_IDLE') {
            btnLabel = '🎳 TAP HERE TO BOWL';
            hintLabel = 'Tap when the yellow center cones light up!';
          } else {
            btnLabel = state.phase === 'BALL_THROWING' ? '🎳 ROLLING...' : '🎳 SETTING PINS...';
            hintLabel = 'Watch the elves!';
            isWaiting = true;
          }
        } else if (state.screen === 'GAME_OVER') {
          btnLabel = state.registeredCurrentGame ? '🏆 VIEW & SHARE STANDINGS' : '🏆 REGISTER & SHARE SCORE';
          hintLabel = 'Post your score & challenge your group chat';
          isCta = true;
        }
        thumbBtn.textContent = btnLabel;
        thumbBtn.classList.toggle('is-waiting', isWaiting);
        thumbBtn.classList.toggle('is-cta', isCta);
        if (thumbHint) thumbHint.textContent = hintLabel;
      }
    }

    function trackAnalytics(eventName, params) {
      if (fb && typeof fb.trackEvent === 'function') {
        fb.trackEvent(eventName, params);
      }
    }

    function triggerHaptic(kind) {
      try {
        if (global.webkit && global.webkit.messageHandlers && global.webkit.messageHandlers.haptics) {
          global.webkit.messageHandlers.haptics.postMessage(kind);
        }
      } catch (_e) {}
    }

    function computeGameStats() {
      var strikes = 0;
      var spares = 0;
      for (var i = 0; i < 10; i++) {
        var maxR = i === 9 ? 3 : 2;
        for (var r = 0; r < maxR; r++) {
          var sym = scorer.getRollSymbol(i, r);
          if (sym === 'X') strikes++;
          else if (sym === '/') spares++;
        }
      }
      return {
        score: scorer.getTotalScore(),
        strikes: strikes,
        spares: spares
      };
    }

    function updateUiButtons() {
      if (state.screen === 'TITLE' || state.screen === 'RULES') {
        state.uiButtons = [
          { id: 'play', x: 256, y: 506, w: 88, h: 34, label: 'PLAY', fontSize: 16 },
          { id: 'rules', x: 356, y: 506, w: 88, h: 34, label: state.screen === 'RULES' ? 'STORY' : 'RULES', fontSize: 16 },
          { id: 'scores', x: 456, y: 506, w: 94, h: 34, label: 'SCORES', fontSize: 15 }
        ];
      } else if (state.screen === 'GAME_OVER') {
        state.uiButtons = [
          { id: 'play', x: 68, y: 300, w: 82, h: 32, label: 'PLAY', fontSize: 15 },
          { id: 'quit', x: 162, y: 300, w: 82, h: 32, label: 'QUIT', fontSize: 15 }
        ];
      } else {
        state.uiButtons = [];
      }
    }

    function setScreen(nextScreen) {
      state.screen = nextScreen;
      state.stateTimer = 0;
      state.hoverButtonId = null;
      if (nextScreen === 'TITLE' || nextScreen === 'RULES') {
        audio.stopBgm();
        state.scrollTextY = 464;
        state.scrollPauseTimer = 0;
      } else if (nextScreen === 'GAME_OVER') {
        state.finaleHookTimer = 0;
        audio.playBgm('bgm_elf_elf_baby');
        audio.playVoice('vo_elf_elf_baby');
        trackAnalytics('game_complete', computeGameStats());
      } else if (nextScreen !== 'GAMEPLAY') {
        audio.stopBgm();
      }
      updateUiButtons();
      syncDomControls();
    }

    function skipSplash() {
      if (state.screen === 'SPLASH_MATURE') {
        setScreen('TITLE');
      }
    }

    function startPinsetterDeploy() {
      state.phase = 'PINSETTER_DEPLOY';
      state.phaseTimer = 0;
      state.activeGag = null;
      state.throwState = null;
      audio.stopBgm();
      ElfBowl.Entities.resetPinsForFreshRack(state.world);

      var frameNum = scorer.getCurrentFrameNumber();
      var shouldTug = frameNum >= 4 && Math.random() < 0.14;

      state.pinsetterDeployPlan = {
        clawsDownSoundPlayed: false,
        shouldTug: shouldTug,
        stuckPinId: frameNum % 2 === 0 ? 5 : 1,
        tugsPlayed: 0,
        resolved: false,
        dropDur: 0.75,
        tugDur: shouldTug ? 1.80 : 0,
        retractDur: 0.55
      };
      syncDomControls();
    }

    function enterAimingIdle() {
      state.phase = 'AIMING_IDLE';
      state.phaseTimer = 0;
      state.world.santa.pose = 'back_peek';
      state.world.pinsetter.clawY = -220;
      state.world.pinsetter.sweepActive = false;
      aim.unlock();

      var frameNum = scorer.getCurrentFrameNumber();
      var rollNum = scorer.getCurrentRollNumber();
      if (state.gameCount === 1 && frameNum === 1 && rollNum === 1 && !state.tooltipDismissed) {
        state.showTooltip = true;
        audio.playSfx('sfx_tooltip_chime');
      } else {
        state.showTooltip = false;
      }

      // Reindeer schedule: Frame 2 or 3
      if (!state.world.reindeer.active && frameNum >= state.world.reindeer.entryFrame) {
        state.world.reindeer.active = true;
        state.world.reindeer.entering = true;
        state.world.reindeer.x = -50;
        state.world.reindeer.y = 392;
      }

      // Wildlife schedules on Roll 1 (if not already active)
      state.idleGagFired = false;
      state.idleGagScheduled = false;
      state.impatienceStage = 0;
      state.impatienceTimer = 0;

      if (scorer.isFreshRack()) {
        if (!state.world.frog.active && !state.world.rabbit.active) {
          var roll = Math.random();
          if (roll < 0.30 && state.world.frog.spawnCount < 3) {
            spawnWildlife('frog');
          } else if (roll < 0.58 && state.world.rabbit.spawnCount < 3) {
            spawnWildlife('rabbit');
          } else {
            state.idleGagScheduled = true;
          }
        } else {
          state.idleGagScheduled = true;
        }
      }
      syncDomControls();
    }

    function startNewGame() {
      audio.stopAll();
      scorer.reset();
      aim.reset();
      state.world = ElfBowl.Entities.createEntityWorld();
      state.gameCount += 1;
      state.registeredCurrentGame = false;
      state.cheatedThisGame = false;
      state.tooltipDismissed = false;
      state.lastHurtsFrame = -99;
      state.lastHurtsTime = -999;
      state.headDodgeUsedThisGame = false;
      state.modal = null;
      state.cheats.strike = false;
      state.cheats.split = false;
      state.cheats.reindeer = false;
      state.cheats.frog = false;
      state.cheats.gutter = false;
      syncDomControls();

      state.screen = 'GAMEPLAY';
      updateUiButtons();
      syncScoreModalDom();
      startPinsetterDeploy();
      trackAnalytics('game_start', { game_number: state.gameCount });
    }

    function spawnWildlife(kind) {
      var w = state.world;
      if (kind === 'reindeer') {
        w.reindeer.active = true;
        w.reindeer.ko = false;
        w.reindeer.entering = false;
        w.reindeer.x = 62;
        w.reindeer.y = 392;
      } else if (kind === 'frog') {
        w.frog.active = true;
        w.frog.squashed = false;
        w.frog.x = -20;
        w.frog.y = 382;
        w.frog.vx = 78;
        w.frog.croakTimer = 0.4;
        w.frog.spawnCount += 1;
        audio.playSfx('sfx_frog_croak');
      } else if (kind === 'rabbit') {
        w.rabbit.active = true;
        w.rabbit.x = -20;
        w.rabbit.y = 410;
        w.rabbit.vx = 96;
        w.rabbit.phase = 'hop_in';
        w.rabbit.squatTimer = 0;
        w.rabbit.poopDropped = false;
        w.rabbit.spawnCount += 1;
      } else if (kind === 'hawk') {
        w.hawk.active = true;
        w.hawk.x = 420;
        w.hawk.y = -30;
        w.hawk.phase = 'dive';
        w.hawk.carryingFrog = false;
        w.hawk.timer = 0;
        audio.playSfx('sfx_hawk_screech');
      }
    }

    function triggerGag(gagType) {
      if (state.screen !== 'GAMEPLAY') return false;
      var map = {
        '1': 'moon',
        '2': 'fart',
        '3': 'dance',
        '4': 'sign_santasux',
        '5': 'rabbit',
        moon: 'moon',
        fart: 'fart',
        dance: 'dance',
        sign: 'sign_santasux',
        sign_local: 'sign_local',
        sign_santasux: 'sign_santasux',
        sign_wages: 'sign_wages',
        rabbit: 'rabbit'
      };
      var resolved = map[String(gagType)] || gagType;
      if (resolved === 'rabbit') {
        spawnWildlife('rabbit');
        state.world.rabbit.x = 185;
        state.world.rabbit.phase = 'squat';
        state.world.rabbit.squatTimer = 0;
        state.world.poopDecal.active = true;
        state.world.poopDecal.x = 185;
        state.world.poopDecal.y = 412;
        showToast('GAG: White Rabbit & Poop!', 1.5);
        return true;
      }

      audio.stopBgm();
      state.activeGag = ElfBowl.Entities.applyElfGag(state.world, resolved, audio);
      state.idleGagFired = true;
      return !!state.activeGag;
    }

    function bowlBall(coneOverride) {
      if (state.screen !== 'GAMEPLAY' || state.phase !== 'AIMING_IDLE') {
        return false;
      }
      audio.stopBgm();
      state.showTooltip = false;
      state.tooltipDismissed = true;
      state.activeGag = null;

      // Reset idle gag poses to normal standing
      for (var i = 0; i < state.world.pins.length; i++) {
        var pin = state.world.pins[i];
        if (pin.standing) {
          pin.state = 'idle';
        }
      }

      var locked = aim.lock(coneOverride);
      if (state.cheats.strike || state.cheats.split || state.cheats.reindeer || state.cheats.frog || state.cheats.gutter) {
        state.cheatedThisGame = true;
      }
      if (state.cheats.reindeer) {
        if (!state.world.reindeer.active || state.world.reindeer.ko) {
          spawnWildlife('reindeer');
        }
        locked = aim.lock(0);
      } else if (state.cheats.frog) {
        if (!state.world.frog.active || state.world.frog.squashed) {
          spawnWildlife('frog');
          state.world.frog.x = 165;
          state.world.frog.y = 382;
        }
        // Aim at where the frog will be at ~0.52s
        var predictedFrogX = Math.max(110, Math.min(288, state.world.frog.x + state.world.frog.vx * 0.50));
        var targetCone = Math.round(7 + ((predictedFrogX - 199) / 62) * 7);
        locked = aim.lock(Math.max(2, Math.min(12, targetCone)));
      } else if (state.cheats.gutter) {
        locked = aim.lock(Math.random() < 0.5 ? 0 : 14);
      } else if (state.cheats.strike || state.cheats.split) {
        locked = aim.lock(7);
      }

      var u = ElfBowl.Physics.coneToU(locked);
      var reindeerShot =
        (locked === 0 || state.cheats.reindeer) &&
        state.world.reindeer.active &&
        !state.world.reindeer.ko;

      state.phase = 'BALL_THROWING';
      state.phaseTimer = 0;
      state.world.santa.pose = 'back_throw';
      state.world.santa.throwProgress = 0;
      state.throwState = {
        lockedCone: locked,
        u: u,
        reindeerShot: reindeerShot,
        reindeerBonked: false,
        frogDeflected: false,
        poopSlipped: false,
        rabbitHit: false,
        rabbitDeflectFromU: u,
        rabbitDeflectToU: u,
        rabbitDeflectTimer: 0,
        panicTriggered: false,
        leftBall: ElfBowl.Physics.computeLeftBallPosition(0, u, reindeerShot),
        rightBall: null
      };

      audio.playSfx('sfx_ball_roll');
      triggerHaptic('tap');
      syncDomControls();
      return true;
    }

    function _renderScoreRows(listEl, scores, highlightId, cupCodeForDisplay) {
      if (!listEl) return;
      listEl.innerHTML = '';
      if (!scores || scores.length === 0) {
        var empty = document.createElement('p');
        empty.className = 'score-empty';
        empty.textContent = cupCodeForDisplay
          ? ('No scores in #' + cupCodeForDisplay + ' Cup yet. Finish a game to claim #1!')
          : 'No high scores recorded yet. Finish a game to post the first score!';
        listEl.appendChild(empty);
        return;
      }
      for (var i = 0; i < scores.length; i++) {
        var item = scores[i];
        var row = document.createElement('div');
        var cls = 'score-row';
        if (i === 0) cls += ' is-top';
        if (highlightId && item.id === highlightId) cls += ' is-highlight';
        row.className = cls;

        var rankEl = document.createElement('span');
        rankEl.className = 'score-rank';
        rankEl.textContent = String(i + 1) + '.';

        var displayName = String(item.name || 'Elf Bowler');
        if (cupCodeForDisplay && fb && typeof fb.stripCupPrefix === 'function') {
          var stripped = fb.stripCupPrefix(displayName, cupCodeForDisplay);
          if (stripped.matched) displayName = stripped.displayName;
        }

        var nameEl = document.createElement('span');
        nameEl.className = 'score-name';
        nameEl.textContent = displayName;

        var strikesEl = document.createElement('span');
        strikesEl.className = 'score-strikes';
        strikesEl.textContent = (typeof item.strikes === 'number' ? item.strikes : 0) + 'X';

        var ptsEl = document.createElement('span');
        ptsEl.className = 'score-pts';
        ptsEl.textContent = String(Math.max(0, item.score || 0)).padStart(3, '0');

        row.appendChild(rankEl);
        row.appendChild(nameEl);
        row.appendChild(strikesEl);
        row.appendChild(ptsEl);
        listEl.appendChild(row);
      }
    }

    function getActiveScoresList() {
      if (state.cupCode && state.scoreBoardTab === 'cup') {
        return state.cupScores || [];
      }
      return state.sessionScores || [];
    }

    function buildShareStandingsText() {
      var code = state.cupCode;
      var useCup = !!(code && state.scoreBoardTab === 'cup');
      var list = useCup ? (state.cupScores || []) : (state.sessionScores || []);
      var medals = ['🥇', '🥈', '🥉'];
      var lines = [];
      if (useCup) {
        lines.push('🏆 #' + code + ' HOLIDAY ELF BOWL CUP — LIVE STANDINGS');
      } else {
        lines.push('🎳 ELF BOWLING \'99 — TOP SCORES');
      }
      var topN = Math.min(5, list.length);
      for (var i = 0; i < topN; i++) {
        var row = list[i];
        var labelName = row.name;
        if (useCup && fb && typeof fb.stripCupPrefix === 'function') {
          var s = fb.stripCupPrefix(labelName, code);
          if (s.matched) labelName = s.displayName;
        }
        var prefix = i < medals.length ? (medals[i] + ' ') : '';
        lines.push(prefix + (i + 1) + '. ' + labelName + ' — ' + row.score + ' (' + (row.strikes || 0) + 'X)');
      }
      if (topN === 0) {
        lines.push('Be the first to claim #1 on the board!');
      }
      lines.push('Knock the striking Elf Union back into the workshop (2 mins on phone/desktop):');
      if (code) {
        lines.push('👉 Post your score to the #' + code + ' board: ' + SHARE_BASE_URL + '?cup=' + code);
      } else {
        lines.push('👉 Play free in your browser: ' + SHARE_BASE_URL);
      }
      return lines.join('\n');
    }

    function refreshModalScores() {
      var showingCup = !!(state.cupCode && state.scoreBoardTab === 'cup');
      if (state.modal && state.modal.type === 'scores') {
        state.modal.loading = true;
        state.modal.error = null;
        syncScoreModalDom();
      }
      if (!fb) {
        if (state.modal && state.modal.type === 'scores') {
          state.modal.loading = false;
          syncScoreModalDom();
        }
        return Promise.resolve([]);
      }
      var req = (showingCup && typeof fb.fetchCupScores === 'function')
        ? fb.fetchCupScores(state.cupCode, 10)
        : (typeof fb.fetchTopScores === 'function' ? fb.fetchTopScores(10) : Promise.resolve({ scores: [] }));
      return req.then(function (res) {
        var fetched = (res && res.scores) || [];
        if (showingCup) {
          state.cupScores = fetched;
        } else {
          state.sessionScores = fetched;
        }
        if (state.modal && state.modal.type === 'scores') {
          state.modal.loading = false;
          if (res && res.error) state.modal.error = res.error;
          syncScoreModalDom();
        }
        return fetched;
      });
    }

    function setCupCode(rawCode) {
      var clean = sanitizeCup(rawCode);
      if (!clean) return null;
      state.cupCode = clean;
      state.scoreBoardTab = 'cup';
      state.cupCreateOpen = false;
      try {
        if (global.history && typeof global.history.replaceState === 'function' && global.location) {
          var proto = String(global.location.protocol || '');
          if (proto === 'http:' || proto === 'https:') {
            var base = String(global.location.pathname || '/');
            global.history.replaceState(null, '', base + '?cup=' + clean);
          }
        }
      } catch (_e) {}
      syncDomControls();
      refreshModalScores();
      return clean;
    }

    function syncScoreModalDom() {
      if (typeof document === 'undefined') return;
      var modalEl = document.getElementById('score-modal');
      if (!modalEl) return;
      var m = state.modal;
      if (!m || m.type !== 'scores') {
        modalEl.hidden = true;
        return;
      }
      modalEl.hidden = false;

      var showingCup = !!(state.cupCode && state.scoreBoardTab === 'cup');

      var titleEl = document.getElementById('score-modal-title');
      if (titleEl) {
        titleEl.textContent = showingCup ? ('#' + state.cupCode + ' GROUP CUP') : 'HIGH SCORES';
      }

      var badgeEl = document.getElementById('score-mode-badge');
      var online = fb && fb.getMode() === 'firebase';
      if (badgeEl) {
        badgeEl.textContent = online
          ? (showingCup ? ('Live #' + state.cupCode + ' Board') : 'Global Leaderboard')
          : 'Local Session';
        badgeEl.classList.toggle('is-online', !!online);
      }

      var tabCupBtn = document.getElementById('btn-tab-cup');
      var tabGlobalBtn = document.getElementById('btn-tab-global');
      var cupCreateBtn = document.getElementById('btn-cup-create');
      var cupCreateBar = document.getElementById('cup-create-bar');
      if (tabCupBtn) {
        tabCupBtn.hidden = !state.cupCode;
        if (state.cupCode) tabCupBtn.textContent = '🏆 #' + state.cupCode + ' CUP';
        tabCupBtn.classList.toggle('is-active', showingCup);
      }
      if (tabGlobalBtn) {
        tabGlobalBtn.classList.toggle('is-active', !showingCup);
      }
      if (cupCreateBtn) {
        cupCreateBtn.textContent = state.cupCode ? '+ Switch Cup' : '+ Create Group Cup';
      }
      if (cupCreateBar) {
        cupCreateBar.hidden = !state.cupCreateOpen;
      }

      var submitBar = document.getElementById('score-submit-bar');
      var yourValEl = document.getElementById('score-your-value');
      var submitBtn = document.getElementById('btn-score-submit');
      var nameInput = document.getElementById('score-name-input');
      var showSubmit = !!m.canSubmit && !m.registeredThisGame;
      if (submitBar) submitBar.hidden = !showSubmit;
      if (yourValEl) yourValEl.textContent = String(Math.max(0, scorer.getTotalScore())).padStart(3, '0');
      if (submitBtn) submitBtn.disabled = !!m.submitting;
      if (nameInput) {
        var maxNameLen = state.cupCode ? Math.max(1, 18 - ('[' + state.cupCode + '] ').length) : 18;
        nameInput.maxLength = maxNameLen;
        nameInput.placeholder = state.cupCode
          ? ('Name for #' + state.cupCode + ' (max ' + maxNameLen + ' chars)...')
          : 'Enter your name...';
      }

      var activeScores = getActiveScoresList();

      var shareBar = document.getElementById('score-share-bar');
      var shareSummary = document.getElementById('score-share-summary');
      var shareBtn = document.getElementById('btn-cup-share');
      var showShare = !!m.registeredThisGame || (!!state.cupCode && !showSubmit);
      if (shareBar) shareBar.hidden = !showShare;
      if (showShare && shareSummary) {
        var rankIdx = -1;
        if (m.highlightId) {
          for (var ri = 0; ri < activeScores.length; ri++) {
            if (activeScores[ri].id === m.highlightId) {
              rankIdx = ri;
              break;
            }
          }
        }
        if (m.registeredThisGame && state.cupCode && rankIdx >= 0) {
          var medal = rankIdx === 0 ? '🥇 ' : (rankIdx === 1 ? '🥈 ' : (rankIdx === 2 ? '🥉 ' : '🏆 '));
          shareSummary.textContent = medal + 'You\'re #' + (rankIdx + 1) + ' in #' + state.cupCode + ' Cup!';
        } else if (m.registeredThisGame && state.cupCode) {
          shareSummary.textContent = '🏆 Score posted to #' + state.cupCode + ' Cup!';
        } else if (m.registeredThisGame) {
          shareSummary.textContent = '🎳 Score posted! Share & challenge your group chat:';
        } else if (state.cupCode) {
          shareSummary.textContent = '🏆 Invite coworkers or friends to #' + state.cupCode + ' Cup:';
        }
      }
      if (showShare && shareBtn && !m.copiedNotice) {
        shareBtn.textContent = state.cupCode
          ? ('📤 Copy #' + state.cupCode + ' Cup Standings & Invite')
          : '📤 Copy Standings & Invite';
      }

      var statusEl = document.getElementById('score-status');
      if (statusEl) {
        if (m.error) {
          statusEl.textContent = m.error;
        } else if (m.submitting) {
          statusEl.textContent = 'Posting score...';
        } else if (m.loading) {
          statusEl.textContent = showingCup ? ('Loading #' + state.cupCode + ' Cup scores...') : 'Loading top scores...';
        } else if (m.skippedRemoteCheat) {
          statusEl.textContent = 'Saved locally (Cheat Mode — play clean for Global Leaderboard!)';
        } else if (m.justSubmitted) {
          statusEl.textContent = online
            ? (state.cupCode ? ('Score saved to #' + state.cupCode + ' Cup & Global!') : 'Score saved to Global Leaderboard!')
            : 'Score saved to this session!';
        } else if (showingCup) {
          statusEl.textContent = online
            ? ('#' + state.cupCode + ' Office/Family Cup Standings (Live)')
            : ('#' + state.cupCode + ' Cup Standings (Local Session)');
        } else {
          statusEl.textContent = online ? 'Top 10 Elf Bowling Scores (Live Firebase)' : 'Offline / Local Session Scores';
        }
      }

      _renderScoreRows(
        document.getElementById('score-list'),
        activeScores,
        m.highlightId,
        showingCup ? state.cupCode : null
      );
    }

    function closeScoreModal() {
      state.modal = null;
      state.cupCreateOpen = false;
      syncScoreModalDom();
      syncDomControls();
      if (canvas && typeof canvas.focus === 'function') {
        canvas.focus();
      }
    }

    function openScoreModal() {
      var canSubmit = state.screen === 'GAME_OVER' && !state.registeredCurrentGame;
      state.cupCreateOpen = false;
      if (state.cupCode) {
        state.scoreBoardTab = 'cup';
      }
      state.modal = {
        type: 'scores',
        canSubmit: canSubmit,
        registeredThisGame: state.registeredCurrentGame,
        loading: true,
        submitting: false,
        justSubmitted: false,
        skippedRemoteCheat: false,
        copiedNotice: false,
        error: null,
        highlightId: null
      };
      trackAnalytics('leaderboard_open', { screen: state.screen });
      syncScoreModalDom();

      if (canSubmit && typeof document !== 'undefined') {
        var nameInput = document.getElementById('score-name-input');
        if (nameInput) {
          if (!nameInput.value) {
            var savedName = loadSavedPlayerName();
            if (savedName) {
              var maxLen = state.cupCode ? Math.max(1, 18 - ('[' + state.cupCode + '] ').length) : 18;
              nameInput.value = savedName.slice(0, maxLen);
            }
          }
          if (typeof nameInput.focus === 'function') {
            nameInput.focus();
          }
        }
      }

      refreshModalScores();
    }

    function registerCurrentScore(playerName) {
      if (state.registeredCurrentGame) return Promise.resolve(null);
      var stats = computeGameStats();
      savePlayerName(playerName);

      var cleanName;
      if (state.cupCode && fb && typeof fb.formatCupName === 'function') {
        cleanName = fb.formatCupName(playerName, state.cupCode);
      } else if (fb && typeof fb.sanitizeName === 'function') {
        cleanName = fb.sanitizeName(playerName);
      } else {
        cleanName = String(playerName || '').trim().slice(0, 18) || 'Elf Bowler';
      }

      var skipRemote = !!state.cheatedThisGame;
      state.registeredCurrentGame = true;

      // Optimistic local update so synchronous tests and instant UI see the entry right away
      var tempEntry = {
        id: 'pending-' + Date.now(),
        name: cleanName,
        score: stats.score,
        strikes: stats.strikes,
        spares: stats.spares,
        createdAtMs: Date.now()
      };
      if (!fb) {
        state.sessionScores.push(tempEntry);
        state.sessionScores.sort(function (a, b) { return b.score - a.score; });
        if (state.sessionScores.length > 10) state.sessionScores.length = 10;
      }

      if (state.modal && state.modal.type === 'scores') {
        state.modal.registeredThisGame = true;
        state.modal.canSubmit = false;
        state.modal.submitting = !!fb;
        state.modal.loading = false;
        state.modal.justSubmitted = !fb;
        state.modal.skippedRemoteCheat = skipRemote;
        state.modal.highlightId = tempEntry.id;
        syncScoreModalDom();
      }
      syncDomControls();

      if (!fb || typeof fb.submitScore !== 'function') {
        return Promise.resolve({ mode: 'local', skippedRemoteCheat: skipRemote, entry: tempEntry, scores: state.sessionScores });
      }

      // Immediately update sessionScores synchronously via local cache too
      state.sessionScores = fb.getLocalScores(10);
      var syncSnapshot = fb.submitScore({
        name: cleanName,
        score: stats.score,
        strikes: stats.strikes,
        spares: stats.spares
      }, { skipRemote: skipRemote });
      state.sessionScores = fb.getLocalScores(10);
      if (state.cupCode && typeof fb.stripCupPrefix === 'function') {
        state.cupScores = fb.getLocalScores(50).filter(function (row) {
          return fb.stripCupPrefix(row.name, state.cupCode).matched;
        }).slice(0, 10);
      }

      return syncSnapshot.then(function (res) {
        if (res && res.scores) {
          state.sessionScores = res.scores;
        }
        var postCupRefresh = (state.cupCode && typeof fb.fetchCupScores === 'function')
          ? fb.fetchCupScores(state.cupCode, 10).then(function (cupRes) {
              if (cupRes && cupRes.scores) state.cupScores = cupRes.scores;
            })
          : Promise.resolve();

        return postCupRefresh.then(function () {
          if (state.modal && state.modal.type === 'scores') {
            state.modal.submitting = false;
            state.modal.justSubmitted = true;
            state.modal.skippedRemoteCheat = !!(res && res.skippedRemoteCheat);
            state.modal.highlightId = res && res.entry ? res.entry.id : null;
            state.modal.error = res && res.error ? res.error : null;
            syncScoreModalDom();
          }
          return res;
        });
      });
    }

    function _finishThrowImpact(ts) {
      var res = ElfBowl.Physics.resolvePinImpact({
        pins: state.world.pins,
        u: ts.u,
        lockedCone: ts.lockedCone,
        cheats: state.cheats,
        headDodgeUsed: state.headDodgeUsedThisGame
      });

      if (ts.reindeerBonked || ts.rabbitHit) {
        res = { knockedIds: [], headDodged: false, dodgeType: null, isGutter: false };
      }

      if (res.headDodged) {
        state.headDodgeUsedThisGame = true;
      }

      var knockedSet = {};
      for (var i = 0; i < res.knockedIds.length; i++) {
        knockedSet[res.knockedIds[i]] = true;
      }

      for (var p = 0; p < state.world.pins.length; p++) {
        var pin = state.world.pins[p];
        if (pin.standing && knockedSet[pin.id]) {
          ElfBowl.Entities.knockDownPin(pin, ts.u >= 0 ? 1 : -1);
        } else if (pin.standing && res.headDodged && pin.id === 1) {
          pin.state = res.dodgeType === 'splits' ? 'dodge_splits' : 'dodge_sidestep';
        } else if (pin.standing) {
          pin.state = 'idle';
        }
      }

      if (res.knockedIds.length > 0) {
        audio.playSfx('sfx_pin_crash');
        triggerHaptic('crash');
      } else if (res.isGutter) {
        audio.playSfx('sfx_gutter_groan');
        triggerHaptic('heavy');
      }

      var rollResult = scorer.recordRoll(res.knockedIds.length);
      state.lastRollResult = rollResult;

      // Consume one-shot cheats (Strike Lock stays active if toggled on until toggled off)
      state.cheats.split = false;
      state.cheats.reindeer = false;
      state.cheats.frog = false;
      state.cheats.gutter = false;

      // Santa & Elf outcome reactions
      var holdDuration = 1.4;
      if (rollResult.isStrike || rollResult.isSpare) {
        state.world.santa.pose = 'back_celebrate';
        audio.playVoice('vo_santa_hohoho');
        triggerHaptic('strike');
        holdDuration = 2.0;
      } else if (res.headDodged) {
        state.world.santa.pose = 'front_annoyed';
        audio.playVoice('vo_elf_whos_your_daddy');
        holdDuration = 2.2;
      } else if (ts.reindeerBonked || ts.rabbitHit) {
        state.world.santa.pose = 'front_annoyed';
        holdDuration = 1.8;
      } else if (res.isGutter) {
        state.world.santa.pose = 'front_annoyed';
        audio.playVoice('vo_elf_gutterball');
        holdDuration = 2.0;
      } else if (rollResult.frameComplete && !rollResult.isStrike && !rollResult.isSpare &&
                 scorer.standingPinsCount > 0 && scorer.standingPinsCount <= 3) {
        state.world.santa.pose = 'front_annoyed';
        audio.playVoice('vo_elf_all_the_balls');
        holdDuration = 2.2;
      } else if (res.knockedIds.length >= 6) {
        state.world.santa.pose = 'front_happy';
      } else {
        state.world.santa.pose = 'front_annoyed';
        if (Math.random() < 0.45 && scorer.standingPinsCount > 0) {
          audio.playVoice('vo_elf_laugh');
        }
      }

      state.phase = 'POST_THROW_REACTION';
      state.phaseTimer = 0;
      state.reactionHoldDuration = holdDuration;
      state.throwState = null;
    }

    function _updateWildlife(dt) {
      var w = state.world;
      if (w.reindeer.active && !w.reindeer.ko && w.reindeer.entering) {
        w.reindeer.x += 54 * dt;
        if (w.reindeer.x >= 62) {
          w.reindeer.x = 62;
          w.reindeer.entering = false;
        }
      }

      if (w.frog.active && !w.frog.squashed) {
        w.frog.x += w.frog.vx * dt;
        w.frog.croakTimer += dt;
        if (w.frog.croakTimer >= 1.3) {
          w.frog.croakTimer = 0;
          audio.playSfx('sfx_frog_croak');
        }
        if (w.frog.x > 410) {
          w.frog.active = false;
        }
      }

      if (w.frog.squashed && !w.hawk.active) {
        w.frog.splatTimer += dt;
        if (w.frog.splatTimer >= 1.2) {
          spawnWildlife('hawk');
        }
      }

      if (w.hawk.active) {
        w.hawk.timer += dt;
        if (w.hawk.phase === 'dive') {
          var tx = w.frog.splatX || 199;
          var ty = w.frog.splatY || 382;
          w.hawk.x += (tx - w.hawk.x) * Math.min(1, dt * 4.5);
          w.hawk.y += (ty - w.hawk.y) * Math.min(1, dt * 4.5);
          if (Math.hypot(w.hawk.x - tx, w.hawk.y - ty) < 18 || w.hawk.timer > 0.65) {
            w.hawk.phase = 'carry';
            w.hawk.carryingFrog = true;
            w.frog.squashed = false;
            w.frog.active = false;
          }
        } else {
          w.hawk.x += 210 * dt;
          w.hawk.y -= 170 * dt;
          if (w.hawk.y < -60 || w.hawk.x > 440) {
            w.hawk.active = false;
          }
        }
      }

      if (w.rabbit.active) {
        if (w.rabbit.phase === 'hop_in') {
          w.rabbit.x += w.rabbit.vx * dt;
          if (w.rabbit.x >= 195 && !w.rabbit.poopDropped) {
            if (Math.random() < 0.5) {
              w.rabbit.phase = 'squat';
              w.rabbit.squatTimer = 0;
            } else {
              w.rabbit.poopDropped = true;
              w.rabbit.phase = 'hop_out';
            }
          } else if (w.rabbit.x > 415 || w.rabbit.x < -35) {
            w.rabbit.active = false;
          }
        } else if (w.rabbit.phase === 'squat') {
          w.rabbit.squatTimer += dt;
          if (w.rabbit.squatTimer >= 0.8) {
            w.rabbit.poopDropped = true;
            w.poopDecal.active = true;
            w.poopDecal.x = w.rabbit.x;
            w.poopDecal.y = w.rabbit.y + 2;
            w.rabbit.phase = 'hop_out';
          }
        } else {
          w.rabbit.x += w.rabbit.vx * dt;
          if (w.rabbit.x > 415 || w.rabbit.x < -35) {
            w.rabbit.active = false;
          }
        }
      }
    }

    function _updateActiveGag(dt) {
      var gag = state.activeGag;
      if (!gag) return;
      gag.phaseTimer += dt;

      if (gag.type === 'moon') {
        if (gag.phaseTimer >= 0.35 && gag.slapCount < 4) {
          var targetSlaps = Math.floor((gag.phaseTimer - 0.35) / 0.25) + 1;
          if (targetSlaps > gag.slapCount && gag.slapCount < 4) {
            gag.slapCount++;
            audio.playSfx('sfx_moon_slap');
          }
        }
        if (gag.phaseTimer >= 1.5 && !gag.fartFired) {
          gag.fartFired = true;
          audio.playSfx('sfx_fart');
          audio.playVoice('vo_elf_laugh');
        }
      } else if (gag.type === 'fart') {
        if (gag.phaseTimer >= 0.45 && !gag.fartFired) {
          gag.fartFired = true;
          audio.playSfx('sfx_fart');
          var farterPin = null;
          for (var fpIdx = 0; fpIdx < state.world.pins.length; fpIdx++) {
            if (state.world.pins[fpIdx].id === gag.farterId) {
              farterPin = state.world.pins[fpIdx];
              break;
            }
          }
          var fc = state.world.fartCloud;
          fc.active = true;
          fc.timer = 0;
          fc.pinId = farterPin ? farterPin.id : null;
          if (farterPin && farterPin.rightX > 690) {
            fc.flipX = true;
            fc.x = farterPin.rightX - 38;
            fc.y = farterPin.rightY - 46;
          } else {
            fc.flipX = false;
            fc.x = farterPin ? farterPin.rightX + 38 : 638;
            fc.y = farterPin ? farterPin.rightY - 46 : 368;
          }
        }
        if (gag.phaseTimer >= 0.95 && !gag.blamed) {
          gag.blamed = true;
          audio.playVoice('vo_elf_elliot_farted');
          for (var i = 0; i < state.world.pins.length; i++) {
            var p = state.world.pins[i];
            if (p.standing && p.id !== gag.farterId) {
              p.state = 'nose_pinch';
            }
          }
        }
      } else if (gag.type === 'dance') {
        if (gag.phaseTimer >= 4.2) {
          audio.stopBgm();
          for (var j = 0; j < state.world.pins.length; j++) {
            if (state.world.pins[j].standing) {
              state.world.pins[j].state = 'idle';
            }
          }
          state.activeGag = null;
        }
      }
    }

    function step(totalDt) {
      totalDt = Math.max(0, totalDt || 0);
      if (totalDt === 0) return;
      while (totalDt > 0.05) {
        _stepFixed(0.05);
        totalDt -= 0.05;
      }
      _stepFixed(totalDt);
    }

    function _stepFixed(dt) {
      dt = Math.min(0.05, Math.max(0, dt));
      state.globalTime += dt;
      state.stateTimer += dt;
      state.phaseTimer += dt;

      if (state.toast) {
        state.toast.timer -= dt;
        if (state.toast.timer <= 0) state.toast = null;
      }

      ElfBowl.Entities.updateSnowflakes(state.world.snowflakes, dt);
      ElfBowl.Entities.updatePinTumbles(state.world, dt);
      ElfBowl.Entities.updateParticles(state.world, dt);

      if (state.screen === 'SPLASH_MATURE') {
        if (state.stateTimer >= 1.0 && !state.splashZapsPlayed[0]) {
          state.splashZapsPlayed[0] = true;
          audio.playSfx('sfx_splash_zap');
        }
        if (state.stateTimer >= 3.5 && !state.splashZapsPlayed[1]) {
          state.splashZapsPlayed[1] = true;
          audio.playSfx('sfx_splash_zap');
        }
        if (state.stateTimer >= 5.5) {
          setScreen('TITLE');
        }
        return;
      }

      if (state.screen === 'TITLE' || state.screen === 'RULES') {
        var speed = state.screen === 'RULES' ? 24 : 28;
        var lines = state.screen === 'RULES' ? ElfBowl.RULES_LINES : ElfBowl.STORY_LINES;
        var lh = state.screen === 'RULES' ? 21 : 22;
        var totalHeight = lines.length * lh;
        if (state.scrollPauseTimer > 0) {
          state.scrollPauseTimer -= dt;
          if (state.scrollPauseTimer <= 0) {
            state.scrollTextY = 464;
          }
        } else {
          state.scrollTextY -= speed * dt;
          if (state.scrollTextY + totalHeight < 258) {
            state.scrollPauseTimer = 2.0;
          }
        }
        return;
      }

      if (state.screen === 'GAME_OVER') {
        state.finaleHookTimer += dt;
        if (state.finaleHookTimer >= 6.8) {
          state.finaleHookTimer = 0;
          audio.playVoice('vo_elf_elf_baby');
        }
        return;
      }

      // GAMEPLAY phases
      _updateWildlife(dt);

      if (state.phase === 'PINSETTER_DEPLOY') {
        var plan = state.pinsetterDeployPlan;
        var ps = state.world.pinsetter;
        if (!plan.clawsDownSoundPlayed) {
          plan.clawsDownSoundPlayed = true;
          audio.playSfx('sfx_pinsetter_whirr');
          var currFrame = scorer.getCurrentFrameNumber();
          if (
            currFrame - state.lastHurtsFrame >= 3 &&
            state.globalTime - state.lastHurtsTime >= 25 &&
            Math.random() < 0.25
          ) {
            state.lastHurtsFrame = currFrame;
            state.lastHurtsTime = state.globalTime;
            audio.playVoice('vo_elf_hurts');
          }
        }

        if (state.phaseTimer < plan.dropDur) {
          var dp = state.phaseTimer / plan.dropDur;
          ps.clawY = -220 * (1 - dp);
          ps.clawsOpen = false;
          for (var i = 0; i < state.world.pins.length; i++) {
            state.world.pins[i].hoistOffsetY = ps.clawY;
          }
        } else if (state.phaseTimer < plan.dropDur + plan.tugDur) {
          ps.clawY = 0;
          for (var j = 0; j < state.world.pins.length; j++) {
            state.world.pins[j].hoistOffsetY = 0;
          }
          var tugElapsed = state.phaseTimer - plan.dropDur;
          if (tugElapsed < 1.5) {
            var tugIndex = Math.floor(tugElapsed / 0.5) + 1;
            if (tugIndex > plan.tugsPlayed && tugIndex <= 3) {
              plan.tugsPlayed = tugIndex;
              audio.playSfx('sfx_claw_tug');
            }
            var localTug = (tugElapsed % 0.5) / 0.5;
            ps.stuckPinId = plan.stuckPinId;
            ps.tugOffsetY = -Math.sin(localTug * Math.PI) * 18;
            var stuckPin = state.world.pins.find(function (p) { return p.id === plan.stuckPinId; });
            if (stuckPin) stuckPin.hoistOffsetY = ps.tugOffsetY;
          } else if (!plan.resolved) {
            plan.resolved = true;
            ps.tugOffsetY = 0;
            var targetPin = state.world.pins.find(function (p) { return p.id === plan.stuckPinId; });
            audio.playSfx('sfx_claw_pop_safe');
            if (targetPin) targetPin.hoistOffsetY = 0;
          }
        } else if (state.phaseTimer < plan.dropDur + plan.tugDur + plan.retractDur) {
          var rp = (state.phaseTimer - plan.dropDur - plan.tugDur) / plan.retractDur;
          ps.clawsOpen = true;
          ps.clawY = -220 * rp;
          for (var k = 0; k < state.world.pins.length; k++) {
            state.world.pins[k].hoistOffsetY = 0;
          }
        } else {
          ps.clawY = -220;
          ps.stuckPinId = null;
          enterAimingIdle();
        }
        return;
      }

      if (state.phase === 'AIMING_IDLE') {
        aim.update(dt);

        if (state.idleGagScheduled && !state.idleGagFired && state.phaseTimer >= 1.2) {
          state.idleGagFired = true;
          var chosen = ElfBowl.Entities.pickWeightedGag();
          state.activeGag = ElfBowl.Entities.applyElfGag(state.world, chosen, audio);
        }
        _updateActiveGag(dt);

        state.impatienceTimer += dt;
        if (state.impatienceStage === 0 && state.impatienceTimer >= 5.0) {
          state.impatienceStage = 1;
          audio.playVoice('vo_elf_slow_christmas');
        } else if (state.impatienceStage === 1 && state.impatienceTimer >= 9.5) {
          state.impatienceStage = 2;
          state.impatienceTimer = 0;
          audio.playVoice('vo_elf_throw_already');
        } else if (state.impatienceStage >= 2 && state.impatienceTimer >= 6.0) {
          state.impatienceTimer = 0;
          state.impatienceStage++;
          audio.playVoice(state.impatienceStage % 2 === 0 ? 'vo_elf_slow_christmas' : 'vo_elf_throw_already');
        }
        return;
      }

      if (state.phase === 'BALL_THROWING') {
        var ts = state.throwState;
        var dur = ElfBowl.Physics.TRAVEL_DURATION;
        var p = Math.min(1, state.phaseTimer / dur);
        state.world.santa.throwProgress = p;

        if (ts.rabbitHit && ts.rabbitDeflectTimer < 0.16) {
          ts.rabbitDeflectTimer = Math.min(0.16, ts.rabbitDeflectTimer + dt);
          var deflectP = ts.rabbitDeflectTimer / 0.16;
          ts.u = ts.rabbitDeflectFromU + (ts.rabbitDeflectToU - ts.rabbitDeflectFromU) * deflectP;
        }

        ts.leftBall = ElfBowl.Physics.computeLeftBallPosition(p, ts.u, ts.reindeerShot);

        if (ts.reindeerShot && state.phaseTimer >= ElfBowl.Physics.REINDEER_HIT_T && !ts.reindeerBonked) {
          ts.reindeerBonked = true;
          state.world.reindeer.ko = true;
          audio.playSfx('sfx_reindeer_bonk');
          audio.playVoice('vo_reindeer_groan');
          triggerHaptic('heavy');
          _finishThrowImpact(ts);
          return;
        }

        // Frog collision (cheats override interference)
        var cheatActive = state.cheats.strike || state.cheats.split || state.cheats.gutter;
        if (!ts.frogDeflected && state.world.frog.active && !state.world.frog.squashed) {
          var hitFrog = Math.abs(ts.leftBall.x - state.world.frog.x) < 26 &&
                        Math.abs(ts.leftBall.y - state.world.frog.y) < 22;
          if (!hitFrog && state.cheats.frog && Math.abs(ts.leftBall.y - state.world.frog.y) < 22) {
            hitFrog = true;
            ts.leftBall.x = state.world.frog.x;
          }
          if (hitFrog) {
            ts.frogDeflected = true;
            state.world.frog.squashed = true;
            state.world.frog.splatX = state.world.frog.x;
            state.world.frog.splatY = state.world.frog.y;
            state.world.frog.splatTimer = 0;
            audio.playSfx('sfx_frog_splat');
            triggerHaptic('heavy');
            if (!cheatActive) {
              ts.u += (ts.u >= 0 ? 0.12 : -0.12);
            }
          }
        }

        // Rabbit collision — deflect ball smoothly into the gutter without ending the throw early
        if (!cheatActive && !ts.rabbitHit && state.world.rabbit.active) {
          if (Math.abs(ts.leftBall.x - state.world.rabbit.x) < 26 &&
              Math.abs(ts.leftBall.y - state.world.rabbit.y) < 22) {
            ts.rabbitHit = true;
            ts.rabbitDeflectFromU = ts.u;
            ts.rabbitDeflectToU = ts.u >= 0 ? 1.2 : -1.2;
            ts.rabbitDeflectTimer = 0;
            audio.playSfx('sfx_reindeer_bonk');
            triggerHaptic('heavy');
            state.world.rabbit.phase = 'hop_out';
            state.world.rabbit.vx = ts.u >= 0 ? -210 : 210;
          }
        }

        // Poop slip — disappears on first hit (one-time hazard)
        if (!ts.poopSlipped && state.world.poopDecal.active) {
          if (Math.abs(ts.leftBall.x - state.world.poopDecal.x) < 22 &&
              Math.abs(ts.leftBall.y - state.world.poopDecal.y) < 18) {
            ts.poopSlipped = true;
            state.world.poopDecal.active = false;
            if (!cheatActive) {
              ts.u += (Math.random() < 0.5 ? -0.18 : 0.18);
            }
          }
        }

        // Right panel handoff at p = 0.62
        if (p >= ElfBowl.Physics.HANDOFF_P && !ts.reindeerShot) {
          ts.rightBall = ElfBowl.Physics.computeRightBallPosition(p, ts.u);
        }

        // Pre-impact panic at p = 0.80
        if (p >= ElfBowl.Physics.PANIC_P && !ts.panicTriggered && !ts.reindeerShot && !ElfBowl.Physics.isGutterU(ts.u)) {
          ts.panicTriggered = true;
          var anyMooning = false;
          for (var k = 0; k < state.world.pins.length; k++) {
            var pin = state.world.pins[k];
            if (pin.standing && pin.state === 'moon') anyMooning = true;
            if (pin.standing && pin.state !== 'moon') {
              pin.state = 'panic';
            }
          }
          if (!anyMooning) {
            audio.playVoice('vo_elf_scream');
          }
        }

        if (p >= 1) {
          _finishThrowImpact(ts);
        }
        return;
      }

      if (state.phase === 'POST_THROW_REACTION') {
        if (state.phaseTimer >= (state.reactionHoldDuration || 1.4)) {
          var res = state.lastRollResult;
          if (res && res.gameOver) {
            state.phase = 'PINSETTER_END_CLEAR';
            state.phaseTimer = 0;
            state.sweepSfxPlayed = false;
          } else if (res && res.needsFreshRack) {
            state.phase = 'PINSETTER_END_CLEAR';
            state.phaseTimer = 0;
            state.sweepSfxPlayed = false;
          } else {
            state.phase = 'PINSETTER_MID_CLEAR';
            state.phaseTimer = 0;
            state.midClearSfx = [false, false];
          }
        }
        return;
      }

      if (state.phase === 'PINSETTER_MID_CLEAR') {
        var mps = state.world.pinsetter;
        if (state.phaseTimer < 0.65) {
          if (!state.midClearSfx[0]) {
            state.midClearSfx[0] = true;
            audio.playSfx('sfx_pinsetter_whirr');
          }
          var mp = state.phaseTimer / 0.65;
          mps.clawY = mp < 0.4 ? -220 * (1 - mp / 0.4) : 0;
          mps.clawsOpen = false;
          var hoist = mp < 0.4 ? 0 : -145 * ((mp - 0.4) / 0.6);
          for (var a = 0; a < state.world.pins.length; a++) {
            if (state.world.pins[a].standing) {
              state.world.pins[a].hoistOffsetY = hoist;
            }
          }
          mps.clawY = hoist;
        } else if (state.phaseTimer < 1.50) {
          if (!state.midClearSfx[1]) {
            state.midClearSfx[1] = true;
            audio.playSfx('sfx_sweep_bar');
          }
          mps.clawY = -145;
          mps.sweepActive = true;
          var sp = (state.phaseTimer - 0.65) / 0.85;
          mps.sweepY = 460 - sp * 220;
          for (var b = 0; b < state.world.pins.length; b++) {
            var pinB = state.world.pins[b];
            if (!pinB.standing && mps.sweepY <= pinB.rightY + 20) {
              pinB.swept = true;
            }
          }
        } else if (state.phaseTimer < 2.10) {
          mps.sweepActive = false;
          var lp = (state.phaseTimer - 1.50) / 0.60;
          var back = lp < 0.6 ? -145 * (1 - lp / 0.6) : 0;
          mps.clawY = lp < 0.6 ? back : -220 * ((lp - 0.6) / 0.4);
          mps.clawsOpen = lp >= 0.6;
          for (var c = 0; c < state.world.pins.length; c++) {
            if (state.world.pins[c].standing) {
              state.world.pins[c].hoistOffsetY = back;
            }
          }
        } else {
          mps.clawY = -220;
          mps.sweepActive = false;
          enterAimingIdle();
        }
        return;
      }

      if (state.phase === 'PINSETTER_END_CLEAR') {
        var eps = state.world.pinsetter;
        if (!state.sweepSfxPlayed) {
          state.sweepSfxPlayed = true;
          audio.playSfx('sfx_sweep_bar');
        }
        eps.sweepActive = true;
        var esp = Math.min(1, state.phaseTimer / 0.85);
        eps.sweepY = 460 - esp * 230;
        for (var d = 0; d < state.world.pins.length; d++) {
          if (eps.sweepY <= state.world.pins[d].rightY + 20) {
            state.world.pins[d].swept = true;
          }
        }
        if (state.phaseTimer >= 0.85) {
          eps.sweepActive = false;
          if (scorer.gameOver) {
            state.phase = 'FINALE_OUTRO';
            state.phaseTimer = 0;
            state.finaleChimePlayed = false;
            state.world.santa.pose = 'front_happy';
            audio.playVoice('vo_santa_merry_xmas');
          } else {
            startPinsetterDeploy();
          }
        }
        return;
      }

      if (state.phase === 'FINALE_OUTRO') {
        if (state.phaseTimer >= 0.8 && !state.finaleChimePlayed) {
          state.finaleChimePlayed = true;
          audio.playSfx('sfx_gameover_chime');
        }
        if (state.phaseTimer >= 3.0) {
          setScreen('GAME_OVER');
        }
      }
    }

    function _hitTestBox(x, y, box) {
      return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
    }

    function handleCanvasClick(x, y) {
      audio.unlock();

      if (state.screen === 'SPLASH_MATURE') {
        skipSplash();
        return;
      }

      if (state.modal) {
        if (state.modal.type === 'scores') {
          if (!state.modal.registeredThisGame && _hitTestBox(x, y, { x: 225, y: 452, w: 165, h: 34 })) {
            audio.playSfx('sfx_ui_click');
            registerCurrentScore('Santa');
          } else {
            var closeX = state.modal.registeredThisGame ? 345 : 415;
            if (_hitTestBox(x, y, { x: closeX, y: 452, w: 130, h: 34 })) {
              audio.playSfx('sfx_ui_click');
              state.modal = null;
            }
          }
        }
        return;
      }

      if (state.screen === 'TITLE' || state.screen === 'RULES') {
        for (var i = 0; i < state.uiButtons.length; i++) {
          var b = state.uiButtons[i];
          if (_hitTestBox(x, y, b)) {
            audio.playSfx('sfx_ui_click');
            if (b.id === 'play') {
              startNewGame();
            } else if (b.id === 'rules') {
              setScreen(state.screen === 'RULES' ? 'TITLE' : 'RULES');
            } else if (b.id === 'scores') {
              openScoreModal();
            } else if (b.id === 'quit') {
              showToast('Thanks for playing Elf Bowling!', 1.8);
            }
            return;
          }
        }
        // Bottom-left idle elf or bottom-right picket elf -> "Click on me!"
        if ((x >= 72 && x <= 165 && y >= 390 && y <= 540) ||
            (x >= 625 && x <= 740 && y >= 360 && y <= 540)) {
          audio.playVoice('vo_elf_click_me', { overlap: true });
          showToast('Hey! Watch where you are clicking!', 1.5);
          return;
        }
        return;
      }

      if (state.screen === 'GAME_OVER') {
        for (var j = 0; j < state.uiButtons.length; j++) {
          var gb = state.uiButtons[j];
          if (_hitTestBox(x, y, gb)) {
            audio.playSfx('sfx_ui_click');
            if (gb.id === 'play') {
              startNewGame();
            } else if (gb.id === 'quit') {
              setScreen('TITLE');
            }
            return;
          }
        }
        if (_hitTestBox(x, y, { x: 520, y: 354, w: 236, h: 44 })) {
          audio.playSfx('sfx_ui_click');
          openScoreModal();
          return;
        }
        if (x >= 275 && x <= 525 && y >= 265 && y <= 415) {
          audio.playVoice('vo_elf_click_me', { overlap: true });
          showToast('Elf, Elf, Baby!', 1.4);
          return;
        }
        return;
      }

      if (state.screen === 'GAMEPLAY') {
        if (_hitTestBox(x, y, { x: 642, y: 84, w: 66, h: 26 })) {
          audio.playSfx('sfx_ui_click');
          audio.stopAll();
          setScreen('TITLE');
          return;
        }
        if (state.phase === 'AIMING_IDLE' && y > 180) {
          bowlBall();
        }
      }
    }

    function handleCanvasMove(x, y) {
      var prevHover = state.hoverButtonId;
      var nextHover = null;

      if (state.modal) {
        if (state.modal.type === 'scores') {
          if (!state.modal.registeredThisGame && _hitTestBox(x, y, { x: 225, y: 452, w: 165, h: 34 })) {
            nextHover = 'modal_register';
          } else {
            var cx = state.modal.registeredThisGame ? 345 : 415;
            if (_hitTestBox(x, y, { x: cx, y: 452, w: 130, h: 34 })) {
              nextHover = 'modal_close';
            }
          }
        }
      } else if (state.screen === 'GAMEPLAY') {
        if (_hitTestBox(x, y, { x: 642, y: 84, w: 66, h: 26 })) {
          nextHover = 'exit';
        }
      } else {
        for (var i = 0; i < state.uiButtons.length; i++) {
          if (_hitTestBox(x, y, state.uiButtons[i])) {
            nextHover = state.uiButtons[i].id;
            break;
          }
        }
        if (!nextHover && state.screen === 'GAME_OVER' && _hitTestBox(x, y, { x: 520, y: 354, w: 236, h: 44 })) {
          nextHover = 'register_score';
        }
      }

      if (nextHover && nextHover !== prevHover) {
        audio.playSfx('sfx_ui_hover');
      }
      state.hoverButtonId = nextHover;
    }

    function handleKeyDown(e) {
      audio.unlock();
      var key = (e.key || '').toLowerCase();

      var activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      var targetEl = e && e.target ? e.target : null;
      var inTextInput =
        (targetEl && (targetEl.id === 'score-name-input' || targetEl.id === 'cup-code-input')) ||
        (activeEl && (activeEl.id === 'score-name-input' || activeEl.id === 'cup-code-input'));
      if (state.modal && key === 'escape') {
        closeScoreModal();
        return;
      }
      if (inTextInput || state.modal) {
        return;
      }

      if (key === 'm' && !e.ctrlKey && !e.metaKey) {
        state.muted = audio.toggleMute();
        syncDomControls();
        showToast(state.muted ? 'Audio Muted' : 'Audio Enabled', 1.2);
        return;
      }

      if (state.screen === 'SPLASH_MATURE') {
        skipSplash();
        return;
      }

      // Cheat Hotkeys (Ctrl+X/S/D/F/G)
      if (e.ctrlKey || e.metaKey) {
        if (key === 'x') {
          if (e.preventDefault) e.preventDefault();
          state.cheats.strike = !state.cheats.strike;
          state.cheatedThisGame = true;
          syncDomControls();
          showToast(state.cheats.strike ? 'CHEAT: 300 STRIKE LOCK' : 'CHEAT: Strike Lock OFF', 1.8);
          return;
        }
        if (key === 's') {
          if (e.preventDefault) e.preventDefault();
          state.cheats.split = true;
          state.cheatedThisGame = true;
          showToast('CHEAT: 7-10 SPLIT ARMED', 1.8);
          return;
        }
        if (key === 'd') {
          if (e.preventDefault) e.preventDefault();
          state.cheats.reindeer = true;
          state.cheatedThisGame = true;
          if (state.screen === 'GAMEPLAY' && (!state.world.reindeer.active || state.world.reindeer.ko)) {
            spawnWildlife('reindeer');
          }
          showToast('CHEAT: KILL THE REINDEER', 1.8);
          if (state.screen === 'GAMEPLAY' && state.phase === 'AIMING_IDLE') {
            bowlBall(0);
          }
          return;
        }
        if (key === 'f') {
          if (e.preventDefault) e.preventDefault();
          state.cheats.frog = true;
          state.cheatedThisGame = true;
          if (state.screen === 'GAMEPLAY' && (!state.world.frog.active || state.world.frog.squashed)) {
            spawnWildlife('frog');
            state.world.frog.x = 199;
            state.world.frog.y = 382;
          }
          showToast('CHEAT: KILL THE FROG', 1.8);
          if (state.screen === 'GAMEPLAY' && state.phase === 'AIMING_IDLE') {
            bowlBall(7);
          }
          return;
        }
        if (key === 'g') {
          if (e.preventDefault) e.preventDefault();
          state.cheats.gutter = true;
          state.cheatedThisGame = true;
          showToast('CHEAT: INSTANT GUTTER', 1.8);
          if (state.screen === 'GAMEPLAY' && state.phase === 'AIMING_IDLE') {
            bowlBall(0);
          }
          return;
        }
      }

      // Shift+1..5 QA / Demo Gag Hotkeys
      if (e.shiftKey) {
        var gagKey = null;
        if (e.code === 'Digit1' || key === '!' || key === '1') gagKey = 'moon';
        else if (e.code === 'Digit2' || key === '@' || key === '2') gagKey = 'fart';
        else if (e.code === 'Digit3' || key === '#' || key === '3') gagKey = 'dance';
        else if (e.code === 'Digit4' || key === '$' || key === '4') gagKey = 'sign';
        else if (e.code === 'Digit5' || key === '%' || key === '5') gagKey = 'rabbit';
        if (gagKey) {
          if (e.preventDefault) e.preventDefault();
          triggerGag(gagKey);
          return;
        }
      }

      if (key === ' ' || e.code === 'Space') {
        if (e.preventDefault) e.preventDefault();
        if (state.screen === 'GAMEPLAY' && state.phase === 'AIMING_IDLE') {
          bowlBall();
        }
      }
    }

    function renderNow() {
      if (!canvas || typeof canvas.getContext !== 'function') return;
      var ctx = canvas.getContext('2d');
      if (!ctx) return;
      renderer.render(ctx, state);
    }

    function _toCanvasCoords(ev) {
      var rect = canvas.getBoundingClientRect();
      var sx = rect.width > 0 ? 800 / rect.width : 1;
      var sy = rect.height > 0 ? 600 / rect.height : 1;
      return {
        x: (ev.clientX - rect.left) * sx,
        y: (ev.clientY - rect.top) * sy
      };
    }

    function bindDomEvents() {
      if (!canvas || typeof document === 'undefined') return;
      var lastTouchTapMs = 0;
      canvas.addEventListener('touchstart', function (ev) {
        if (!ev || !ev.changedTouches || !ev.changedTouches[0]) return;
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        lastTouchTapMs = Date.now();
        audio.unlock();
        var pt = _toCanvasCoords(ev.changedTouches[0]);
        handleCanvasClick(pt.x, pt.y);
      }, { passive: false });
      canvas.addEventListener('click', function (ev) {
        if (Date.now() - lastTouchTapMs < 450) return;
        var pt = _toCanvasCoords(ev);
        handleCanvasClick(pt.x, pt.y);
      });
      canvas.addEventListener('mousemove', function (ev) {
        var pt = _toCanvasCoords(ev);
        handleCanvasMove(pt.x, pt.y);
      });
      global.addEventListener('keydown', handleKeyDown);

      var muteBtn = document.getElementById('btn-mute');
      if (muteBtn) {
        muteBtn.addEventListener('click', function () {
          audio.unlock();
          state.muted = audio.toggleMute();
          syncDomControls();
          muteBtn.blur();
          canvas.focus();
        });
      }

      var thumbBtn = document.getElementById('mobile-thumb-btn');
      if (thumbBtn) {
        var lastThumbTouchMs = 0;
        var handleThumbAction = function () {
          audio.unlock();
          if (state.modal) return;
          if (state.screen === 'SPLASH_MATURE') {
            skipSplash();
          } else if (state.screen === 'TITLE' || state.screen === 'RULES') {
            audio.playSfx('sfx_ui_click');
            startNewGame();
          } else if (state.screen === 'GAMEPLAY') {
            if (state.phase === 'AIMING_IDLE') {
              bowlBall();
            }
          } else if (state.screen === 'GAME_OVER') {
            audio.playSfx('sfx_ui_click');
            openScoreModal();
          }
        };
        thumbBtn.addEventListener('touchstart', function (ev) {
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          lastThumbTouchMs = Date.now();
          handleThumbAction();
        }, { passive: false });
        thumbBtn.addEventListener('click', function () {
          if (Date.now() - lastThumbTouchMs < 450) return;
          handleThumbAction();
        });
      }

      var closeBtn = document.getElementById('btn-score-close');
      var doneBtn = document.getElementById('btn-score-done');
      var scoreOverlay = document.getElementById('score-modal');
      var scoreForm = document.getElementById('score-submit-bar');
      var scoreNameInput = document.getElementById('score-name-input');
      var tabCupBtn = document.getElementById('btn-tab-cup');
      var tabGlobalBtn = document.getElementById('btn-tab-global');
      var cupCreateBtn = document.getElementById('btn-cup-create');
      var cupCreateBar = document.getElementById('cup-create-bar');
      var cupCodeInput = document.getElementById('cup-code-input');
      var cupCancelBtn = document.getElementById('btn-cup-cancel');
      var cupShareBtn = document.getElementById('btn-cup-share');

      if (closeBtn) {
        closeBtn.addEventListener('click', function () {
          audio.playSfx('sfx_ui_click');
          closeScoreModal();
        });
      }
      if (doneBtn) {
        doneBtn.addEventListener('click', function () {
          audio.playSfx('sfx_ui_click');
          closeScoreModal();
        });
      }
      if (scoreOverlay) {
        scoreOverlay.addEventListener('click', function (ev) {
          if (ev && ev.target === scoreOverlay) {
            closeScoreModal();
          }
        });
      }
      if (scoreForm) {
        scoreForm.addEventListener('submit', function (ev) {
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          audio.unlock();
          audio.playSfx('sfx_ui_click');
          var rawName = scoreNameInput && typeof scoreNameInput.value === 'string' ? scoreNameInput.value : '';
          registerCurrentScore(rawName);
        });
      }
      if (tabCupBtn) {
        tabCupBtn.addEventListener('click', function () {
          if (!state.cupCode) return;
          audio.playSfx('sfx_ui_click');
          state.scoreBoardTab = 'cup';
          refreshModalScores();
        });
      }
      if (tabGlobalBtn) {
        tabGlobalBtn.addEventListener('click', function () {
          audio.playSfx('sfx_ui_click');
          state.scoreBoardTab = 'global';
          refreshModalScores();
        });
      }
      if (cupCreateBtn) {
        cupCreateBtn.addEventListener('click', function () {
          audio.playSfx('sfx_ui_click');
          state.cupCreateOpen = !state.cupCreateOpen;
          syncScoreModalDom();
          if (state.cupCreateOpen && cupCodeInput && typeof cupCodeInput.focus === 'function') {
            cupCodeInput.value = state.cupCode || '';
            cupCodeInput.focus();
          }
        });
      }
      if (cupCancelBtn) {
        cupCancelBtn.addEventListener('click', function () {
          state.cupCreateOpen = false;
          syncScoreModalDom();
        });
      }
      if (cupCreateBar) {
        cupCreateBar.addEventListener('submit', function (ev) {
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          audio.playSfx('sfx_ui_click');
          var rawCode = cupCodeInput && typeof cupCodeInput.value === 'string' ? cupCodeInput.value : '';
          var created = setCupCode(rawCode);
          if (!created) {
            if (state.modal && state.modal.type === 'scores') {
              state.modal.error = 'Cup code must be 2–5 letters or numbers (e.g. XMAS, ACME).';
              syncScoreModalDom();
            }
          } else {
            showToast('JOINED #' + created + ' GROUP CUP!', 2.0);
          }
        });
      }
      if (cupShareBtn) {
        cupShareBtn.addEventListener('click', function () {
          audio.playSfx('sfx_ui_click');
          var text = buildShareStandingsText();
          copyTextToClipboard(text, function (ok) {
            if (state.modal && state.modal.type === 'scores') {
              state.modal.copiedNotice = true;
              cupShareBtn.textContent = ok ? '✅ Copied Standings & Invite!' : '📋 Standings Ready!';
              setTimeout(function () {
                if (state.modal && state.modal.type === 'scores') {
                  state.modal.copiedNotice = false;
                  syncScoreModalDom();
                }
              }, 2200);
            }
            showToast(ok ? 'Copied Standings & Invite!' : 'Share link ready!', 2.0);
          });
        });
      }

      syncDomControls();
      syncScoreModalDom();
    }

    var rafId = null;
    var lastTs = null;
    function startLoop() {
      if (typeof global.requestAnimationFrame !== 'function') return;
      function frame(ts) {
        if (lastTs === null) lastTs = ts;
        var dt = Math.min(0.05, (ts - lastTs) / 1000);
        lastTs = ts;
        step(dt);
        renderNow();
        rafId = global.requestAnimationFrame(frame);
      }
      rafId = global.requestAnimationFrame(frame);
    }

    function stopLoop() {
      if (rafId !== null && typeof global.cancelAnimationFrame === 'function') {
        global.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    updateUiButtons();

    return {
      state: state,
      audio: audio,
      renderer: renderer,
      step: step,
      renderNow: renderNow,
      bindDomEvents: bindDomEvents,
      startLoop: startLoop,
      stopLoop: stopLoop,
      handleCanvasClick: handleCanvasClick,
      handleCanvasMove: handleCanvasMove,
      handleKeyDown: handleKeyDown,
      setScreen: setScreen,
      api: {
        startNewGame: startNewGame,
        skipSplash: skipSplash,
        bowlBall: bowlBall,
        triggerGag: triggerGag,
        spawnWildlife: spawnWildlife,
        openScoreModal: openScoreModal,
        registerCurrentScore: registerCurrentScore,
        setCupCode: setCupCode,
        buildShareStandingsText: buildShareStandingsText,
        getScore: function () { return scorer.getTotalScore(); },
        renderNow: renderNow,
        step: step
      }
    };
  }

  ElfBowl.parseQueryParams = parseQueryParams;
  ElfBowl.createGameEngine = createGameEngine;

  // Auto-boot in browser
  if (typeof document !== 'undefined') {
    var boot = function () {
      var canvas = document.getElementById('game-canvas');
      if (!canvas) return;
      var engine = createGameEngine(canvas);
      engine.bindDomEvents();
      engine.renderNow();
      engine.startLoop();
      var bootLoader = document.getElementById('boot-loader');
      if (bootLoader) bootLoader.hidden = true;
      global.__ELF_BOWLING__ = {
        state: engine.state,
        api: engine.api,
        engine: engine
      };
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
