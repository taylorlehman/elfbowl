'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

// Expected asset keys from research/game_design_spec.md (Sections 2 & 3)
const EXPECTED_GRAPHICS_KEYS = [
  // 2.2 Backgrounds
  'bg_title_finale',
  'bg_gameplay_split',
  // 2.3 Elf Pin Sprites
  'elf_idle',
  'elf_panic',
  'elf_dodge_sidestep',
  'elf_dodge_splits',
  'elf_tumble',
  'elf_knocked_down',
  'elf_moon',
  'elf_fart_strain',
  'elf_nose_pinch',
  'elf_fart_cloud',
  'elf_sign_local',
  'elf_sign_santasux',
  'elf_sign_wages',
  'elf_dance',
  // 2.4 Pinsetter & Santa
  'pinsetter_claw',
  'pinsetter_sweep',
  'santa_back_peek',
  'santa_back_throw',
  'santa_back_celebrate',
  'santa_front_happy',
  'santa_front_annoyed',
  // 2.5 Wildlife & Hazards
  'frog_kalvin',
  'hawk_swoop',
  'reindeer_stand',
  'reindeer_ko',
  'rabbit_hop',
  'rabbit_poop',
  // 2.6 Props, Logos & UI
  'bowling_ball',
  'aim_cone',
  'ui_scoreboard_wood',
  'ui_christmas_bulb',
  'ui_pin_box',
  'ui_scroll',
  'logo_elf_bowling',
  'santa_medallion',
];

const EXPECTED_SOUNDS_KEYS = [
  // 3.2 Dialogue (17)
  'vo_santa_hohoho',
  'vo_santa_merry_xmas',
  'vo_elf_click_me',
  'vo_elf_hurts',
  'vo_elf_scream',
  'vo_elf_hey_santa',
  'vo_elf_laugh',
  'vo_elf_whos_your_daddy',
  'vo_elf_strain',
  'vo_elf_elliot_farted',
  'vo_elf_chant_wages',
  'vo_elf_gutterball',
  'vo_elf_all_the_balls',
  'vo_elf_slow_christmas',
  'vo_elf_throw_already',
  'vo_elf_elf_baby',
  'vo_reindeer_groan',
  // 3.3 Music / Fanfare (2)
  'bgm_elf_elf_baby',
  'sfx_gameover_chime',
  // 3.4 Sound Effects (18)
  'sfx_splash_zap',
  'sfx_ui_hover',
  'sfx_ui_click',
  'sfx_tooltip_chime',
  'sfx_ball_roll',
  'sfx_pin_crash',
  'sfx_gutter_groan',
  'sfx_pinsetter_whirr',
  'sfx_sweep_bar',
  'sfx_claw_tug',
  'sfx_claw_pop_safe',
  'sfx_moon_slap',
  'sfx_fart',
  'sfx_frog_croak',
  'sfx_frog_splat',
  'sfx_hawk_screech',
  'sfx_reindeer_bonk',
];

const results = [];
function runTest(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log(`PASS: ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.error(`FAIL: ${name}\n  ${err && err.stack ? err.stack : err}`);
  }
}

function readTextIfExists(relPath) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full, 'utf8');
}

function listFilesRecursive(dirRel, extFilter) {
  const fullDir = path.join(ROOT, dirRel);
  if (!fs.existsSync(fullDir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
    const rel = path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFilesRecursive(rel, extFilter));
    } else if (!extFilter || extFilter.test(entry.name)) {
      out.push(rel);
    }
  }
  return out.sort();
}

// 1. Security check: Zero API keys in browser deliverables
runTest('Zero API keys in browser files (index.html, styles.css, src/*, assets/*.js)', () => {
  const filesToScan = [
    'index.html',
    'styles.css',
    ...listFilesRecursive('src', /\.js$/i),
    ...listFilesRecursive('assets', /\.js$/i),
  ];
  const forbiddenPatterns = [
    /AQ\.Ab8[A-Za-z0-9_-]{10,}/,
    /AIza[0-9A-Za-z_-]{20,}/,
    /x-goog-api-key/i,
    /generativelanguage\.googleapis\.com/i,
  ];
  for (const rel of filesToScan) {
    const content = readTextIfExists(rel);
    assert(content !== null, `Missing expected browser file: ${rel}`);
    for (const pat of forbiddenPatterns) {
      assert(!pat.test(content), `Forbidden API key/endpoint pattern ${pat} found in ${rel}`);
    }
  }
  const secretKeyPatterns = [
    /AQ\.Ab8[A-Za-z0-9_-]{10,}/,
    /AIza[0-9A-Za-z_-]{20,}/,
  ];
  for (const rel of listFilesRecursive('tools', /\.py$/i)) {
    const content = readTextIfExists(rel);
    for (const pat of secretKeyPatterns) {
      assert(!pat.test(content), `Hardcoded API key pattern ${pat} found in ${rel}`);
    }
  }
});

// 2. Graphics & Sounds bundle validation
runTest('Asset bundles decode cleanly and contain every spec key', () => {
  const gfxCode = readTextIfExists('assets/graphics_bundle.js');
  const sfxCode = readTextIfExists('assets/sounds_bundle.js');
  assert(gfxCode, 'assets/graphics_bundle.js missing');
  assert(sfxCode, 'assets/sounds_bundle.js missing');

  const assetCtx = { window: {} };
  vm.createContext(assetCtx);
  vm.runInContext(gfxCode, assetCtx, { filename: 'assets/graphics_bundle.js' });
  vm.runInContext(sfxCode, assetCtx, { filename: 'assets/sounds_bundle.js' });

  const gfx = assetCtx.window.ELF_BOWL_GRAPHICS;
  const gfxMeta = assetCtx.window.ELF_BOWL_GRAPHICS_META;
  const sfx = assetCtx.window.ELF_BOWL_SOUNDS;

  assert(gfx && typeof gfx === 'object', 'window.ELF_BOWL_GRAPHICS missing');
  assert(gfxMeta && typeof gfxMeta === 'object', 'window.ELF_BOWL_GRAPHICS_META missing');
  assert(sfx && typeof sfx === 'object', 'window.ELF_BOWL_SOUNDS missing');

  for (const key of EXPECTED_GRAPHICS_KEYS) {
    assert(typeof gfx[key] === 'string', `Missing graphic key in ELF_BOWL_GRAPHICS: ${key}`);
    const match = gfx[key].match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
    assert(match, `Invalid image data URI for graphic key: ${key}`);
    const buf = Buffer.from(match[2], 'base64');
    assert(buf.length > 32, `Decoded image too small (${buf.length} bytes) for ${key}`);
    const meta = gfxMeta[key];
    assert(meta && typeof meta === 'object', `Missing ELF_BOWL_GRAPHICS_META for ${key}`);
    assert(Number.isFinite(meta.frameCount) && meta.frameCount >= 1, `Invalid frameCount for ${key}`);
    assert(Number.isFinite(meta.frameWidth) && meta.frameWidth > 0, `Invalid frameWidth for ${key}`);
    assert(Number.isFinite(meta.frameHeight) && meta.frameHeight > 0, `Invalid frameHeight for ${key}`);
    assert(Number.isFinite(meta.anchorX) && Number.isFinite(meta.anchorY), `Invalid anchor for ${key}`);
  }

  for (const key of EXPECTED_SOUNDS_KEYS) {
    assert(typeof sfx[key] === 'string', `Missing sound key in ELF_BOWL_SOUNDS: ${key}`);
    const match = sfx[key].match(/^data:audio\/([a-z0-9.+-]+);base64,(.+)$/i);
    assert(match, `Invalid audio data URI for sound key: ${key}`);
    const buf = Buffer.from(match[2], 'base64');
    assert(buf.length > 44, `Decoded audio too small (${buf.length} bytes) for ${key}`);
  }
});

// 3. Cross-check all graphic & sound keys referenced in src/*.js
runTest('Zero missing/mismatched asset keys referenced across src/*.js', () => {
  const gfxCode = readTextIfExists('assets/graphics_bundle.js');
  const sfxCode = readTextIfExists('assets/sounds_bundle.js');
  const assetCtx = { window: {} };
  vm.createContext(assetCtx);
  vm.runInContext(gfxCode, assetCtx);
  vm.runInContext(sfxCode, assetCtx);
  const gfxKeys = new Set(Object.keys(assetCtx.window.ELF_BOWL_GRAPHICS || {}));
  const sfxKeys = new Set(Object.keys(assetCtx.window.ELF_BOWL_SOUNDS || {}));

  const srcFiles = listFilesRecursive('src', /\.js$/i);
  assert(srcFiles.length >= 4, 'Expected src/*.js modules');

  const gfxPrefixes = /^(bg_|elf_|pinsetter_|santa_|frog_|hawk_|reindeer_|rabbit_|bowling_ball|aim_cone|ui_|logo_)/;
  const sfxPrefixes = /^(vo_|bgm_|sfx_)/;

  for (const rel of srcFiles) {
    const code = readTextIfExists(rel);
    const strLiterals = code.match(/['"`]([a-z0-9_]+)['"`]/g) || [];
    for (const raw of strLiterals) {
      const lit = raw.slice(1, -1);
      if (gfxPrefixes.test(lit) && !lit.endsWith('_')) {
        // Only enforce known manifest-style identifiers (ignore state names or UI labels if any)
        if (
          EXPECTED_GRAPHICS_KEYS.includes(lit) ||
          /^(bg_|elf_|pinsetter_|santa_back|santa_front|santa_medallion|frog_|hawk_|reindeer_|rabbit_|bowling_ball|aim_cone|ui_|logo_)/.test(lit)
        ) {
          assert(gfxKeys.has(lit), `Graphic key '${lit}' referenced in ${rel} not found in ELF_BOWL_GRAPHICS`);
        }
      }
      if (sfxPrefixes.test(lit) && !lit.endsWith('_')) {
        assert(sfxKeys.has(lit), `Sound key '${lit}' referenced in ${rel} not found in ELF_BOWL_SOUNDS`);
      }
    }
  }
});

// Build a clean Node 22 VM harness simulating Browser + Canvas 2D + Web Audio
function createBrowserSandbox(opts = {}) {
  const drawCalls = [];
  const invalidCalls = [];
  const audioLog = [];
  const timers = new Map();
  let nextTimerId = 1;
  let nowMs = 1000;

  function checkNums(op, vals) {
    for (let i = 0; i < vals.length; i++) {
      if (typeof vals[i] !== 'number' || Number.isNaN(vals[i]) || !Number.isFinite(vals[i])) {
        invalidCalls.push(`${op} arg[${i}]=${vals[i]}`);
      }
    }
  }

  function makeMockCtx() {
    return {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      font: '12px sans-serif',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      imageSmoothingEnabled: true,
      save() {},
      restore() {},
      beginPath() {},
      closePath() {},
      clip() {},
      translate(x, y) { checkNums('translate', [x, y]); },
      rotate(a) { checkNums('rotate', [a]); },
      scale(x, y) { checkNums('scale', [x, y]); },
      moveTo(x, y) { checkNums('moveTo', [x, y]); },
      lineTo(x, y) { checkNums('lineTo', [x, y]); },
      quadraticCurveTo(cx, cy, x, y) { checkNums('quadraticCurveTo', [cx, cy, x, y]); },
      bezierCurveTo(c1x, c1y, c2x, c2y, x, y) { checkNums('bezierCurveTo', [c1x, c1y, c2x, c2y, x, y]); },
      arc(x, y, r, s, e) { checkNums('arc', [x, y, r, s, e]); },
      ellipse(x, y, rx, ry, rot, s, e) { checkNums('ellipse', [x, y, rx, ry, rot, s, e]); },
      rect(x, y, w, h) { checkNums('rect', [x, y, w, h]); },
      roundRect(x, y, w, h) { checkNums('roundRect', [x, y, w, h]); },
      fill() {},
      stroke() {},
      clearRect(x, y, w, h) { checkNums('clearRect', [x, y, w, h]); },
      fillRect(x, y, w, h) { checkNums('fillRect', [x, y, w, h]); drawCalls.push({ op: 'fillRect', x, y, w, h }); },
      strokeRect(x, y, w, h) { checkNums('strokeRect', [x, y, w, h]); },
      fillText(t, x, y) { checkNums('fillText', [x, y]); drawCalls.push({ op: 'fillText', t: String(t), x, y }); },
      strokeText(t, x, y) { checkNums('strokeText', [x, y]); },
      measureText(t) { return { width: String(t || '').length * 7 }; },
      createLinearGradient(x0, y0, x1, y1) {
        checkNums('createLinearGradient', [x0, y0, x1, y1]);
        return { addColorStop() {} };
      },
      createRadialGradient(x0, y0, r0, x1, y1, r1) {
        checkNums('createRadialGradient', [x0, y0, r0, x1, y1, r1]);
        return { addColorStop() {} };
      },
      drawImage(img, ...args) {
        if (!img) {
          invalidCalls.push('drawImage with null/undefined img');
          return;
        }
        if (img._broken) {
          invalidCalls.push(`drawImage with broken img: ${img.src ? img.src.slice(0, 40) : 'unknown'}`);
        }
        checkNums('drawImage', args);
        drawCalls.push({ op: 'drawImage', img, args });
      },
    };
  }

  const elementsById = new Map();
  const docListeners = new Map();
  const winListeners = new Map();

  function makeMockElement(tag, id) {
    const listeners = new Map();
    const ctx2d = tag === 'canvas' ? makeMockCtx() : null;
    const el = {
      tagName: tag.toUpperCase(),
      id: id || '',
      width: tag === 'canvas' ? 800 : 0,
      height: tag === 'canvas' ? 600 : 0,
      style: {},
      className: '',
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        toggle(c, force) {
          if (force === undefined) {
            if (this._set.has(c)) this._set.delete(c); else this._set.add(c);
          } else if (force) this._set.add(c); else this._set.delete(c);
        },
        contains(c) { return this._set.has(c); },
      },
      innerHTML: '',
      textContent: '',
      hidden: false,
      disabled: false,
      children: [],
      dataset: {},
      getContext(kind) { return kind === '2d' ? ctx2d : null; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type) || [];
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatchEvent(evt) {
        for (const fn of (listeners.get(evt.type) || [])) fn(evt);
      },
      appendChild(child) { this.children.push(child); return child; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      focus() {},
      blur() {},
    };
    if (id) elementsById.set(id, el);
    return el;
  }

  // Parse index.html to pre-create elements with IDs and get script order
  const html = readTextIfExists('index.html');
  assert(html, 'index.html missing');
  const idMatches = [...html.matchAll(/<([a-z0-9-]+)[^>]*\bid=["']([^"']+)["']/gi)];
  for (const m of idMatches) {
    makeMockElement(m[1].toLowerCase(), m[2]);
  }
  const scriptOrder = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map((m) => m[1]);
  assert(scriptOrder.length > 0, 'No <script src=...> tags found in index.html');

  class MockImage {
    constructor() {
      this._src = '';
      this.width = 64;
      this.height = 64;
      this.naturalWidth = 64;
      this.naturalHeight = 64;
      this.complete = true;
      this.onload = null;
      this.onerror = null;
    }
    set src(val) {
      this._src = val;
      if (typeof val === 'string' && val.startsWith('data:image/')) {
        // Extract PNG IHDR width/height if PNG so dimensions match real sprite strips
        const b64 = val.split(',')[1] || '';
        const buf = Buffer.from(b64, 'base64');
        if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50) {
          this.width = buf.readUInt32BE(16);
          this.height = buf.readUInt32BE(20);
          this.naturalWidth = this.width;
          this.naturalHeight = this.height;
        }
        this.complete = true;
        if (typeof this.onload === 'function') this.onload();
      } else {
        this._broken = true;
        if (typeof this.onerror === 'function') this.onerror(new Error('Invalid image src'));
      }
    }
    get src() { return this._src; }
  }

  class MockAudio {
    constructor(src) {
      this.src = src || '';
      this.loop = false;
      this.volume = 1;
      this.currentTime = 0;
      this.paused = true;
    }
    play() {
      this.paused = false;
      audioLog.push({ op: 'Audio.play', src: this.src.slice(0, 32), loop: this.loop });
      return Promise.resolve();
    }
    pause() { this.paused = true; }
    cloneNode() { return new MockAudio(this.src); }
    addEventListener() {}
  }

  class MockAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.destination = {};
    }
    resume() { this.state = 'running'; return Promise.resolve(); }
    createGain() {
      return {
        gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() { return this; },
        disconnect() {},
      };
    }
    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        playbackRate: { value: 1 },
        connect() { return this; },
        start() { audioLog.push({ op: 'AudioBuffer.start', loop: this.loop }); },
        stop() {},
        onended: null,
      };
    }
    decodeAudioData(ab) {
      return Promise.resolve({ duration: 0.5, length: 22050, sampleRate: 44100, numberOfChannels: 1, _bytes: ab ? ab.byteLength : 0 });
    }
  }

  const windowObj = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    location: { href: opts.locationHref || 'http://localhost/' },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type) || [];
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatchEvent(evt) {
      for (const fn of (winListeners.get(evt.type) || [])) fn(evt);
    },
    AudioContext: MockAudioContext,
    webkitAudioContext: MockAudioContext,
    Image: MockImage,
    Audio: MockAudio,
    requestAnimationFrame(fn) {
      const id = nextTimerId++;
      timers.set(id, { type: 'raf', fn });
      return id;
    },
    cancelAnimationFrame(id) { timers.delete(id); },
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      timers.set(id, { type: 'timeout', fn, ms });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn, ms) {
      const id = nextTimerId++;
      timers.set(id, { type: 'interval', fn, ms });
      return id;
    },
    clearInterval(id) { timers.delete(id); },
    atob(b64) { return Buffer.from(b64, 'base64').toString('binary'); },
    btoa(bin) { return Buffer.from(bin, 'binary').toString('base64'); },
  };
  windowObj.window = windowObj;
  windowObj.self = windowObj;
  if (opts.touchCapable) {
    windowObj.ontouchstart = null;
    windowObj.navigator = { maxTouchPoints: 5 };
  }
  if (opts.localStorage) {
    windowObj.localStorage = opts.localStorage;
  }

  const documentObj = {
    body: makeMockElement('body', 'body'),
    head: makeMockElement('head', 'head'),
    readyState: 'complete',
    getElementById(id) {
      if (!elementsById.has(id)) makeMockElement('div', id);
      return elementsById.get(id);
    },
    createElement(tag) { return makeMockElement(tag, ''); },
    querySelector(sel) {
      if (sel && sel.startsWith('#')) return elementsById.get(sel.slice(1)) || null;
      if (sel === 'canvas') return elementsById.get('game-canvas') || elementsById.get('canvas') || [...elementsById.values()].find((e) => e.tagName === 'CANVAS') || null;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type) || [];
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatchEvent(evt) {
      for (const fn of (docListeners.get(evt.type) || [])) fn(evt);
    },
  };

  const sandbox = {
    window: windowObj,
    self: windowObj,
    globalThis: windowObj,
    document: documentObj,
    Image: MockImage,
    Audio: MockAudio,
    AudioContext: MockAudioContext,
    performance: { now: () => nowMs },
    Date,
    Math,
    JSON,
    Array,
    Object,
    Number,
    String,
    Boolean,
    Map,
    Set,
    Uint8Array,
    ArrayBuffer,
    Promise,
    console,
    atob: windowObj.atob,
    btoa: windowObj.btoa,
    requestAnimationFrame: windowObj.requestAnimationFrame,
    cancelAnimationFrame: windowObj.cancelAnimationFrame,
    setTimeout: windowObj.setTimeout,
    clearTimeout: windowObj.clearTimeout,
    setInterval: windowObj.setInterval,
    clearInterval: windowObj.clearInterval,
  };
  vm.createContext(sandbox);

  for (const srcRel of scriptOrder) {
    const code = readTextIfExists(srcRel);
    assert(code !== null, `Script in index.html missing on disk: ${srcRel}`);
    vm.runInContext(code, sandbox, { filename: srcRel });
  }

  // Trigger DOMContentLoaded & load so game initializes
  documentObj.dispatchEvent({ type: 'DOMContentLoaded', preventDefault() {} });
  windowObj.dispatchEvent({ type: 'load', preventDefault() {} });

  function dispatchKey(key, opts = {}) {
    const evt = {
      type: 'keydown',
      key,
      code: opts.code || key,
      ctrlKey: !!opts.ctrlKey,
      shiftKey: !!opts.shiftKey,
      altKey: !!opts.altKey,
      metaKey: !!opts.metaKey,
      repeat: false,
      preventDefault() {},
      stopPropagation() {},
    };
    windowObj.dispatchEvent(evt);
    documentObj.dispatchEvent(evt);
  }

  return {
    sandbox,
    window: windowObj,
    document: documentObj,
    drawCalls,
    invalidCalls,
    audioLog,
    dispatchKey,
    advanceTime(ms) { nowMs += ms; },
    clearDrawTrace() { drawCalls.length = 0; invalidCalls.length = 0; },
  };
}

function getApiWrapper(sb) {
  const root = sb.window.__ELF_BOWLING__;
  assert(root && typeof root === 'object', 'window.__ELF_BOWLING__ is not exposed');
  return root;
}

// Helper to advance frames via game tick or renderNow if exposed
function stepGame(sb, totalSec, stepSec = 0.05, visitedPhases = null, visitedScreens = null) {
  const root = getApiWrapper(sb);
  const api = root.api || root;
  const steps = Math.ceil(totalSec / stepSec);
  for (let i = 0; i < steps; i++) {
    sb.advanceTime(stepSec * 1000);
    if (typeof api.step === 'function') {
      api.step(stepSec);
    } else if (typeof root.engine?.step === 'function') {
      root.engine.step(stepSec);
    }
    if (visitedPhases && root.state?.phase) visitedPhases.add(root.state.phase);
    if (visitedScreens && root.state?.screen) visitedScreens.add(root.state.screen);
    if (typeof api.renderNow === 'function') {
      api.renderNow();
    }
  }
}

// 4. Exact 10-frame bowling math
runTest('Exact 10-frame bowling math (300 perfect, 0+10=/, 10th X+7+/, open Frame 10 ends after Roll 2)', () => {
  const sb = createBrowserSandbox();
  const Scorer = sb.window.ElfBowl && sb.window.ElfBowl.BowlingScorer;
  assert(typeof Scorer === 'function', 'ElfBowl.BowlingScorer not found on window.ElfBowl');

  // A) 300 perfect game: 12 strikes = 300
  const perfect = new Scorer();
  for (let i = 0; i < 12; i++) {
    perfect.recordRoll(10);
  }
  assert.strictEqual(perfect.getTotalScore(), 300, `12 strikes must equal 300, got ${perfect.getTotalScore()}`);
  assert.strictEqual(perfect.gameOver, true, 'Game must be over after 12 strikes');

  // B) Roll 1 gutter (0) + Roll 2 (10) = '/' spare (NOT 'X')
  const spareAfterGutter = new Scorer();
  spareAfterGutter.recordRoll(0);
  spareAfterGutter.recordRoll(10);
  const f1 = spareAfterGutter.getFrameDisplay(0);
  assert.strictEqual(f1.rolls[0], '-', `Roll 1 gutter must display '-', got ${f1.rolls[0]}`);
  assert.strictEqual(f1.rolls[1], '/', `Roll 2 clearing all 10 after gutter must display '/', got ${f1.rolls[1]}`);
  assert.strictEqual(f1.isStrike, false, 'Roll 1 gutter + Roll 2 10 must NOT be marked as a strike');
  assert.strictEqual(f1.isSpare, true, 'Roll 1 gutter + Roll 2 10 must be marked as a spare');

  // C) 10th frame X + 7 + / => 20 points in Frame 10
  const tenthStrikeSpare = new Scorer();
  for (let i = 0; i < 18; i++) tenthStrikeSpare.recordRoll(0); // Frames 1-9 all 0
  tenthStrikeSpare.recordRoll(10); // 10.1 X
  tenthStrikeSpare.recordRoll(7);  // 10.2 7
  tenthStrikeSpare.recordRoll(3);  // 10.3 /
  assert.strictEqual(tenthStrikeSpare.getTotalScore(), 20, `Frame 10 (X + 7 + /) after zeros must equal 20, got ${tenthStrikeSpare.getTotalScore()}`);
  const f10 = tenthStrikeSpare.getFrameDisplay(9);
  assert.deepStrictEqual(Array.from(f10.rolls), ['X', '7', '/'], `Expected ['X','7','/'], got ${JSON.stringify(f10.rolls)}`);
  assert.strictEqual(tenthStrikeSpare.gameOver, true, 'Frame 10 must be over after 3rd roll');

  // D) Open Frame 10 ends immediately after Roll 2 (3rd box blank)
  const open10 = new Scorer();
  for (let i = 0; i < 18; i++) open10.recordRoll(0);
  open10.recordRoll(4);
  open10.recordRoll(5);
  assert.strictEqual(open10.getTotalScore(), 9, `Open Frame 10 (4+5) must equal 9, got ${open10.getTotalScore()}`);
  assert.strictEqual(open10.gameOver, true, 'Open Frame 10 must end game immediately after Roll 2');
  const o10 = open10.getFrameDisplay(9);
  assert.deepStrictEqual(Array.from(o10.rolls), ['4', '5', ''], `3rd box of open Frame 10 must be empty, got ${JSON.stringify(o10.rolls)}`);
});

// 5. State machine, 15+1 cones, 7-10 split pin sweeping, cheats, gags, decapitation, wildlife, and zero NaN draws
runTest('Full state machine transitions, 15+1 cones, 7-10 split sweep, cheats, gags, wildlife & zero NaN draws', () => {
  const sb = createBrowserSandbox();
  const root = getApiWrapper(sb);
  const api = root.api;
  const st = root.state;
  const visitedPhases = new Set([st.phase]);
  const visitedScreens = new Set([st.screen]);

  // Initial screen should be SPLASH_MATURE
  assert.strictEqual(st.screen, 'SPLASH_MATURE', `Expected initial screen SPLASH_MATURE, got ${st.screen}`);
  api.renderNow();

  // Skip splash -> TITLE
  api.skipSplash();
  visitedScreens.add(st.screen);
  assert.strictEqual(st.screen, 'TITLE', `Expected TITLE after skipSplash, got ${st.screen}`);
  api.renderNow();

  // Click RULES button (x: 356..444, y: 506..540)
  root.engine.handleCanvasClick(400, 520);
  visitedScreens.add(st.screen);
  assert.strictEqual(st.screen, 'RULES', `Expected RULES after clicking RULES pill, got ${st.screen}`);
  api.renderNow();

  // Start new game -> PINSETTER_DEPLOY -> AIMING_IDLE
  api.startNewGame();
  visitedScreens.add(st.screen);
  visitedPhases.add(st.phase);
  assert.strictEqual(st.screen, 'GAMEPLAY', `Expected GAMEPLAY screen, got ${st.screen}`);
  assert(['PINSETTER_DEPLOY', 'AIMING_IDLE'].includes(st.phase), `Expected PINSETTER_DEPLOY or AIMING_IDLE, got ${st.phase}`);

  if (st.phase === 'PINSETTER_DEPLOY') {
    stepGame(sb, 3.0, 0.05, visitedPhases, visitedScreens);
  }
  assert.strictEqual(st.phase, 'AIMING_IDLE', `Expected AIMING_IDLE after deploy, got ${st.phase}`);

  // Verify 15+1 cones in Physics
  const phys = sb.window.ElfBowl.Physics;
  assert.strictEqual(phys.CONE_X_LIST.length, 15, `Expected 15 horizontal cones, got ${phys.CONE_X_LIST.length}`);
  assert(phys.STATIC_CONE && typeof phys.STATIC_CONE.x === 'number' && typeof phys.STATIC_CONE.y === 'number', 'Expected +1 static center cone');
  api.renderNow();

  // Ctrl+S: 7-10 split cheat -> Roll 1 leaves ONLY pins 7 & 10 standing before Roll 2
  sb.dispatchKey('s', { ctrlKey: true, code: 'KeyS' });
  api.bowlBall(7);
  visitedPhases.add(st.phase);
  assert.strictEqual(st.phase, 'BALL_THROWING', 'Expected BALL_THROWING after bowlBall');
  stepGame(sb, 5.5, 0.05, visitedPhases, visitedScreens);
  assert.strictEqual(st.phase, 'AIMING_IDLE', `Expected AIMING_IDLE for Roll 2 after 7-10 split, got ${st.phase}`);
  const standingPins = Array.from(st.world.pins).filter((p) => p.standing).map((p) => p.id);
  assert.deepStrictEqual(standingPins.sort((a, b) => a - b), [7, 10], `7-10 split must leave only pins [7, 10] standing after sweep, got ${JSON.stringify(standingPins)}`);
  assert(visitedPhases.has('POST_THROW_REACTION'), 'Expected POST_THROW_REACTION phase');
  assert(visitedPhases.has('PINSETTER_MID_CLEAR'), 'Expected PINSETTER_MID_CLEAR phase before Roll 2');

  function waitForAiming(maxSec = 6.0) {
    let elapsed = 0;
    while (st.phase !== 'AIMING_IDLE' && elapsed < maxSec) {
      stepGame(sb, 0.1, 0.05, visitedPhases, visitedScreens);
      elapsed += 0.1;
    }
    assert.strictEqual(st.phase, 'AIMING_IDLE', `Timed out waiting for AIMING_IDLE, got ${st.phase}`);
  }

  // Ctrl+G: Gutter ball on Roll 2 -> sweeps frame cleanly -> next frame AIMING_IDLE
  waitForAiming();
  sb.dispatchKey('g', { ctrlKey: true, code: 'KeyG' });
  stepGame(sb, 5.5, 0.05, visitedPhases, visitedScreens);
  waitForAiming();
  assert.strictEqual(st.scorer.currentFrame, 1, `Expected currentFrame 1 (Frame 2), got ${st.scorer.currentFrame}`);
  assert(visitedPhases.has('PINSETTER_END_CLEAR'), 'Expected PINSETTER_END_CLEAR phase after frame end');

  // Ctrl+X: Guaranteed Strike (toggle on) -> Frame 2 shows 'X' and cumulative remains blank until bonus rolls!
  sb.dispatchKey('x', { ctrlKey: true, code: 'KeyX' });
  api.bowlBall(7);
  stepGame(sb, 6.0, 0.05, visitedPhases, visitedScreens);
  waitForAiming();
  assert.strictEqual(st.scorer.getFrameDisplay(1).rolls[0], 'X', 'Expected Frame 2 Roll 1 to be X');
  assert.strictEqual(st.scorer.getFrameDisplay(1).cumulative, null, 'Frame 2 cumulative must stay blank until 2 bonus rolls are bowled');
  assert.strictEqual(api.getScore(), 8, `Expected resolved total 8 while Frame 2 strike is pending, got ${api.getScore()}`);
  // Toggle Ctrl+X off before testing Reindeer & Frog
  sb.dispatchKey('x', { ctrlKey: true, code: 'KeyX' });

  // Ctrl+D: Reindeer KO (clear random wildlife hazards first so shot stays deterministic)
  st.world.rabbit.active = false;
  st.world.frog.active = false;
  st.world.poopDecal.active = false;
  sb.dispatchKey('d', { ctrlKey: true, code: 'KeyD' });
  stepGame(sb, 5.5, 0.05, visitedPhases, visitedScreens);
  waitForAiming();
  assert.strictEqual(st.world.reindeer.ko, true, 'Expected reindeer.ko === true after Ctrl+D');

  // Ctrl+F: Frog squash + Hawk swoop
  sb.dispatchKey('f', { ctrlKey: true, code: 'KeyF' });
  let frogSquashedSeen = false;
  let hawkCarrySeen = false;
  for (let k = 0; k < 110; k++) {
    stepGame(sb, 0.05, 0.05, visitedPhases, visitedScreens);
    if (st.world.frog.squashed) frogSquashedSeen = true;
    if (st.world.hawk.active && st.world.hawk.carryingFrog) hawkCarrySeen = true;
  }
  assert.strictEqual(frogSquashedSeen, true, 'Expected frog.squashed === true during Ctrl+F');
  assert.strictEqual(hawkCarrySeen, true, 'Expected hawk to swoop and carry squashed frog after Ctrl+F');

  // Shift+1..5 gags & wildlife APIs
  for (let n = 1; n <= 5; n++) {
    sb.dispatchKey(String(n), { shiftKey: true, code: `Digit${n}` });
    stepGame(sb, 0.35, 0.05, visitedPhases, visitedScreens);
  }
  api.spawnWildlife('frog');
  api.spawnWildlife('rabbit');
  stepGame(sb, 0.4, 0.05, visitedPhases, visitedScreens);
  api.renderNow();

  // Enable Ctrl+X and play out remaining rolls to reach GAME_OVER
  if (!st.cheats.strike) sb.dispatchKey('x', { ctrlKey: true, code: 'KeyX' });
  let guard = 0;
  while (st.screen !== 'GAME_OVER' && guard++ < 400) {
    if (st.screen === 'GAMEPLAY' && st.phase === 'AIMING_IDLE') {
      api.bowlBall(7);
    }
    stepGame(sb, 0.2, 0.05, visitedPhases, visitedScreens);
  }
  assert.strictEqual(st.screen, 'GAME_OVER', `Expected GAME_OVER after Frame 10, got ${st.screen}`);
  assert(visitedPhases.has('FINALE_OUTRO'), 'Expected FINALE_OUTRO phase before GAME_OVER');
  api.renderNow();

  for (const reqScreen of ['SPLASH_MATURE', 'TITLE', 'RULES', 'GAMEPLAY', 'GAME_OVER']) {
    assert(visitedScreens.has(reqScreen), `Never transitioned through screen ${reqScreen}`);
  }
  for (const reqPhase of ['PINSETTER_DEPLOY', 'AIMING_IDLE', 'BALL_THROWING', 'POST_THROW_REACTION', 'PINSETTER_MID_CLEAR', 'PINSETTER_END_CLEAR', 'FINALE_OUTRO']) {
    assert(visitedPhases.has(reqPhase), `Never transitioned through phase ${reqPhase}`);
  }

  assert.strictEqual(sb.invalidCalls.length, 0, `Invalid/NaN Canvas 2D calls detected:\n${sb.invalidCalls.slice(0, 10).join('\n')}`);
});

// 6. Polish verification: front cone highlights on 6/7/8, one-hit poop, zero branding/smoke/decap, reduced hurts VO
runTest('Polish fixes: front cone center+/-1 highlight, one-hit poop, zero branding/smoke/decap, reduced vo_elf_hurts', () => {
  // (a) Zero forbidden strings across HTML, CSS, and src/*.js, plus zero forbidden asset keys in bundles
  const codeFiles = [
    'index.html',
    'styles.css',
    ...listFilesRecursive('src', /\.js$/i),
  ];
  const forbiddenContent = /\b(nstorm|nvision|theplanet|nvd|decap\w*|headless\w*|severed\w*|elf_smoke\w*)\b|nstormomatic/i;
  for (const rel of codeFiles) {
    const content = readTextIfExists(rel);
    assert(content !== null, `Missing browser file: ${rel}`);
    const match = content.match(forbiddenContent);
    assert(!match, `Forbidden branding/gag token '${match && match[0]}' found in ${rel}`);
  }
  const bundleFiles = listFilesRecursive('assets', /\.js$/i);
  for (const rel of bundleFiles) {
    const stripped = readTextIfExists(rel).replace(/data:(image|audio)\/[^"']+/g, '');
    const match = stripped.match(forbiddenContent);
    assert(!match, `Forbidden branding/gag token '${match && match[0]}' found in ${rel}`);
  }

  // (b) Frameless HTML & top-right mute SVG button
  const html = readTextIfExists('index.html');
  assert(html.includes('id="game-canvas"'), 'index.html must include #game-canvas');
  assert(html.includes('id="btn-mute"') && html.includes('id="mute-svg-on"') && html.includes('id="mute-svg-off"'), 'index.html must include #btn-mute with on/off SVGs');
  assert(!html.includes('id="crt-topbar"') && !html.includes('id="canvas-bezel"') && !html.includes('id="cheat-lab"'), 'index.html must be frameless without topbar, bezel, or cheat-lab');

  // (c) Bottom center cone (index 7) + top cone (STATIC_CONE) both light up yellow on activeCone 6, 7, 8
  const sb = createBrowserSandbox();
  const root = getApiWrapper(sb);
  const api = root.api;
  const st = root.state;
  const renderer = root.engine.renderer;
  const coneImg = renderer.images.aim_cone;
  const coneMeta = renderer.meta.aim_cone;
  assert(coneImg && coneMeta, 'Expected aim_cone image and metadata loaded');

  const muteBtnEl = sb.document.getElementById('btn-mute');
  const muteSvgOnEl = sb.document.getElementById('mute-svg-on');
  const muteSvgOffEl = sb.document.getElementById('mute-svg-off');
  const wasMuted = st.muted;
  muteBtnEl.dispatchEvent({ type: 'click' });
  assert.strictEqual(st.muted, !wasMuted, 'Clicking #btn-mute must toggle state.muted');
  assert.strictEqual(muteSvgOnEl.hidden, !wasMuted, 'Expected #mute-svg-on hidden when muted');
  assert.strictEqual(muteSvgOffEl.hidden, wasMuted, 'Expected #mute-svg-off visible when muted');
  muteBtnEl.dispatchEvent({ type: 'click' });
  assert.strictEqual(st.muted, wasMuted, 'Second #btn-mute click restores unmuted state');

  api.skipSplash();
  api.startNewGame();
  stepGame(sb, 3.0, 0.05);
  assert.strictEqual(st.phase, 'AIMING_IDLE', 'Expected AIMING_IDLE');

  function getConeCallsFor(coneIdx) {
    st.aim.lockedCone = null;
    st.aim.activeCone = coneIdx;
    st.aim.prevCone = -1;
    sb.clearDrawTrace();
    api.renderNow();
    const scCalls = sb.drawCalls.filter((c) => c.op === 'drawImage' && c.img === coneImg && c.args.length >= 8);
    assert.strictEqual(scCalls.length, 16, `Expected 16 aim_cone draw calls (15 rail + 1 static), got ${scCalls.length}`);
    return scCalls;
  }

  for (const litIdx of [6, 7, 8]) {
    const calls = getConeCallsFor(litIdx);
    assert.strictEqual(calls[litIdx].args[0], coneMeta.frameWidth * 1, `Active cone ${litIdx} should light up yellow`);
    assert.strictEqual(calls[7].args[0], coneMeta.frameWidth * 1, `Bottom center cone (7) should also light up yellow when activeCone=${litIdx}`);
    assert.strictEqual(calls[15].args[0], coneMeta.frameWidth * 1, `STATIC_CONE should light up yellow when activeCone=${litIdx}`);
  }
  for (const dimIdx of [5, 9]) {
    const calls = getConeCallsFor(dimIdx);
    assert.strictEqual(calls[7].args[0], 0, `Bottom center cone (7) should stay maroon when activeCone=${dimIdx}`);
    assert.strictEqual(calls[15].args[0], 0, `STATIC_CONE should stay maroon when activeCone=${dimIdx}`);
  }

  // (d) High strike probability when tapping in lit sweet spot (cones 6, 7, 8), and NOT when deflected off-center
  const phys = sb.window.ElfBowl.Physics;
  const entities = sb.window.ElfBowl.Entities;
  const freshPins = entities.createPinEntities();
  function countStrikes(coneIdx, uOverride) {
    let strikes = 0;
    const trials = 300;
    for (let t = 0; t < trials; t++) {
      let seed = (t + 1) * 1337 + coneIdx * 97;
      const rng = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const res = phys.resolvePinImpact({
        pins: freshPins,
        u: typeof uOverride === 'number' ? uOverride : phys.coneToU(coneIdx),
        lockedCone: coneIdx,
        cheats: {},
        headDodgeUsed: true,
        rng
      });
      if (res.knockedIds.length === 10) strikes++;
    }
    return strikes / trials;
  }
  const rate7 = countStrikes(7);
  const rate6 = countStrikes(6);
  const rate8 = countStrikes(8);
  assert(rate7 >= 0.45 && rate7 <= 0.68, `Expected balanced cone 7 strike rate in [0.45, 0.68], got ${rate7}`);
  assert(rate6 >= 0.25 && rate6 <= 0.50, `Expected balanced cone 6 strike rate in [0.25, 0.50], got ${rate6}`);
  assert(rate8 >= 0.25 && rate8 <= 0.50, `Expected balanced cone 8 strike rate in [0.25, 0.50], got ${rate8}`);
  assert(countStrikes(7, 0.55) < 0.25, 'Deflected throw (u=0.55) must not receive sweet-spot strike bonus');

  // (e) Fart cloud tracks whichever elf turned red (all 10 standing, AND when only back-row Pin 7/10 stand)
  api.triggerGag('fart');
  stepGame(sb, 0.6, 0.05);
  let redElf = st.world.pins.find((p) => p.state === 'fart_strain');
  assert(redElf, 'Expected a standing elf in fart_strain state');
  assert.strictEqual(st.world.fartCloud.active, true, 'Expected fartCloud.active === true');
  assert.strictEqual(st.world.fartCloud.pinId, redElf.id, 'Expected fartCloud.pinId to match the red elf');
  assert(Math.abs(st.world.fartCloud.x - redElf.rightX) <= 45 && Math.abs(st.world.fartCloud.y - (redElf.rightY - 46)) <= 5,
    'Expected fartCloud coordinates anchored to the red elf');

  for (const p of st.world.pins) {
    if (p.id !== 7 && p.id !== 10) {
      p.standing = false;
      p.state = 'knocked_down';
    } else {
      p.standing = true;
      p.state = 'idle';
    }
  }
  st.world.fartCloud.active = false;
  st.activeGag = null;
  api.triggerGag('fart');
  stepGame(sb, 0.6, 0.05);
  redElf = st.world.pins.find((p) => p.state === 'fart_strain');
  assert(redElf && (redElf.id === 7 || redElf.id === 10), 'Expected back-row standing pin (7 or 10) to be red farter');
  assert.strictEqual(st.world.fartCloud.pinId, redElf.id, 'Expected fartCloud.pinId to follow back-row farter');
  assert(Math.abs(st.world.fartCloud.x - redElf.rightX) <= 45 && Math.abs(st.world.fartCloud.y - (redElf.rightY - 46)) <= 5,
    'Expected fartCloud to align with back-row red elf rather than hardcoded (600, 330)');

  // Reset rack standing before poop test
  entities.resetPinsForFreshRack(st.world);
  st.activeGag = null;

  // (f) Rabbit poop disappears immediately on first ball hit (only hit once)
  st.world.poopDecal = { active: true, x: 199, y: 390, hitApplied: false };
  api.bowlBall(7);
  stepGame(sb, 2.5, 0.05);
  assert.strictEqual(st.world.poopDecal.active, false, 'Expected poopDecal.active to become false after being hit once');

  // (g) vo_elf_hurts frequency reduction across a full 10-frame game
  const sbHurts = createBrowserSandbox();
  const hurtsRoot = getApiWrapper(sbHurts);
  let hurtsCount = 0;
  let consecutiveHurts = false;
  let hurtsFrames = new Set();
  const origPlayVoice = hurtsRoot.engine.audio.playVoice.bind(hurtsRoot.engine.audio);
  hurtsRoot.engine.audio.playVoice = function (key) {
    if (key === 'vo_elf_hurts') {
      hurtsCount++;
      const f = hurtsRoot.state.scorer.currentFrame;
      if (hurtsFrames.has(f - 1)) consecutiveHurts = true;
      hurtsFrames.add(f);
    }
    return origPlayVoice(key);
  };
  hurtsRoot.api.skipSplash();
  hurtsRoot.api.startNewGame();
  sbHurts.dispatchKey('x', { ctrlKey: true, code: 'KeyX' }); // quick strikes to cycle all frames
  let guard = 0;
  while (hurtsRoot.state.screen !== 'GAME_OVER' && guard++ < 400) {
    if (hurtsRoot.state.screen === 'GAMEPLAY' && hurtsRoot.state.phase === 'AIMING_IDLE') {
      hurtsRoot.api.bowlBall(7);
    }
    stepGame(sbHurts, 0.2, 0.05);
  }
  assert.strictEqual(hurtsRoot.state.screen, 'GAME_OVER', 'Expected full game completion in hurts frequency test');
  assert.strictEqual(consecutiveHurts, false, 'vo_elf_hurts must not play on consecutive frames');
  assert(hurtsCount <= 4, `Expected reduced vo_elf_hurts count <= 4 across full game, got ${hurtsCount}`);
});

// 7. Firebase Analytics + High Score Leaderboard + DOM modal + input key safety
runTest('Firebase Analytics events, Firestore/local high score leaderboard, Title SCORES button & modal key safety', () => {
  const sb = createBrowserSandbox();
  const root = getApiWrapper(sb);
  const api = root.api;
  const st = root.state;
  const fb = sb.window.ElfBowl.Firebase;

  assert(fb && typeof fb.trackEvent === 'function' && typeof fb.submitScore === 'function', 'Expected ElfBowl.Firebase module');
  assert.strictEqual(fb.sanitizeName('   VeryLongArcadePlayerNameBeyondEighteenChars  '), 'VeryLongArcadePlay', 'sanitizeName must trim & cap at 18 chars');
  assert.strictEqual(fb.sanitizeName('   '), 'Elf Bowler', 'sanitizeName must fallback for blank input');

  // Verify SCORES button on TITLE opens #score-modal and logs leaderboard_open
  api.skipSplash();
  assert.strictEqual(st.screen, 'TITLE');
  const scoresBtn = st.uiButtons.find((b) => b.id === 'scores');
  assert(scoresBtn, 'Expected SCORES button on TITLE screen');
  root.engine.handleCanvasClick(scoresBtn.x + scoresBtn.w / 2, scoresBtn.y + scoresBtn.h / 2);
  assert(st.modal && st.modal.type === 'scores', 'Expected scores modal opened from TITLE SCORES button');
  assert.strictEqual(sb.document.getElementById('score-modal').hidden, false, 'Expected #score-modal visible');
  assert.strictEqual(sb.document.getElementById('score-submit-bar').hidden, true, 'Submit form must be hidden when opening SCORES from TITLE');

  // Pressing M while #score-name-input is active must NOT toggle mute
  const nameInput = sb.document.getElementById('score-name-input');
  sb.document.activeElement = nameInput;
  const muteBefore = st.muted;
  sb.dispatchKey('m', { code: 'KeyM' });
  assert.strictEqual(st.muted, muteBefore, 'Pressing M inside #score-name-input must not toggle audio mute');
  sb.dispatchKey('Escape', { code: 'Escape' });
  assert.strictEqual(st.modal, null, 'Escape must close #score-modal');
  assert.strictEqual(sb.document.getElementById('score-modal').hidden, true, '#score-modal must become hidden on Escape');
  sb.document.activeElement = null;

  // Complete a 300-point game -> verify game_start & game_complete analytics + High Score registration
  api.startNewGame();
  sb.dispatchKey('x', { ctrlKey: true, code: 'KeyX' });
  let guard = 0;
  while (st.screen !== 'GAME_OVER' && guard++ < 400) {
    if (st.screen === 'GAMEPLAY' && st.phase === 'AIMING_IDLE') {
      api.bowlBall(7);
    }
    stepGame(sb, 0.2, 0.05);
  }
  assert.strictEqual(st.screen, 'GAME_OVER', 'Expected GAME_OVER screen');
  assert.strictEqual(api.getScore(), 300, 'Expected 300 perfect game score');

  root.engine.handleCanvasClick(600, 376); // Click Here to Register Your Score
  assert(st.modal && st.modal.type === 'scores', 'Expected scores modal opened on GAME_OVER');
  assert.strictEqual(sb.document.getElementById('score-submit-bar').hidden, false, 'Submit bar should be visible on GAME_OVER');

  api.registerCurrentScore('  TaylorSuperBowlerNameTooLong  ');
  assert.strictEqual(st.registeredCurrentGame, true, 'Expected score marked registered for current game');
  assert.strictEqual(sb.document.getElementById('score-submit-bar').hidden, true, 'Submit bar should hide after submitting');

  const top = fb.getLocalScores(10);
  assert.strictEqual(top[0].score, 300, 'Expected top score 300');
  assert.strictEqual(top[0].strikes, 12, 'Expected 12 strikes for 300 game');
  assert.strictEqual(top[0].spares, 0, 'Expected 0 spares for 300 game');
  assert.strictEqual(top[0].name.length, 18, 'Submitted name must be capped at 18 chars');

  const events = fb.getEventLog().map((e) => e.name);
  for (const expectedEvt of ['leaderboard_open', 'game_start', 'game_complete', 'post_score']) {
    assert(events.includes(expectedEvt), `Expected analytics event '${expectedEvt}' in ${JSON.stringify(events)}`);
  }
});

// 8. Rabbit mid-lane collision: continuous ball roll, smooth deflection into gutter, 0-pin miss
runTest('Rabbit mid-lane collision smoothly deflects ball into gutter without vanishing', () => {
  const sb = createBrowserSandbox();
  const root = getApiWrapper(sb);
  const api = root.api;
  const st = root.state;

  const sfxPlayed = [];
  const origPlaySfx = root.engine.audio.playSfx.bind(root.engine.audio);
  root.engine.audio.playSfx = function (key) {
    sfxPlayed.push(key);
    return origPlaySfx(key);
  };

  api.skipSplash();
  api.startNewGame();
  stepGame(sb, 3.0, 0.05);
  assert.strictEqual(st.phase, 'AIMING_IDLE', 'Expected AIMING_IDLE before bowling');

  // Clear other hazards and place active rabbit dead-center mid-lane
  st.world.frog.active = false;
  st.world.poopDecal.active = false;
  st.world.rabbit.active = true;
  st.world.rabbit.x = 199;
  st.world.rabbit.y = 410;
  st.world.rabbit.vx = 0;
  st.world.rabbit.phase = 'squat';
  st.world.rabbit.squatTimer = 0;
  st.world.rabbit.poopDropped = true;

  api.bowlBall(7);
  assert.strictEqual(st.phase, 'BALL_THROWING');
  assert(st.throwState && st.throwState.leftBall, 'Expected non-null throwState.leftBall on throw start');

  let prevBall = { x: st.throwState.leftBall.x, y: st.throwState.leftBall.y };
  let maxJumpPx = 0;
  let rabbitHitSeen = false;
  let lastU = st.throwState.u;
  let ticks = 0;

  while (st.phase === 'BALL_THROWING' && ticks++ < 60) {
    stepGame(sb, 0.05, 0.05);
    if (st.phase === 'BALL_THROWING') {
      assert(st.throwState && st.throwState.leftBall, `Expected throwState.leftBall to remain non-null while BALL_THROWING (tick ${ticks})`);
      const lb = st.throwState.leftBall;
      const jump = Math.hypot(lb.x - prevBall.x, lb.y - prevBall.y);
      if (jump > maxJumpPx) maxJumpPx = jump;
      prevBall = { x: lb.x, y: lb.y };
      lastU = st.throwState.u;
      if (st.throwState.rabbitHit && !rabbitHitSeen) {
        rabbitHitSeen = true;
        assert.strictEqual(st.phase, 'BALL_THROWING', 'Ball must keep rolling in BALL_THROWING immediately after rabbit hit');
        assert.strictEqual(st.world.rabbit.phase, 'hop_out', 'Rabbit should startle into hop_out');
        assert.strictEqual(st.world.rabbit.vx, -210, 'Rabbit should hop left off lane when ball deflects right');
      }
    }
  }

  assert.strictEqual(rabbitHitSeen, true, 'Expected ball to hit active rabbit mid-lane');
  assert(maxJumpPx <= 45, `Expected continuous ball movement (max per-tick jump <= 45px), got ${maxJumpPx.toFixed(2)}px`);
  assert(Math.abs(lastU) >= 1.05, `Expected ball to deflect into gutter (|u| >= 1.05), got ${lastU}`);
  assert.strictEqual(st.phase, 'POST_THROW_REACTION', `Expected POST_THROW_REACTION when roll completes, got ${st.phase}`);
  assert.strictEqual(st.lastRollResult.pins, 0, 'Expected 0-pin miss after rabbit deflection');
  assert.strictEqual(st.scorer.standingPinsCount, 10, 'Expected all 10 pins still standing after rabbit deflection');
  assert.strictEqual(st.scorer.getFrameDisplay(0).rolls[0], '-', 'Expected "-" miss recorded on scoreboard');
  assert(sfxPlayed.includes('sfx_reindeer_bonk'), `Expected impact SFX on rabbit hit, saw ${JSON.stringify(sfxPlayed)}`);

  // Verify startled rabbit with negative vx exits cleanly off left edge
  stepGame(sb, 2.0, 0.05);
  assert.strictEqual(st.world.rabbit.active, false, 'Expected startled rabbit to deactivate after hopping off left edge');
});

// 9. Loop 1: OpenGraph / Twitter meta tags & static OG card + icons
runTest('Loop 1: OpenGraph/Twitter meta tags, absolute og:image URL, 1200x630 <250KB card & icons', () => {
  const html = readTextIfExists('index.html');
  assert(html.includes('property="og:image" content="https://taylorlehman.com/elfbowl/assets/og-card.png"'),
    'index.html must include absolute og:image URL');
  assert(html.includes('property="og:title"'), 'index.html must include og:title');
  assert(html.includes('property="og:description"'), 'index.html must include og:description');
  assert(html.includes('name="twitter:card" content="summary_large_image"'), 'index.html must include twitter:card');
  assert(html.includes('href="assets/favicon-32.png"'), 'index.html must link assets/favicon-32.png');
  assert(html.includes('href="assets/apple-touch-icon.png"'), 'index.html must link assets/apple-touch-icon.png');

  function readPngInfo(rel) {
    const full = path.join(ROOT, rel);
    assert(fs.existsSync(full), `Missing static image asset: ${rel}`);
    const buf = fs.readFileSync(full);
    assert(buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47,
      `File is not a valid PNG: ${rel}`);
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
  }

  const og = readPngInfo('assets/og-card.png');
  assert.strictEqual(og.width, 1200, `Expected og-card.png width 1200, got ${og.width}`);
  assert.strictEqual(og.height, 630, `Expected og-card.png height 630, got ${og.height}`);
  assert(og.bytes < 250 * 1024, `Expected og-card.png < 250 KB, got ${og.bytes} bytes`);

  const fav = readPngInfo('assets/favicon-32.png');
  assert.strictEqual(fav.width, 32, `Expected favicon-32.png width 32, got ${fav.width}`);
  assert.strictEqual(fav.height, 32, `Expected favicon-32.png height 32, got ${fav.height}`);

  const apple = readPngInfo('assets/apple-touch-icon.png');
  assert.strictEqual(apple.width, 180, `Expected apple-touch-icon.png width 180, got ${apple.width}`);
  assert.strictEqual(apple.height, 180, `Expected apple-touch-icon.png height 180, got ${apple.height}`);
});

// 10. Loop 2: <50ms boot loader, defer/async audio split, portrait thumb dock & touch copy
runTest('Loop 2: #boot-loader, defer/async audio refreshSounds, portrait thumb dock & touch copy', () => {
  const html = readTextIfExists('index.html');
  const css = readTextIfExists('styles.css');
  assert(html.includes('id="boot-loader"'), 'index.html must include #boot-loader');
  assert(html.includes('id="mobile-thumb-btn"'), 'index.html must include #mobile-thumb-btn');
  assert(/<script\s+defer\s+src="assets\/graphics_bundle\.js"/.test(html), 'graphics_bundle.js must use defer');
  assert(/<script\s+defer\s+src="src\/game\.js"/.test(html), 'src/game.js must use defer');
  assert(/<script\s+async\s+src="assets\/sounds_bundle\.js"/.test(html), 'sounds_bundle.js must use async');
  assert(html.indexOf('src="src/game.js"') < html.indexOf('src="assets/sounds_bundle.js"'),
    'async sounds_bundle.js must appear after src/game.js');
  assert(css.includes('@media (orientation: portrait) and (pointer: coarse)'),
    'styles.css must gate portrait thumb dock behind @media (orientation: portrait) and (pointer: coarse)');

  const sb = createBrowserSandbox({ touchCapable: true });
  const root = getApiWrapper(sb);
  const st = root.state;
  const audio = root.engine.audio;

  assert.strictEqual(sb.document.getElementById('boot-loader').hidden, true, '#boot-loader must hide inside boot()');
  assert.strictEqual(typeof audio.refreshSounds, 'function', 'AudioEngine.prototype.refreshSounds must exist');
  assert(Object.keys(audio.htmlPool).length >= EXPECTED_SOUNDS_KEYS.length,
    `Expected async sounds_bundle.js hydrated via refreshSounds(), got ${Object.keys(audio.htmlPool).length}`);

  // Touch-aware splash & tutorial copy
  sb.clearDrawTrace();
  root.api.renderNow();
  assert(sb.drawCalls.some((c) => c.op === 'fillText' && c.t === 'Tap anywhere to skip'),
    'Expected touch-aware splash prompt on touch devices');

  // Portrait thumb dock advances SPLASH -> TITLE -> GAMEPLAY and bowls on touchstart
  const thumbBtn = sb.document.getElementById('mobile-thumb-btn');
  thumbBtn.dispatchEvent({ type: 'touchstart', preventDefault() {} });
  assert.strictEqual(st.screen, 'TITLE', 'Thumb button touchstart on SPLASH_MATURE must advance to TITLE');

  thumbBtn.dispatchEvent({ type: 'touchstart', preventDefault() {} });
  assert.strictEqual(st.screen, 'GAMEPLAY', 'Thumb button touchstart on TITLE must start GAMEPLAY');
  stepGame(sb, 3.0, 0.05);
  assert.strictEqual(st.phase, 'AIMING_IDLE', 'Expected AIMING_IDLE');

  sb.clearDrawTrace();
  root.api.renderNow();
  assert(sb.drawCalls.some((c) => c.op === 'fillText' && c.t === 'Tap anywhere below'),
    'Expected touch-aware Frame 1 tutorial copy on touch devices');

  thumbBtn.dispatchEvent({ type: 'touchstart', preventDefault() {} });
  assert.strictEqual(st.phase, 'BALL_THROWING', 'Thumb button touchstart during AIMING_IDLE must bowl');
});

// 11. Loop 5: ?cup=CODE mini-leaderboards, Ctrl+X skipRemote cheat guard, #score-share-bar & localStorage guard
runTest('Loop 5: ?cup=CODE mini-leaderboards, Ctrl+X remote cheat guard, #score-share-bar & localStorage', () => {
  const store = {};
  const mockStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
  };
  const sb = createBrowserSandbox({
    locationHref: 'http://localhost/?cup=acme&utm_source=slack',
    localStorage: mockStorage,
  });
  const root = getApiWrapper(sb);
  const api = root.api;
  const st = root.state;
  const fb = sb.window.ElfBowl.Firebase;

  assert.strictEqual(typeof sb.window.URLSearchParams, 'undefined', 'VM sandbox must stay without URLSearchParams');
  assert.strictEqual(st.cupCode, 'ACME', 'Pure ES5 parser must extract & uppercase ?cup=acme');
  assert.strictEqual(st.screen, 'TITLE', 'Valid ?cup= param should auto-skip splash to TITLE');
  assert.strictEqual(fb.sanitizeCupCode('x'), null, '1-char cup code must be rejected');
  assert.strictEqual(fb.sanitizeCupCode('toolong'), null, '6+ char cup code must be rejected');
  assert.strictEqual(fb.formatCupName('TaylorVeryLongName', 'ACME'), '[ACME] TaylorVeryL',
    'Cup-prefixed name must stay <= 18 chars');
  assert(fb.formatCupName('TaylorVeryLongName', 'ACME').length <= 18);

  // Play a cheated 300 game and verify skipRemote flag is passed to fb.submitScore
  api.startNewGame();
  assert.strictEqual(st.cheatedThisGame, false, 'Fresh game must start with cheatedThisGame === false');
  sb.dispatchKey('x', { ctrlKey: true, code: 'KeyX' });
  assert.strictEqual(st.cheatedThisGame, true, 'Ctrl+X must set state.cheatedThisGame === true');

  let guard = 0;
  while (st.screen !== 'GAME_OVER' && guard++ < 400) {
    if (st.screen === 'GAMEPLAY' && st.phase === 'AIMING_IDLE') api.bowlBall(7);
    stepGame(sb, 0.2, 0.05);
  }
  assert.strictEqual(st.screen, 'GAME_OVER', 'Expected GAME_OVER');

  let capturedOpts = null;
  const origSubmit = fb.submitScore;
  fb.submitScore = function (entry, opts) {
    capturedOpts = opts;
    return origSubmit(entry, opts);
  };

  root.engine.handleCanvasClick(600, 376);
  assert.strictEqual(sb.document.getElementById('btn-tab-cup').hidden, false, '#btn-tab-cup must be visible for ?cup=ACME');
  assert.strictEqual(sb.document.getElementById('score-submit-bar').hidden, false, '#score-submit-bar visible before submit');

  api.registerCurrentScore('TaylorLongNameTest');
  assert(capturedOpts && capturedOpts.skipRemote === true, 'Cheated run must pass { skipRemote: true } to fb.submitScore');
  assert.strictEqual(sb.document.getElementById('score-submit-bar').hidden, true, '#score-submit-bar must hide after submit');
  assert.strictEqual(sb.document.getElementById('score-share-bar').hidden, false, '#score-share-bar must reveal after submit');
  assert.strictEqual(store.elfbowl_name, 'TaylorLongNameTest', 'Player name must persist in guarded localStorage');

  const top = fb.getLocalScores(10);
  assert(top[0].name.startsWith('[ACME] '), `Expected [ACME] prefixed name, got ${top[0].name}`);
  assert(top[0].name.length <= 18, `Expected <= 18 char stored name, got ${top[0].name.length}`);

  const shareText = api.buildShareStandingsText();
  assert(shareText.includes('#ACME') && shareText.includes('https://taylorlehman.com/elfbowl/?cup=ACME'),
    `Expected share standings text to include #ACME and cup URL, got:\n${shareText}`);
});

const failed = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} tests passed.`);
process.exit(failed.length === 0 ? 0 : 1);
