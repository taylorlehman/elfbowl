(function (global) {
  'use strict';

  var ElfBowl = (global.ElfBowl = global.ElfBowl || {});

  var ALL_SOUND_KEYS = [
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
    'bgm_elf_elf_baby',
    'sfx_gameover_chime',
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
    'sfx_reindeer_bonk'
  ];

  function dataUriToArrayBuffer(uri) {
    if (typeof uri !== 'string') return null;
    var commaIdx = uri.indexOf(',');
    if (commaIdx === -1) return null;
    var b64 = uri.slice(commaIdx + 1);
    if (typeof global.atob !== 'function') return null;
    var bin = global.atob(b64);
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function AudioEngine() {
    this.ctx = null;
    this.masterGain = null;
    this.unlocked = false;
    this.muted = false;
    this.buffers = {};
    this.decoding = {};
    this.htmlPool = {};
    this.activeVoice = null; // { type: 'buffer'|'html', node, stop }
    this.activeBgm = null;   // { key, type, node, stop }
    this.activeSfx = [];
    this.lastPlayed = {};
    this._soundsHydrated = false;
    this._loadHookBound = false;
  }

  AudioEngine.prototype.refreshSounds = function () {
    var sounds = global.ELF_BOWL_SOUNDS;
    if (!sounds || typeof sounds !== 'object') return false;
    var keys = Object.keys(sounds);
    if (keys.length === 0) return false;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!this.htmlPool[k] && typeof global.Audio === 'function' && sounds[k]) {
        try {
          var el = new global.Audio(sounds[k]);
          el.preload = 'auto';
          this.htmlPool[k] = el;
        } catch (_e) {
          // Ignore in restricted environments
        }
      }
    }
    this._soundsHydrated = true;
    if (this.ctx) {
      this._preloadBuffers();
    }
    return true;
  };

  AudioEngine.prototype.init = function () {
    var self = this;
    this.refreshSounds();
    if (!this._loadHookBound) {
      this._loadHookBound = true;
      if (typeof global.addEventListener === 'function') {
        global.addEventListener('load', function () {
          self.refreshSounds();
        });
      }
      if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        try {
          var sfxScript = document.querySelector('script[src*="sounds_bundle"]');
          if (sfxScript && typeof sfxScript.addEventListener === 'function') {
            sfxScript.addEventListener('load', function () {
              self.refreshSounds();
            });
          }
        } catch (_e) {}
      }
    }
  };

  AudioEngine.prototype.unlock = function () {
    if (!this.ctx) {
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (typeof AudioCtx === 'function') {
        try {
          this.ctx = new AudioCtx();
          this.masterGain = this.ctx.createGain();
          this.masterGain.gain.value = this.muted ? 0 : 1;
          this.masterGain.connect(this.ctx.destination);
        } catch (_e) {
          this.ctx = null;
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      try {
        this.ctx.resume();
      } catch (_e2) {}
    }
    this.unlocked = true;
    if (!this._soundsHydrated && global.ELF_BOWL_SOUNDS) {
      this.refreshSounds();
    } else {
      this._preloadBuffers();
    }
  };

  AudioEngine.prototype._preloadBuffers = function () {
    if (!this.ctx || typeof this.ctx.decodeAudioData !== 'function') return;
    var sounds = global.ELF_BOWL_SOUNDS || {};
    var keys = Object.keys(sounds);
    for (var i = 0; i < keys.length; i++) {
      this._decodeKey(keys[i], sounds[keys[i]]);
    }
  };

  AudioEngine.prototype._decodeKey = function (key, uri) {
    var self = this;
    if (!uri || this.buffers[key] || this.decoding[key] || !this.ctx) return;
    var arrBuf = dataUriToArrayBuffer(uri);
    if (!arrBuf) return;
    this.decoding[key] = true;
    try {
      this.ctx.decodeAudioData(
        arrBuf.slice(0),
        function (decoded) {
          self.buffers[key] = decoded;
          delete self.decoding[key];
        },
        function () {
          delete self.decoding[key];
        }
      );
    } catch (_e) {
      delete this.decoding[key];
    }
  };

  AudioEngine.prototype.setMuted = function (muted) {
    this.muted = !!muted;
    if (this.masterGain && this.ctx) {
      try {
        this.masterGain.gain.setValueAtTime(this.muted ? 0 : 1, this.ctx.currentTime);
      } catch (_e) {
        this.masterGain.gain.value = this.muted ? 0 : 1;
      }
    }
    if (this.muted) {
      if (this.activeVoice && this.activeVoice.type === 'html' && this.activeVoice.node) {
        try { this.activeVoice.node.pause(); } catch (_e2) {}
      }
      if (this.activeBgm && this.activeBgm.type === 'html' && this.activeBgm.node) {
        try { this.activeBgm.node.muted = true; } catch (_e3) {}
      }
    } else {
      if (this.activeBgm && this.activeBgm.type === 'html' && this.activeBgm.node) {
        try { this.activeBgm.node.muted = false; } catch (_e4) {}
      }
    }
    return this.muted;
  };

  AudioEngine.prototype.toggleMute = function () {
    return this.setMuted(!this.muted);
  };

  AudioEngine.prototype._playBuffer = function (key, opts) {
    opts = opts || {};
    var buf = this.buffers[key];
    if (!buf || !this.ctx || !this.masterGain) return null;
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      try { this.ctx.resume(); } catch (_e) {}
    }
    var src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = !!opts.loop;
    var gainNode = this.ctx.createGain();
    gainNode.gain.value = typeof opts.volume === 'number' ? opts.volume : 1.0;
    src.connect(gainNode);
    gainNode.connect(this.masterGain);
    try {
      src.start(0);
    } catch (_e2) {
      return null;
    }
    return {
      type: 'buffer',
      key: key,
      node: src,
      stop: function () {
        try { src.stop(0); } catch (_e3) {}
      }
    };
  };

  AudioEngine.prototype._playHtml = function (key, opts) {
    opts = opts || {};
    var sounds = global.ELF_BOWL_SOUNDS || {};
    var base = this.htmlPool[key];
    if (!base && sounds[key] && typeof global.Audio === 'function') {
      try {
        base = new global.Audio(sounds[key]);
        this.htmlPool[key] = base;
      } catch (_e) {
        return null;
      }
    }
    if (!base) return null;
    var clone;
    try {
      clone = typeof base.cloneNode === 'function' ? base.cloneNode() : new global.Audio(sounds[key]);
      clone.loop = !!opts.loop;
      clone.volume = typeof opts.volume === 'number' ? Math.max(0, Math.min(1, opts.volume)) : 1.0;
      clone.muted = this.muted;
      var p = clone.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () {});
      }
    } catch (_e2) {
      return null;
    }
    return {
      type: 'html',
      key: key,
      node: clone,
      stop: function () {
        try {
          clone.pause();
          clone.currentTime = 0;
        } catch (_e3) {}
      }
    };
  };

  AudioEngine.prototype._playInternal = function (key, opts) {
    this.lastPlayed[key] = Date.now();
    if (!this._soundsHydrated && global.ELF_BOWL_SOUNDS) {
      this.refreshSounds();
    }
    if (this.muted && !(opts && opts.loop)) {
      return null;
    }
    if (this.ctx && !this.buffers[key]) {
      var sounds = global.ELF_BOWL_SOUNDS || {};
      if (sounds[key]) this._decodeKey(key, sounds[key]);
    }
    if (this.buffers[key]) {
      return this._playBuffer(key, opts);
    }
    return this._playHtml(key, opts);
  };

  AudioEngine.prototype.playSfx = function (key, opts) {
    var handle = this._playInternal(key, opts);
    if (handle) {
      this.activeSfx.push(handle);
      if (this.activeSfx.length > 24) {
        this.activeSfx.shift();
      }
    }
    return handle;
  };

  AudioEngine.prototype.playVoice = function (key, opts) {
    opts = opts || {};
    if (!opts.overlap && this.activeVoice) {
      this.activeVoice.stop();
      this.activeVoice = null;
    }
    var handle = this._playInternal(key, opts);
    if (!opts.overlap) {
      this.activeVoice = handle;
    }
    return handle;
  };

  AudioEngine.prototype.stopVoice = function () {
    if (this.activeVoice) {
      this.activeVoice.stop();
      this.activeVoice = null;
    }
  };

  AudioEngine.prototype.playBgm = function (key, opts) {
    if (key !== 'bgm_elf_elf_baby') {
      // 1999 Guardrail: ONLY bgm_elf_elf_baby is valid BGM (Dance gag + Finale)
      return null;
    }
    if (this.activeBgm && this.activeBgm.key === key) {
      return this.activeBgm;
    }
    this.stopBgm();
    opts = opts || {};
    var handle = this._playInternal(key, {
      loop: true,
      volume: typeof opts.volume === 'number' ? opts.volume : 0.72
    });
    this.activeBgm = handle;
    return handle;
  };

  AudioEngine.prototype.stopBgm = function () {
    if (this.activeBgm) {
      this.activeBgm.stop();
      this.activeBgm = null;
    }
  };

  AudioEngine.prototype.stopAll = function () {
    this.stopVoice();
    this.stopBgm();
    for (var i = 0; i < this.activeSfx.length; i++) {
      this.activeSfx[i].stop();
    }
    this.activeSfx = [];
  };

  ElfBowl.ALL_SOUND_KEYS = ALL_SOUND_KEYS;
  ElfBowl.AudioEngine = AudioEngine;
})(typeof window !== 'undefined' ? window : globalThis);
