(function (global) {
  'use strict';

  var ElfBowl = (global.ElfBowl = global.ElfBowl || {});

  var STORY_LINES = [
    'An Internet Christmas Story',
    '',
    "'Twas the night before Christmas,",
    'and at the North Pole,',
    "Santa's sleigh was packed tight,",
    'the reindeer ready to go.',
    '',
    'When out in the snow,',
    'there arose such a clatter,',
    'St. Nick sprang from the can,',
    'to see what was the matter.',
    '',
    '"The elves are on strike!"',
    'cried Mrs. Claus with disdain.',
    '"What shall we do, Santa?',
    'C\'mon, rack your fat brain!"',
    '',
    "Santa's face began to sparkle,",
    'he shouted "Merry Christmas to All!"',
    'He dashed to the coat closet,',
    'And grabbed his 16 pound ball.',
    '',
    'Santa began to laugh so hard,',
    'His stomach was rolling,',
    '"Come on, you old woman,',
    'Its time for Elf Bowling..."',
    '',
    'Yes, Virginia...',
    'There really is Elf Bowling.'
  ];

  var RULES_LINES = [
    'The Official Elf Bowling Rules',
    '',
    'Trouble brews in the Arctic north. The recent',
    'explosion of online Christmas purchases has more',
    'than doubled the demand on the typically lazy',
    'workers of the ETMU (Elf Toy Makers Union).',
    '',
    'Under the legal advice of Elliot Elf, the',
    "union's chief counsel, the elves have decided to",
    "strike against Santa's Workshop, Inc.",
    '',
    'Upon hearing the news, President Claus knows',
    'there is only one way to resolve this conflict',
    'in time for Christmas... Elf Bowling!',
    '',
    'Just press the space bar or click the mouse to',
    'stop the lane marker where you want Santa to aim',
    'his jolly ball. Just like real bowling, you',
    'will get two chances per frame to knock the lazy',
    'ass elves out of the picket line and back into',
    'the workshop. Just a word of warning, these',
    'elves will do everything they can to distract,',
    'tease, and humiliate you in the process.',
    '',
    "Click Play when you're polished",
    'and ready to Elf Bowl.'
  ];

  var BULB_COLORS = ['#FF2222', '#22DD44', '#2266FF', '#FFEE11', '#22EEFF', '#EE44FF', '#FF8811'];

  var PIN_DOT_COORDS = [
    { id: 7, x: 361, y: 513 },
    { id: 8, x: 387, y: 513 },
    { id: 9, x: 413, y: 513 },
    { id: 10, x: 439, y: 513 },
    { id: 4, x: 373, y: 538 },
    { id: 5, x: 400, y: 538 },
    { id: 6, x: 426, y: 538 },
    { id: 2, x: 386, y: 562 },
    { id: 3, x: 412, y: 562 },
    { id: 1, x: 400, y: 586 }
  ];

  var SCOREBOARD_BULB_COORDS = [
    { x: 145, y: 24, c: 0 }, { x: 240, y: 22, c: 1 }, { x: 335, y: 22, c: 2 },
    { x: 430, y: 22, c: 3 }, { x: 525, y: 22, c: 4 }, { x: 620, y: 24, c: 5 },
    { x: 702, y: 34, c: 6 }, { x: 748, y: 112, c: 2 }, { x: 655, y: 162, c: 1 },
    { x: 545, y: 162, c: 5 }, { x: 425, y: 162, c: 0 }, { x: 310, y: 162, c: 4 },
    { x: 195, y: 162, c: 3 }, { x: 108, y: 152, c: 2 }, { x: 84, y: 84, c: 4 }
  ];

  function isTouchDevice() {
    try {
      if ('ontouchstart' in global) return true;
      if (global.navigator && global.navigator.maxTouchPoints > 0) return true;
    } catch (_e) {}
    return false;
  }

  function Renderer() {
    this.images = {};
    this.meta = {};
    this._loadAssets();
  }

  Renderer.prototype._loadAssets = function () {
    var gfx = global.ELF_BOWL_GRAPHICS || {};
    var meta = global.ELF_BOWL_GRAPHICS_META || {};
    this.meta = meta;
    var keys = Object.keys(gfx);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var src = gfx[k];
      if (!src) continue;
      if (typeof global.Image === 'function') {
        var img = new global.Image();
        img.src = src;
        this.images[k] = img;
      }
    }
  };

  Renderer.prototype.refreshAssets = function () {
    this._loadAssets();
  };

  Renderer.prototype._getReadyImage = function (key) {
    var img = this.images[key];
    if (!img) return null;
    if (img.complete === false) return null;
    var w = img.naturalWidth || img.width || 0;
    var h = img.naturalHeight || img.height || 0;
    if (w <= 0 || h <= 0) return null;
    return { img: img, w: w, h: h };
  };

  Renderer.prototype._drawSprite = function (ctx, key, frameIdx, x, y, drawW, drawH, opts) {
    var ready = this._getReadyImage(key);
    if (!ready) return false;
    var m = (this.meta && this.meta[key]) || {};
    var frameCount = Math.max(1, m.frameCount || 1);
    var fw = m.frameWidth || Math.floor(ready.w / frameCount);
    var fh = m.frameHeight || ready.h;
    var ax = (opts && typeof opts.anchorX === 'number')
      ? opts.anchorX
      : (typeof m.anchorX === 'number' ? m.anchorX : 0.5);
    var ay = (opts && typeof opts.anchorY === 'number')
      ? opts.anchorY
      : (typeof m.anchorY === 'number' ? m.anchorY : 1.0);

    var f = Math.abs(Math.floor(frameIdx || 0)) % frameCount;
    var sx = f * fw;
    var sy = 0;
    if (sx + fw > ready.w) {
      sx = 0;
      fw = Math.min(fw, ready.w);
    }
    if (fh > ready.h) fh = ready.h;

    if (!(fw > 0 && fh > 0 && drawW > 0 && drawH > 0)) return false;
    if (!isFinite(x) || !isFinite(y)) return false;

    ctx.save();
    if (opts && typeof opts.alpha === 'number') {
      ctx.globalAlpha = Math.max(0, Math.min(1, opts.alpha));
    }
    ctx.translate(x, y);
    if (opts && opts.rotation) {
      ctx.rotate(opts.rotation);
    }
    if (opts && opts.flipX) {
      ctx.scale(-1, 1);
    }
    ctx.drawImage(ready.img, sx, sy, fw, fh, -drawW * ax, -drawH * ay, drawW, drawH);
    ctx.restore();
    return true;
  };

  Renderer.prototype.render = function (ctx, state) {
    ctx.save();
    ctx.clearRect(0, 0, 800, 600);

    var s = state.screen;
    if (s === 'SPLASH_MATURE') {
      this._renderSplashMature(ctx, state);
    } else if (s === 'TITLE' || s === 'RULES') {
      this._renderTitleOrRules(ctx, state);
    } else if (s === 'GAME_OVER') {
      this._renderGameOver(ctx, state);
    } else {
      this._renderGameplay(ctx, state);
    }

    if (state.modal) {
      this._renderModal(ctx, state);
    }

    if (state.toast && state.toast.timer > 0) {
      this._renderToast(ctx, state.toast.text, state.muted);
    }

    ctx.restore();
  };

  Renderer.prototype._renderSplashMature = function (ctx, state) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 800, 600);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FF1A1A';
    ctx.font = 'bold 28px Impact, "Arial Black", sans-serif';
    ctx.fillText('FOR MATURE AUDIENCES ONLY', 400, 210);

    var t = state.stateTimer;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 20px Arial, Helvetica, sans-serif';
    if (t >= 1.0 && t < 3.2) {
      ctx.fillText('Despite the cartoon nature, this game is not for children!', 400, 285);
    } else if (t >= 3.5) {
      ctx.fillText('Please view at your own discretion!', 400, 285);
    }

    ctx.fillStyle = '#555555';
    ctx.font = '12px Arial, sans-serif';
    ctx.fillText(isTouchDevice() ? 'Tap anywhere to skip' : 'Click or press any key to skip', 400, 560);
  };

  Renderer.prototype._drawWinterBackdrop = function (ctx) {
    if (!this._drawSprite(ctx, 'bg_title_finale', 0, 0, 0, 800, 600, { anchorX: 0, anchorY: 0 })) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, 800, 145);

      ctx.fillStyle = '#7D8EC6';
      ctx.fillRect(0, 145, 800, 455);

      // Jagged icy mountains
      var peaks = [
        [0, 165], [85, 78], [160, 140], [220, 95], [295, 148],
        [375, 82], [450, 145], [535, 88], [610, 142], [700, 76], [800, 155]
      ];
      ctx.fillStyle = '#9BB8EC';
      ctx.beginPath();
      ctx.moveTo(0, 165);
      for (var i = 0; i < peaks.length; i++) {
        ctx.lineTo(peaks[i][0], peaks[i][1]);
      }
      ctx.lineTo(800, 165);
      ctx.closePath();
      ctx.fill();

      // White snow caps
      ctx.fillStyle = '#EEF6FF';
      var caps = [[85, 78], [220, 95], [375, 82], [535, 88], [700, 76]];
      for (var c = 0; c < caps.length; c++) {
        ctx.beginPath();
        ctx.moveTo(caps[c][0], caps[c][1]);
        ctx.lineTo(caps[c][0] - 28, caps[c][1] + 28);
        ctx.lineTo(caps[c][0], caps[c][1] + 20);
        ctx.lineTo(caps[c][0] + 26, caps[c][1] + 28);
        ctx.closePath();
        ctx.fill();
      }
    }
  };

  Renderer.prototype._drawPillButton = function (ctx, btn, isHovered) {
    var x = btn.x;
    var y = btn.y;
    var w = btn.w;
    var h = btn.h;
    var r = h / 2;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(x + r, y + h);
    ctx.arc(x + r, y + r, r, Math.PI / 2, Math.PI * 1.5);
    ctx.closePath();

    var grad = ctx.createLinearGradient(x, y, x, y + h);
    if (isHovered) {
      grad.addColorStop(0, '#FFD43B');
      grad.addColorStop(0.5, '#FF9900');
      grad.addColorStop(1, '#CC5500');
    } else {
      grad.addColorStop(0, '#FF4A4A');
      grad.addColorStop(0.45, '#D80000');
      grad.addColorStop(1, '#850000');
    }
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#000000';
    ctx.stroke();

    // Inner top specular highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + r, y + 3);
    ctx.lineTo(x + w - r, y + 3);
    ctx.stroke();

    ctx.fillStyle = isHovered ? '#111111' : '#FFFFFF';
    ctx.font = 'italic 900 ' + (btn.fontSize || 16) + 'px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(btn.label, x + w / 2, y + h / 2 + 1);
    ctx.restore();
  };

  Renderer.prototype._drawElfBowlingLogo = function (ctx, cx, cy, w, h) {
    if (!this._drawSprite(ctx, 'logo_elf_bowling', 0, cx, cy, w, h, { anchorX: 0.5, anchorY: 0.5 })) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'italic 900 52px "Comic Sans MS", Impact, cursive';
      ctx.lineWidth = 9;
      ctx.strokeStyle = '#000000';
      ctx.strokeText('elf', -40, -28);
      ctx.strokeText('bowling', -18, 22);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('elf', -40, -28);
      ctx.fillText('bowling', -18, 22);

      // Bowling ball & 2 pins graphic
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(118, -8, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(111, -16, 4, 0, Math.PI * 2);
      ctx.arc(121, -18, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };

  Renderer.prototype._drawBulb = function (ctx, x, y, colorIdx, lit, w, h) {
    var frame = colorIdx + (lit ? 0 : 7);
    var bw = w || 24;
    var bh = h || 28;
    if (!this._drawSprite(ctx, 'ui_christmas_bulb', frame, x, y, bw, bh, { anchorX: 0.5, anchorY: 0.5 })) {
      var col = BULB_COLORS[colorIdx % BULB_COLORS.length];
      ctx.save();
      ctx.translate(x, y);
      if (lit) {
        ctx.shadowColor = col;
        ctx.shadowBlur = 12;
      }
      ctx.fillStyle = '#2A4A22';
      ctx.fillRect(-4, -12, 8, 6);
      ctx.fillStyle = lit ? col : '#3B3F46';
      ctx.beginPath();
      ctx.ellipse(0, 2, 7, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#000000';
      ctx.stroke();
      if (lit) {
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath();
        ctx.ellipse(-2, -1, 2, 4, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  };

  Renderer.prototype._drawBorderLights = function (ctx, globalTime) {
    var phase = Math.floor(globalTime / 0.5) % 2;
    ctx.save();
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 3;

    // Left cord
    ctx.beginPath();
    ctx.moveTo(22, 10);
    ctx.lineTo(22, 572);
    ctx.lineTo(778, 572);
    ctx.lineTo(778, 10);
    ctx.stroke();

    var idx = 0;
    var y;
    for (y = 38; y <= 530; y += 72) {
      this._drawBulb(ctx, 22, y, idx % 7, (idx % 2) === phase);
      idx++;
    }
    var x;
    for (x = 76; x <= 724; x += 82) {
      this._drawBulb(ctx, x, 572, idx % 7, (idx % 2) === phase);
      idx++;
    }
    for (y = 530; y >= 38; y -= 72) {
      this._drawBulb(ctx, 778, y, idx % 7, (idx % 2) === phase);
      idx++;
    }
    ctx.restore();
  };

  Renderer.prototype._drawSnowflakes = function (ctx, flakes) {
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.3;
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      if (f.isCrystal) {
        var r = f.size;
        ctx.beginPath();
        ctx.moveTo(f.x - r, f.y);
        ctx.lineTo(f.x + r, f.y);
        ctx.moveTo(f.x, f.y - r);
        ctx.lineTo(f.x, f.y + r);
        ctx.moveTo(f.x - r * 0.7, f.y - r * 0.7);
        ctx.lineTo(f.x + r * 0.7, f.y + r * 0.7);
        ctx.moveTo(f.x - r * 0.7, f.y + r * 0.7);
        ctx.lineTo(f.x + r * 0.7, f.y - r * 0.7);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  };

  Renderer.prototype._renderTitleOrRules = function (ctx, state) {
    this._drawWinterBackdrop(ctx);

    // Santa Medallion
    if (!this._drawSprite(ctx, 'santa_medallion', 0, 128, 165, 184, 184, { anchorX: 0.5, anchorY: 0.5 })) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(128, 165, 86, 0, Math.PI * 2);
      ctx.fillStyle = '#B8DCFA';
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#D61A1A';
      ctx.stroke();
      ctx.fillStyle = '#111';
      ctx.font = 'bold 18px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SANTA', 128, 170);
      ctx.restore();
    }

    this._drawElfBowlingLogo(ctx, 440, 122, 490, 142);

    if (state.cupCode) {
      ctx.save();
      var rx = 242;
      var ry = 208;
      var rw = 316;
      var rh = 28;
      var rr = 14;
      ctx.beginPath();
      ctx.moveTo(rx + rr, ry);
      ctx.lineTo(rx + rw - rr, ry);
      ctx.arc(rx + rw - rr, ry + rr, rr, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(rx + rr, ry + rh);
      ctx.arc(rx + rr, ry + rr, rr, Math.PI / 2, Math.PI * 1.5);
      ctx.closePath();
      ctx.fillStyle = '#152A55';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#FFEE00';
      ctx.stroke();
      ctx.fillStyle = '#FFEE00';
      ctx.font = 'bold 13px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('GROUP CUP ACTIVE: #' + state.cupCode, rx + rw / 2, ry + rh / 2 + 0.5);
      ctx.restore();
    }

    // Tan Parchment Scroll (x: 185..615, y: 248..495)
    if (!this._drawSprite(ctx, 'ui_scroll', 0, 185, 248, 430, 247, { anchorX: 0, anchorY: 0 })) {
      ctx.save();
      ctx.fillStyle = '#C6BC98';
      ctx.strokeStyle = '#554A2E';
      ctx.lineWidth = 2.5;
      ctx.fillRect(195, 252, 410, 238);
      ctx.strokeRect(195, 252, 410, 238);
      ctx.fillStyle = '#9F946E';
      ctx.fillRect(185, 248, 430, 12);
      ctx.fillRect(185, 483, 430, 12);
      ctx.restore();
    }

    // Clipped scrolling text inside parchment (above bottom curled lip)
    var lines = state.screen === 'RULES' ? RULES_LINES : STORY_LINES;
    var lineHeight = state.screen === 'RULES' ? 21 : 22;
    ctx.save();
    ctx.beginPath();
    ctx.rect(215, 264, 375, 200);
    ctx.clip();
    ctx.fillStyle = '#1C1409';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var i = 0; i < lines.length; i++) {
      var ly = state.scrollTextY + i * lineHeight;
      if (ly > 240 && ly < 470) {
        ctx.font = i === 0 ? 'bold 17px Georgia, serif' : 'bold 14px Georgia, serif';
        ctx.fillText(lines[i], 402, ly);
      }
    }
    ctx.restore();

    // Bottom-Left Idle Elf & Bottom-Right Picket Elf (Z = 40)
    var idleFrame = Math.floor(state.globalTime * 2) % 2;
    var leftBob = Math.sin(state.globalTime * 3) * 2;
    this._drawElfEntity(ctx, 'idle', idleFrame, 118, 532 + leftBob, 84, 140);

    var picketFrame = Math.floor(state.globalTime * 2.5) % 2;
    this._drawElfEntity(ctx, 'sign_local', picketFrame, 682, 532, 130, 210);

    // Buttons PLAY / RULES / QUIT
    var buttons = state.uiButtons || [];
    for (var b = 0; b < buttons.length; b++) {
      this._drawPillButton(ctx, buttons[b], state.hoverButtonId === buttons[b].id);
    }

    this._drawSnowflakes(ctx, state.world.snowflakes);
    this._drawBorderLights(ctx, state.globalTime);
  };

  Renderer.prototype._renderGameOver = function (ctx, state) {
    this._drawWinterBackdrop(ctx);

    this._drawElfBowlingLogo(ctx, 400, 118, 490, 138);

    // Center 3 Dancing Elves synced to beat
    var danceFrame = Math.floor(state.globalTime * 7.6) % 4;
    var xs = [322, 400, 478];
    for (var i = 0; i < xs.length; i++) {
      this._drawElfEntity(ctx, 'dance', (danceFrame + i) % 4, xs[i], 408, 84, 136);
    }

    // Left buttons: PLAY, QUIT
    var buttons = state.uiButtons || [];
    for (var b = 0; b < buttons.length; b++) {
      this._drawPillButton(ctx, buttons[b], state.hoverButtonId === buttons[b].id);
    }

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Right Score Readout
    ctx.fillStyle = '#111111';
    ctx.font = 'italic bold 24px Georgia, serif';
    ctx.fillText('your score', 638, 278);

    var paddedScore = String(Math.max(0, state.scorer.getTotalScore())).padStart(3, '0');
    ctx.font = '900 48px "Arial Black", Impact, sans-serif';
    ctx.fillStyle = '#000000';
    ctx.fillText(paddedScore, 641, 333);
    ctx.fillStyle = '#FFEE00';
    ctx.fillText(paddedScore, 638, 330);

    var regHover = state.hoverButtonId === 'register_score';
    var regLabel = state.registeredCurrentGame ? 'VIEW LEADERBOARD' : 'REGISTER YOUR SCORE';
    this._drawPillButton(
      ctx,
      { id: 'register_score', x: 520, y: 354, w: 236, h: 44, label: regLabel, fontSize: 14 },
      regHover
    );

    // Verbatim Bottom Closing Credits
    ctx.shadowColor = '#7FB6FF';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'italic 48px "Brush Script MT", "Apple Chancery", "Snell Roundhand", cursive';
    ctx.fillText('Merry Christmas', 400, 456);

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#0B0B0B';
    ctx.font = 'italic 22px Georgia, "Times New Roman", serif';
    ctx.fillText('and Happy Holidays!', 400, 492);
    ctx.restore();

    this._drawSnowflakes(ctx, state.world.snowflakes);
    this._drawBorderLights(ctx, state.globalTime);
  };

  Renderer.prototype._renderGameplay = function (ctx, state) {
    var world = state.world;

    // Z = 0: Clean Split-Screen Background
    if (!this._drawSprite(ctx, 'bg_gameplay_split', 0, 0, 0, 800, 600, { anchorX: 0, anchorY: 0 })) {
      this._drawGameplayFallbackBg(ctx);
    }

    // Z = 10: Lane Decals
    if (world.poopDecal.active) {
      if (!this._drawSprite(ctx, 'rabbit_poop', 0, world.poopDecal.x, world.poopDecal.y, 28, 20)) {
        ctx.fillStyle = '#5C3A1B';
        ctx.beginPath();
        ctx.ellipse(world.poopDecal.x, world.poopDecal.y, 10, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (world.frog.squashed) {
      if (!this._drawSprite(ctx, 'frog_kalvin', 3, world.frog.splatX, world.frog.splatY, 52, 34)) {
        ctx.fillStyle = '#AA1111';
        ctx.beginPath();
        ctx.ellipse(world.frog.splatX, world.frog.splatY, 20, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#22AA33';
        ctx.beginPath();
        ctx.ellipse(world.frog.splatX, world.frog.splatY, 15, 7, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Z = 20: Wildlife (Left Panel clipped cleanly to x < 395)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 395, 600);
    ctx.clip();

    if (world.reindeer.active) {
      if (world.reindeer.ko) {
        if (!this._drawSprite(ctx, 'reindeer_ko', 0, 62, 398, 120, 82)) {
          ctx.fillStyle = '#7A4820';
          ctx.beginPath();
          ctx.ellipse(62, 385, 42, 18, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#111111';
          ctx.beginPath();
          ctx.arc(62, 388, 13, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        var rFrame = world.reindeer.entering
          ? Math.floor(state.globalTime * 6) % 2
          : (Math.floor(state.globalTime * 1.2) % 3 === 0 ? 2 : 0);
        if (!this._drawSprite(ctx, 'reindeer_stand', rFrame, world.reindeer.x, world.reindeer.y, 96, 98)) {
          ctx.fillStyle = '#7A4820';
          ctx.fillRect(world.reindeer.x - 28, world.reindeer.y - 58, 56, 36);
          ctx.fillRect(world.reindeer.x + 12, world.reindeer.y - 78, 20, 24);
        }
      }
    }

    if (world.frog.active && !world.frog.squashed) {
      var fFrame = Math.floor(state.globalTime * 5) % 3;
      if (!this._drawSprite(ctx, 'frog_kalvin', fFrame, world.frog.x, world.frog.y, 52, 46)) {
        ctx.fillStyle = '#1BAA2E';
        ctx.beginPath();
        ctx.ellipse(world.frog.x, world.frog.y - 12, 18, 14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#DD1111';
        ctx.fillRect(world.frog.x - 10, world.frog.y - 30, 18, 8);
      }
    }

    if (world.rabbit.active) {
      var rabFrame = world.rabbit.phase === 'squat' ? 3 : (Math.floor(state.globalTime * 7) % 3);
      if (!this._drawSprite(ctx, 'rabbit_hop', rabFrame, world.rabbit.x, world.rabbit.y, 54, 48)) {
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(world.rabbit.x, world.rabbit.y - 16, 16, 13, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    if (world.hawk.active) {
      var hFrame = world.hawk.carryingFrog ? 2 : (Math.floor(state.globalTime * 8) % 2);
      if (!this._drawSprite(ctx, 'hawk_swoop', hFrame, world.hawk.x, world.hawk.y, 110, 82)) {
        ctx.fillStyle = '#6B4423';
        ctx.beginPath();
        ctx.moveTo(world.hawk.x - 40, world.hawk.y - 10);
        ctx.lineTo(world.hawk.x, world.hawk.y + 10);
        ctx.lineTo(world.hawk.x + 40, world.hawk.y - 10);
        ctx.closePath();
        ctx.fill();
      }
    }

    ctx.restore();

    // Z = 30: Aiming Cones (15 + 1), Tutorial Tooltip, Left-Panel Ball
    this._renderAimCones(ctx, state);
    if (state.showTooltip && state.phase === 'AIMING_IDLE') {
      this._renderTutorialTooltip(ctx);
    }

    // Miniature 10-Elf Rack on Left Panel (Z = 40, clipped to Left Panel)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 395, 600);
    ctx.clip();
    this._renderLeftPanelPins(ctx, state);

    if (state.throwState && state.throwState.leftBall) {
      var lb = state.throwState.leftBall;
      var ballFrame = Math.floor(state.globalTime * 16) % 4;
      this._drawBowlingBall(ctx, lb.x, lb.y, lb.size, ballFrame);
    }
    ctx.restore();

    // Z = 40..60: Right Panel Close-Up Pin Deck, Gags, Ball, Pinsetter
    ctx.save();
    ctx.beginPath();
    ctx.rect(405, 0, 395, 600);
    ctx.clip();

    this._renderRightPanelPinsAndGags(ctx, state);

    // Z = 50: Right-Panel Close-Up Bowling Ball
    if (state.throwState && state.throwState.rightBall) {
      var rb = state.throwState.rightBall;
      var rBallFrame = Math.floor(state.globalTime * 14) % 4;
      this._drawBowlingBall(ctx, rb.x, rb.y, rb.size, rBallFrame);
    }

    // Z = 60: Mechanical Pinsetter Claws & Sweep Bar
    this._renderPinsetter(ctx, state);

    ctx.restore();

    // Z = 70: Santa Foreground (Left Panel Bottom-Left)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 395, 600);
    ctx.clip();
    this._renderSanta(ctx, state);
    ctx.restore();

    // Center 10px Black Divider Bar (x: 395..405)
    ctx.fillStyle = '#000000';
    ctx.fillRect(395, 0, 10, 600);

    // Z = 80: Persistent HUD Chrome (scoreboard + bottom 10-pin box)
    this._renderScoreboard(ctx, state);
    this._renderPinBox(ctx, state);
  };

  Renderer.prototype._drawGameplayFallbackBg = function (ctx) {
    // Left Panel
    ctx.fillStyle = '#8F96D4';
    ctx.fillRect(0, 0, 395, 355);
    ctx.fillStyle = '#DDEEFF';
    ctx.fillRect(0, 355, 395, 245);

    // Left Mountain Peak
    ctx.fillStyle = '#6A75B8';
    ctx.beginPath();
    ctx.moveTo(0, 140);
    ctx.lineTo(75, 42);
    ctx.lineTo(165, 140);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(75, 42);
    ctx.lineTo(42, 84);
    ctx.lineTo(75, 72);
    ctx.lineTo(106, 84);
    ctx.closePath();
    ctx.fill();

    // Left Gutters
    ctx.fillStyle = '#4B3E8E';
    ctx.beginPath();
    ctx.moveTo(142, 286);
    ctx.lineTo(257, 286);
    ctx.lineTo(395, 600);
    ctx.lineTo(0, 600);
    ctx.closePath();
    ctx.fill();

    // Left Ice Lane Trapezoid
    var laneGrad = ctx.createLinearGradient(199, 286, 199, 600);
    laneGrad.addColorStop(0, '#D4F2FF');
    laneGrad.addColorStop(0.5, '#77CCFF');
    laneGrad.addColorStop(1, '#2BA4EE');
    ctx.fillStyle = laneGrad;
    ctx.beginPath();
    ctx.moveTo(152, 286);
    ctx.lineTo(247, 286);
    ctx.lineTo(372, 600);
    ctx.lineTo(26, 600);
    ctx.closePath();
    ctx.fill();

    // Left Cave Mouth
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.moveTo(151, 286);
    ctx.lineTo(151, 232);
    ctx.quadraticCurveTo(199, 195, 248, 232);
    ctx.lineTo(248, 286);
    ctx.closePath();
    ctx.fill();

    // Right Panel
    ctx.fillStyle = '#9AA8E0';
    ctx.fillRect(405, 0, 395, 324);
    ctx.fillStyle = '#53459B';
    ctx.fillRect(405, 130, 395, 194);
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.moveTo(425, 324);
    ctx.lineTo(425, 188);
    ctx.quadraticCurveTo(600, 118, 774, 188);
    ctx.lineTo(774, 324);
    ctx.closePath();
    ctx.fill();

    var rLane = ctx.createLinearGradient(600, 324, 600, 600);
    rLane.addColorStop(0, '#DDF6FF');
    rLane.addColorStop(1, '#79CCFA');
    ctx.fillStyle = rLane;
    ctx.beginPath();
    ctx.moveTo(425, 324);
    ctx.lineTo(774, 324);
    ctx.lineTo(800, 600);
    ctx.lineTo(405, 600);
    ctx.closePath();
    ctx.fill();
  };

  Renderer.prototype._drawAimCone = function (ctx, x, y, colorMode) {
    // colorMode: 0 = dark maroon, 1 = bright yellow, 2 = orange, 3 = outer blue
    if (!this._drawSprite(ctx, 'aim_cone', colorMode, x, y, 12, 20)) {
      var fill = '#660A0A';
      if (colorMode === 1) fill = '#FFEE00';
      else if (colorMode === 2) fill = '#FF7700';
      else if (colorMode === 3) fill = '#1166DD';

      ctx.save();
      ctx.fillStyle = fill;
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y - 16);
      ctx.lineTo(x + 5, y);
      ctx.lineTo(x - 5, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  };

  Renderer.prototype._renderAimCones = function (ctx, state) {
    var xs = ElfBowl.Physics.CONE_X_LIST;
    var y = ElfBowl.Physics.CONE_Y;
    var active = state.aim.lockedCone !== null ? state.aim.lockedCone : state.aim.activeCone;
    var prev = state.aim.lockedCone !== null ? -1 : state.aim.prevCone;
    var inSweetSpot = (active === 6 || active === 7 || active === 8);

    for (var i = 0; i < xs.length; i++) {
      var mode = (i <= 1 || i >= 13) ? 3 : 0;
      if (i === active || (inSweetSpot && i === 7)) {
        mode = 1;
      } else if (i === prev) {
        mode = 2;
      }
      this._drawAimCone(ctx, xs[i], y, mode);
    }
    // Stacked reference cone above index 7 (lights up when aiming center +/- 1)
    var sc = ElfBowl.Physics.STATIC_CONE;
    var staticMode = inSweetSpot ? 1 : 0;
    this._drawAimCone(ctx, sc.x, sc.y, staticMode);
  };

  Renderer.prototype._renderTutorialTooltip = function (ctx) {
    ctx.save();
    ctx.fillStyle = '#F7F5FF';
    ctx.strokeStyle = '#6A3DA8';
    ctx.lineWidth = 2;
    ctx.fillRect(132, 386, 134, 52);
    ctx.strokeRect(132, 386, 134, 52);

    ctx.fillStyle = '#1B102E';
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (isTouchDevice()) {
      ctx.fillText('Tap anywhere below', 199, 399);
      ctx.fillText('when the slider is', 199, 413);
      ctx.fillText('here to bowl.', 199, 427);
    } else {
      ctx.fillText('Press the space bar', 199, 399);
      ctx.fillText('when the slider is', 199, 413);
      ctx.fillText('here to bowl.', 199, 427);
    }

    // Red downward arrow pointing to (199, 456)
    ctx.fillStyle = '#DD1111';
    ctx.beginPath();
    ctx.moveTo(195, 438);
    ctx.lineTo(203, 438);
    ctx.lineTo(203, 446);
    ctx.lineTo(208, 446);
    ctx.lineTo(199, 456);
    ctx.lineTo(190, 446);
    ctx.lineTo(195, 446);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  Renderer.prototype._drawBowlingBall = function (ctx, x, y, size, frameIdx) {
    if (!this._drawSprite(ctx, 'bowling_ball', frameIdx, x, y, size, size, { anchorX: 0.5, anchorY: 0.5 })) {
      var r = size / 2;
      ctx.save();
      ctx.fillStyle = '#0D0D11';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3B3B44';
      ctx.beginPath();
      ctx.arc(x + r * 0.15, y - r * 0.18, Math.max(1.5, r * 0.12), 0, Math.PI * 2);
      ctx.arc(x + r * 0.32, y + r * 0.04, Math.max(1.5, r * 0.12), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };

  Renderer.prototype._getElfSpriteInfo = function (pin, globalTime, activeGag) {
    var s = pin.state;
    var anim = Math.floor((pin.animTimer || globalTime) * 6);
    if (s === 'panic') return { key: 'elf_panic', frame: anim % 2, w: 96, h: 144 };
    if (s === 'dodge_sidestep') return { key: 'elf_dodge_sidestep', frame: anim % 2, w: 112, h: 144 };
    if (s === 'dodge_splits') return { key: 'elf_dodge_splits', frame: anim % 2, w: 128, h: 144 };
    if (s === 'tumble') return { key: 'elf_tumble', frame: Math.floor(pin.tumbleTimer * 12) % 4, w: 128, h: 128 };
    if (s === 'knocked_down') return { key: 'elf_knocked_down', frame: pin.knockedVariant % 2, w: 128, h: 96 };
    if (s === 'moon') return { key: 'elf_moon', frame: Math.floor((pin.animTimer || globalTime) * 8) % 4, w: 96, h: 144 };
    if (s === 'fart_strain') {
      var fartFrame = (!activeGag || activeGag.type !== 'fart' || activeGag.phaseTimer < 1.05) ? 0 : 1;
      return { key: 'elf_fart_strain', frame: fartFrame, w: 96, h: 144 };
    }
    if (s === 'nose_pinch') return { key: 'elf_nose_pinch', frame: anim % 2, w: 96, h: 144 };
    if (s === 'sign_local') return { key: 'elf_sign_local', frame: Math.floor((pin.animTimer || globalTime) * 4) % 2, w: 146, h: 212 };
    if (s === 'sign_santasux') return { key: 'elf_sign_santasux', frame: Math.floor((pin.animTimer || globalTime) * 4) % 2, w: 146, h: 212 };
    if (s === 'sign_wages') return { key: 'elf_sign_wages', frame: Math.floor((pin.animTimer || globalTime) * 4) % 2, w: 146, h: 212 };
    if (s === 'dance') return { key: 'elf_dance', frame: Math.floor((pin.animTimer || globalTime) * 7.5) % 4, w: 104, h: 144 };
    return { key: 'elf_idle', frame: Math.floor((pin.animTimer || globalTime) * 1.8) % 2, w: 96, h: 144 };
  };

  Renderer.prototype._drawElfEntity = function (ctx, stateName, frameIdx, x, y, w, h, opts) {
    var keyMap = {
      idle: 'elf_idle',
      panic: 'elf_panic',
      dodge_sidestep: 'elf_dodge_sidestep',
      dodge_splits: 'elf_dodge_splits',
      tumble: 'elf_tumble',
      knocked_down: 'elf_knocked_down',
      moon: 'elf_moon',
      fart_strain: 'elf_fart_strain',
      nose_pinch: 'elf_nose_pinch',
      sign_local: 'elf_sign_local',
      sign_santasux: 'elf_sign_santasux',
      sign_wages: 'elf_sign_wages',
      dance: 'elf_dance'
    };
    var spriteKey = keyMap[stateName] || 'elf_idle';
    if (this._drawSprite(ctx, spriteKey, frameIdx, x, y, w, h, opts)) {
      return;
    }

    // Crisp 1999 cartoon fallback elf
    ctx.save();
    ctx.translate(x, y);
    if (opts && opts.rotation) ctx.rotate(opts.rotation);
    var scale = h / 144;
    ctx.scale(scale, scale);

    if (stateName === 'knocked_down') {
      ctx.fillStyle = '#009933';
      ctx.fillRect(-42, -26, 72, 22);
      ctx.fillStyle = '#F59B23';
      ctx.fillRect(30, -24, 16, 12);
      ctx.fillStyle = '#FFD2B3';
      ctx.beginPath();
      ctx.arc(-44, -18, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    // Curled orange-gold shoes
    ctx.fillStyle = '#F59B23';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(-14, -6, 13, 6, 0, 0, Math.PI * 2);
    ctx.ellipse(14, -6, 13, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Green tunic
    ctx.fillStyle = '#009933';
    ctx.fillRect(-20, -68, 40, 56);
    ctx.strokeRect(-20, -68, 40, 56);
    ctx.fillStyle = '#111111';
    ctx.fillRect(-20, -40, 40, 7);

    if (stateName === 'moon') {
      ctx.fillStyle = '#FFD0B0';
      ctx.beginPath();
      ctx.arc(-9, -30, 11, 0, Math.PI * 2);
      ctx.arc(9, -30, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Face + beard + red hat
    ctx.fillStyle = '#FFD2B3';
    ctx.beginPath();
    ctx.arc(0, -88, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#EEEEEE';
    ctx.beginPath();
    ctx.ellipse(0, -76, 16, 12, 0, 0, Math.PI);
    ctx.fill();

    ctx.fillStyle = '#D61A1A';
    ctx.beginPath();
    ctx.moveTo(-20, -98);
    ctx.lineTo(4, -134);
    ctx.lineTo(20, -98);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-22, -101, 44, 7);

    if (stateName === 'sign_local' || stateName === 'sign_santasux' || stateName === 'sign_wages') {
      ctx.fillStyle = '#8B5A2B';
      ctx.fillRect(18, -138, 5, 72);
      ctx.fillStyle = '#F2EAD3';
      ctx.fillRect(-16, -162, 68, 36);
      ctx.strokeRect(-16, -162, 68, 36);
      ctx.fillStyle = '#111111';
      ctx.font = 'bold 9px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(stateName === 'sign_santasux' ? 'SANTA SUX!' : 'ON STRIKE!', 18, -142);
    }

    ctx.restore();
  };

  Renderer.prototype._renderLeftPanelPins = function (ctx, state) {
    var pins = state.world.pins;
    for (var i = 0; i < pins.length; i++) {
      var p = pins[i];
      if (p.swept) continue;
      if (!p.standing && p.state === 'knocked_down') continue;
      var info = this._getElfSpriteInfo(p, state.globalTime, state.activeGag);
      var scale = 0.24;
      var drawW = info.w * scale;
      var drawH = info.h * scale;
      var ox = p.state === 'tumble' ? p.tumbleX * 0.22 : 0;
      var oy = (p.state === 'tumble' ? p.tumbleY * 0.22 - 13 : 0) + (p.hoistOffsetY * 0.24);
      this._drawElfEntity(ctx, p.state, info.frame, p.leftX + ox, p.leftY + oy, drawW, drawH, {
        rotation: p.state === 'tumble' ? p.tumbleRot : 0,
        anchorX: 0.5,
        anchorY: p.state === 'tumble' ? 0.5 : 1.0
      });
    }
  };

  Renderer.prototype._drawFartCloud = function (ctx, fc) {
    var fProg = fc.timer / fc.duration;
    var fFrame = Math.min(2, Math.floor(fProg * 3));
    var fAlpha = fProg < 0.7 ? 0.85 : Math.max(0, (1 - fProg) / 0.3);
    if (!this._drawSprite(ctx, 'elf_fart_cloud', fFrame, fc.x, fc.y, 110, 88, {
      alpha: fAlpha,
      anchorX: 0.5,
      anchorY: 0.5,
      flipX: !!fc.flipX
    })) {
      ctx.save();
      ctx.globalAlpha = fAlpha * 0.7;
      ctx.fillStyle = '#6EE622';
      ctx.beginPath();
      ctx.ellipse(fc.x, fc.y, 42, 28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };

  Renderer.prototype._renderRightPanelPinsAndGags = function (ctx, state) {
    var pins = state.world.pins;
    // Render back-to-front by zSub (40 -> 43)
    var sorted = pins.slice().sort(function (a, b) {
      return a.zSub - b.zSub;
    });

    var fc = state.world.fartCloud;
    var fartDrawn = false;
    for (var i = 0; i < sorted.length; i++) {
      var p = sorted[i];
      if (p.swept) continue;
      var info = this._getElfSpriteInfo(p, state.globalTime, state.activeGag);
      var scale = 0.92;
      var dx = p.rightX + p.tumbleX;
      var dy = p.rightY + p.tumbleY + p.hoistOffsetY + (p.state === 'tumble' ? -54 : 0);
      this._drawElfEntity(ctx, p.state, info.frame, dx, dy, info.w * scale, info.h * scale, {
        rotation: p.state === 'tumble' ? p.tumbleRot : 0,
        anchorX: 0.5,
        anchorY: p.state === 'tumble' ? 0.5 : (p.state === 'knocked_down' ? 0.8 : 1.0)
      });
      if (fc.active && fc.pinId === p.id) {
        this._drawFartCloud(ctx, fc);
        fartDrawn = true;
      }
    }

    if (fc.active && !fartDrawn) {
      this._drawFartCloud(ctx, fc);
    }
  };

  Renderer.prototype._renderPinsetter = function (ctx, state) {
    var ps = state.world.pinsetter;
    var pins = state.world.pins;

    // Draw claws whenever lowered
    if (ps.clawY > -210) {
      for (var i = 0; i < pins.length; i++) {
        var p = pins[i];
        var shouldDrawClaw = state.phase === 'PINSETTER_DEPLOY' || p.standing;
        if (!shouldDrawClaw) continue;

        var cx = p.rightX;
        var cy = p.rightY - 108 + ps.clawY + (ps.stuckPinId === p.id ? ps.tugOffsetY : 0);

        var clawFrame = ps.clawsOpen ? 1 : 0;
        if (!this._drawSprite(ctx, 'pinsetter_claw', clawFrame, cx, cy, 84, 220, { anchorX: 0.5, anchorY: 0.72 })) {
          ctx.save();
          ctx.strokeStyle = '#7C8794';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(cx, -20);
          ctx.lineTo(cx, cy);
          ctx.stroke();
          ctx.fillStyle = '#9BA7B4';
          ctx.strokeStyle = '#111111';
          ctx.lineWidth = 2;
          ctx.fillRect(cx - 18, cy, 36, 26);
          ctx.strokeRect(cx - 18, cy, 36, 26);
          ctx.restore();
        }
      }
    }

    // Horizontal Sweep Bar
    if (ps.sweepActive) {
      if (!this._drawSprite(ctx, 'pinsetter_sweep', 0, 600, ps.sweepY, 390, 160)) {
        ctx.save();
        ctx.fillStyle = '#77828E';
        ctx.fillRect(594, -10, 12, ps.sweepY - 12);
        ctx.fillStyle = '#B8C4D0';
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 2;
        ctx.fillRect(412, ps.sweepY - 22, 376, 22);
        ctx.strokeRect(412, ps.sweepY - 22, 376, 22);
        ctx.restore();
      }
    }
  };

  Renderer.prototype._renderSanta = function (ctx, state) {
    var santa = state.world.santa;
    var pose = santa.pose;
    var frame = 0;

    if (pose === 'back_peek') {
      frame = Math.floor(state.globalTime * 1.5) % 2;
      if (!this._drawSprite(ctx, 'santa_back_peek', frame, 110, 600, 140, 120)) {
        ctx.fillStyle = '#D61A1A';
        ctx.beginPath();
        ctx.arc(105, 558, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(105, 592, 38, Math.PI, 0);
        ctx.fill();
      }
    } else if (pose === 'back_throw') {
      frame = santa.throwProgress < 0.35 ? 0 : (santa.throwProgress < 0.7 ? 1 : 2);
      if (!this._drawSprite(ctx, 'santa_back_throw', frame, 120, 600, 236, 206)) {
        ctx.fillStyle = '#D61A1A';
        ctx.fillRect(15, 455, 170, 145);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'italic bold 20px Georgia, serif';
        ctx.fillText('Santa', 70, 520);
      }
    } else if (pose === 'back_celebrate') {
      frame = Math.floor(state.globalTime * 5) % 2;
      if (!this._drawSprite(ctx, 'santa_back_celebrate', frame, 120, 600, 236, 214)) {
        ctx.fillStyle = '#D61A1A';
        ctx.fillRect(20, 440, 165, 160);
      }
    } else if (pose === 'front_happy' || pose === 'front_annoyed') {
      var key = pose === 'front_happy' ? 'santa_front_happy' : 'santa_front_annoyed';
      frame = Math.floor(state.globalTime * 3) % 2;
      if (!this._drawSprite(ctx, key, frame, 122, 600, 216, 196)) {
        ctx.fillStyle = '#D61A1A';
        ctx.fillRect(22, 465, 175, 135);
        ctx.fillStyle = '#FFD2B3';
        ctx.beginPath();
        ctx.arc(110, 460, 32, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  Renderer.prototype._renderScoreboard = function (ctx, state) {
    // Plank x: 95..739, y: 36..181
    if (!this._drawSprite(ctx, 'ui_scoreboard_wood', 0, 95, 36, 644, 145, { anchorX: 0, anchorY: 0 })) {
      ctx.save();
      ctx.fillStyle = '#6E3B16';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3;
      ctx.fillRect(95, 36, 644, 114);
      ctx.strokeRect(95, 36, 644, 114);

      ctx.fillStyle = '#090909';
      ctx.fillRect(112, 48, 610, 78);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'italic bold 24px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Santa', 138, 88);
      ctx.restore();
    }

    // Frame Numbers & Grid (aligned inside ui_scoreboard_wood black cutout to right of Santa)
    var scorer = state.scorer;
    var activeIdx = scorer.gameOver ? -1 : scorer.currentFrame;

    ctx.save();
    for (var i = 0; i < 10; i++) {
      var fx = i < 9 ? 236 + i * 38 : 578;
      var fw = i < 9 ? 38 : 54;
      var fy = 75;
      var fh = 51;
      var isActive = i === activeIdx;

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 11px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), fx + fw / 2, 67);

      ctx.fillStyle = isActive ? '#D0D4EC' : '#ECEEF2';
      ctx.fillRect(fx, fy, fw, fh);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(fx, fy, fw, fh);

      // Top roll divider lines
      if (i < 9) {
        ctx.beginPath();
        ctx.moveTo(fx + 19, fy);
        ctx.lineTo(fx + 19, fy + 22);
        ctx.lineTo(fx + 38, fy + 22);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(fx + 18, fy);
        ctx.lineTo(fx + 18, fy + 22);
        ctx.moveTo(fx + 36, fy);
        ctx.lineTo(fx + 36, fy + 22);
        ctx.moveTo(fx, fy + 22);
        ctx.lineTo(fx + 54, fy + 22);
        ctx.stroke();
      }

      var disp = scorer.getFrameDisplay(i);
      ctx.fillStyle = '#111111';
      ctx.font = 'bold 13px Arial, sans-serif';
      if (i < 9) {
        if (disp.isStrike) {
          ctx.fillText('X', fx + 28, fy + 12);
        } else {
          ctx.fillText(disp.rolls[0], fx + 9.5, fy + 12);
          ctx.fillText(disp.rolls[1], fx + 28.5, fy + 12);
        }
      } else {
        ctx.fillText(disp.rolls[0], fx + 9, fy + 12);
        ctx.fillText(disp.rolls[1], fx + 27, fy + 12);
        ctx.fillText(disp.rolls[2], fx + 45, fy + 12);
      }

      if (disp.cumulative !== null) {
        ctx.font = 'bold 16px Arial, sans-serif';
        ctx.fillText(String(disp.cumulative), fx + fw / 2, fy + 37);
      }
    }
    ctx.restore();

    // EXIT pill button inside right end of scoreboard black cutout
    this._drawPillButton(
      ctx,
      { id: 'exit', x: 642, y: 84, w: 66, h: 26, label: 'EXIT', fontSize: 13 },
      state.hoverButtonId === 'exit'
    );

    // Perimeter cord + 15 twinkling bulbs encircling scoreboard
    ctx.save();
    ctx.strokeStyle = '#132210';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(SCOREBOARD_BULB_COORDS[0].x, SCOREBOARD_BULB_COORDS[0].y + 8);
    for (var bcIdx = 1; bcIdx < SCOREBOARD_BULB_COORDS.length; bcIdx++) {
      var pt = SCOREBOARD_BULB_COORDS[bcIdx];
      ctx.lineTo(pt.x, pt.y + (pt.y < 100 ? 6 : -6));
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    var phase = Math.floor(state.globalTime / 0.5) % 2;
    for (var b = 0; b < SCOREBOARD_BULB_COORDS.length; b++) {
      var bc = SCOREBOARD_BULB_COORDS[b];
      this._drawBulb(ctx, bc.x, bc.y, bc.c, (b % 2) === phase, 28, 32);
    }
  };

  Renderer.prototype._renderPinBox = function (ctx, state) {
    // Outer box x: 344..456, y: 495..599 (112x104)
    if (!this._drawSprite(ctx, 'ui_pin_box', 0, 400, 547, 112, 104, { anchorX: 0.5, anchorY: 0.5 })) {
      ctx.save();
      var grad = ctx.createLinearGradient(344, 495, 456, 599);
      grad.addColorStop(0, '#D8E2EA');
      grad.addColorStop(1, '#A8B8C8');
      ctx.fillStyle = grad;
      ctx.fillRect(344, 495, 112, 104);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2;
      ctx.strokeRect(344, 495, 112, 104);
      ctx.restore();
    }

    var pinMap = {};
    for (var i = 0; i < state.world.pins.length; i++) {
      pinMap[state.world.pins[i].id] = state.world.pins[i].standing;
    }

    ctx.save();
    for (var d = 0; d < PIN_DOT_COORDS.length; d++) {
      var pd = PIN_DOT_COORDS[d];
      var standing = !!pinMap[pd.id];
      ctx.beginPath();
      ctx.arc(pd.x, pd.y, 9, 0, Math.PI * 2);
      ctx.fillStyle = standing ? '#EE0000' : '#3A0808';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#111111';
      ctx.stroke();
      if (standing) {
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.beginPath();
        ctx.arc(pd.x - 3, pd.y - 3, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2 Roll Indicator Dots (356, 588) & (370, 588)
    var rollNum = state.scorer.getCurrentRollNumber();
    var isFresh = state.scorer.isFreshRack();
    var dot1Lit = rollNum >= 1;
    var dot2Lit = rollNum >= 2 && !isFresh;

    var rollDots = [
      { x: 356, y: 588, lit: dot1Lit },
      { x: 370, y: 588, lit: dot2Lit }
    ];
    for (var r = 0; r < rollDots.length; r++) {
      ctx.beginPath();
      ctx.arc(rollDots[r].x, rollDots[r].y, 5, 0, Math.PI * 2);
      ctx.fillStyle = rollDots[r].lit ? '#FFE600' : '#3A0808';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#000000';
      ctx.stroke();
    }
    ctx.restore();
  };

  Renderer.prototype._renderModal = function (ctx, state) {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fillRect(0, 0, 800, 600);

    // When DOM #score-modal overlay is present, let the DOM layer render the crisp interactive modal
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function' && document.getElementById('score-modal')) {
      ctx.restore();
      return;
    }

    if (state.modal.type === 'scores') {
      ctx.fillStyle = '#ECEFF6';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 4;
      ctx.fillRect(170, 92, 460, 416);
      ctx.strokeRect(170, 92, 460, 416);

      ctx.fillStyle = '#152A55';
      ctx.fillRect(174, 96, 452, 46);
      ctx.fillStyle = '#FFEE00';
      ctx.font = 'italic 900 22px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SESSION HIGH SCORES (TEMPORARY)', 400, 119);

      ctx.fillStyle = '#222222';
      ctx.font = '12px Arial, sans-serif';
      ctx.fillText('Current browser window session only (no persistent storage)', 400, 160);

      var list = state.sessionScores || [];
      ctx.textAlign = 'left';
      ctx.font = 'bold 14px monospace';
      if (list.length === 0) {
        ctx.textAlign = 'center';
        ctx.fillText('No scores registered this session yet.', 400, 260);
      } else {
        for (var i = 0; i < Math.min(8, list.length); i++) {
          var rowY = 196 + i * 26;
          ctx.fillStyle = i === 0 ? '#990000' : '#111111';
          ctx.fillText(
            String(i + 1).padStart(2, ' ') + '. ' + list[i].name.slice(0, 18).padEnd(20, ' ') + String(list[i].score).padStart(3, '0'),
            235,
            rowY
          );
        }
      }

      if (!state.modal.registeredThisGame) {
        this._drawPillButton(
          ctx,
          { id: 'modal_register', x: 225, y: 452, w: 165, h: 34, label: 'REGISTER SCORE', fontSize: 13 },
          state.hoverButtonId === 'modal_register'
        );
      }
      this._drawPillButton(
        ctx,
        { id: 'modal_close', x: state.modal.registeredThisGame ? 345 : 415, y: 452, w: 130, h: 34, label: 'CLOSE', fontSize: 14 },
        state.hoverButtonId === 'modal_close'
      );
    }
    ctx.restore();
  };

  Renderer.prototype._renderToast = function (ctx, text) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 20, 32, 0.88)';
    ctx.strokeStyle = '#FFEE00';
    ctx.lineWidth = 2;
    ctx.fillRect(235, 188, 330, 32);
    ctx.strokeRect(235, 188, 330, 32);
    ctx.fillStyle = '#FFEE00';
    ctx.font = 'bold 13px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 400, 204);
    ctx.restore();
  };

  ElfBowl.Renderer = Renderer;
  ElfBowl.STORY_LINES = STORY_LINES;
  ElfBowl.RULES_LINES = RULES_LINES;
})(typeof window !== 'undefined' ? window : globalThis);
