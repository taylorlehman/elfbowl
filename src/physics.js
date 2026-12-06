(function (global) {
  'use strict';

  var ElfBowl = (global.ElfBowl = global.ElfBowl || {});

  var CONE_X_LIST = [
    94, 109, 124, 139, 154, 169, 184, 199, 214, 229, 244, 259, 274, 289, 304
  ];
  var CONE_Y = 487;
  var STATIC_CONE = { x: 199, y: 468 };
  var CONE_STEP_SECONDS = 0.08; // 80ms per step (12.5 steps/sec)

  var TRAVEL_DURATION = 1.05;
  var HANDOFF_P = 0.62;
  var PANIC_P = 0.80;
  var REINDEER_HIT_T = 0.85;

  // Exact 800x600 pyramid coordinates (Section 1.4)
  var PIN_LAYOUT = [
    { id: 7,  row: 4, rightX: 468, rightY: 301, zSub: 40, px: -0.66, leftX: 168, leftY: 278 },
    { id: 8,  row: 4, rightX: 556, rightY: 301, zSub: 40, px: -0.22, leftX: 189, leftY: 278 },
    { id: 9,  row: 4, rightX: 644, rightY: 301, zSub: 40, px:  0.22, leftX: 209, leftY: 278 },
    { id: 10, row: 4, rightX: 732, rightY: 301, zSub: 40, px:  0.66, leftX: 230, leftY: 278 },
    { id: 4,  row: 3, rightX: 512, rightY: 339, zSub: 41, px: -0.44, leftX: 178, leftY: 286 },
    { id: 5,  row: 3, rightX: 600, rightY: 339, zSub: 41, px:  0.00, leftX: 199, leftY: 286 },
    { id: 6,  row: 3, rightX: 688, rightY: 339, zSub: 41, px:  0.44, leftX: 220, leftY: 286 },
    { id: 2,  row: 2, rightX: 556, rightY: 376, zSub: 42, px: -0.22, leftX: 189, leftY: 294 },
    { id: 3,  row: 2, rightX: 644, rightY: 376, zSub: 42, px:  0.22, leftX: 209, leftY: 294 },
    { id: 1,  row: 1, rightX: 600, rightY: 414, zSub: 43, px:  0.00, leftX: 199, leftY: 302 }
  ];

  function AimController() {
    this.reset();
  }

  AimController.prototype.reset = function () {
    this.activeCone = 7;
    this.prevCone = -1;
    this.dir = 1;
    this.timer = 0;
    this.lockedCone = null;
  };

  AimController.prototype.update = function (dt) {
    if (this.lockedCone !== null) return;
    this.timer += dt;
    while (this.timer >= CONE_STEP_SECONDS) {
      this.timer -= CONE_STEP_SECONDS;
      this.prevCone = this.activeCone;
      this.activeCone += this.dir;
      if (this.activeCone >= 14) {
        this.activeCone = 14;
        this.dir = -1;
      } else if (this.activeCone <= 0) {
        this.activeCone = 0;
        this.dir = 1;
      }
    }
  };

  AimController.prototype.lock = function (overrideCone) {
    if (typeof overrideCone === 'number') {
      this.lockedCone = Math.max(0, Math.min(14, Math.round(overrideCone)));
      this.activeCone = this.lockedCone;
    } else {
      this.lockedCone = this.activeCone;
    }
    return this.lockedCone;
  };

  AimController.prototype.unlock = function () {
    this.lockedCone = null;
    this.prevCone = -1;
    this.timer = 0;
  };

  function coneToU(coneIndex) {
    return ((coneIndex - 7) / 7) * 1.35;
  }

  function isGutterU(u) {
    return Math.abs(u) >= 1.05;
  }

  function computeLeftBallPosition(p, u, isReindeerShot) {
    if (isReindeerShot) {
      var rp = Math.min(1, p / (REINDEER_HIT_T / TRAVEL_DURATION));
      return {
        x: 199 + (62 - 199) * Math.pow(rp, 0.9),
        y: 510 + (392 - 510) * Math.pow(rp, 0.85),
        size: 38 + (24 - 38) * rp
      };
    }

    var easedP = Math.pow(Math.max(0, Math.min(1, p)), 0.82);
    var y = 510 + (286 - 510) * easedP;
    var halfWidth = 88 * (1 - easedP) + 34 * easedP;
    var clampedU = u;
    if (Math.abs(u) >= 1.05) {
      clampedU = u < 0 ? -1.16 : 1.16;
    }
    var x = 199 + clampedU * halfWidth;
    var size = 40 + (16 - 40) * easedP;
    return { x: x, y: y, size: size };
  }

  function computeRightBallPosition(p, u) {
    if (p < HANDOFF_P) return null;
    var rp = Math.max(0, Math.min(1, (p - HANDOFF_P) / (1 - HANDOFF_P)));
    var effectiveU = Math.abs(u) >= 1.05 ? (u < 0 ? -1.25 : 1.25) : u;
    return {
      x: 600 + effectiveU * 180,
      y: 620 + (290 - 620) * rp,
      size: 88 + (48 - 88) * rp
    };
  }

  function resolvePinImpact(options) {
    var pins = options.pins; // array of 10 pin objects
    var u = options.u;
    var lockedCone = options.lockedCone;
    var cheats = options.cheats || {};
    var headDodgeUsed = !!options.headDodgeUsed;
    var rng = typeof options.rng === 'function' ? options.rng : Math.random;

    var standingPins = [];
    for (var i = 0; i < pins.length; i++) {
      if (pins[i].standing) standingPins.push(pins[i]);
    }
    var all10Standing = standingPins.length === 10;

    if (cheats.strike) {
      var allIds = standingPins.map(function (p) { return p.id; });
      return {
        knockedIds: allIds,
        headDodged: false,
        dodgeType: null,
        isGutter: false
      };
    }

    if (cheats.split) {
      var splitKnock = [];
      for (var s = 0; s < standingPins.length; s++) {
        var pid = standingPins[s].id;
        if (pid !== 7 && pid !== 10) {
          splitKnock.push(pid);
        }
      }
      return {
        knockedIds: splitKnock,
        headDodged: false,
        dodgeType: null,
        isGutter: false
      };
    }

    if (cheats.gutter || options.reindeerHit || options.rabbitHit || isGutterU(u)) {
      return {
        knockedIds: [],
        headDodged: false,
        dodgeType: null,
        isGutter: true
      };
    }

    var inSweetSpot = (lockedCone === 6 || lockedCone === 7 || lockedCone === 8) && Math.abs(u) <= 0.25;

    // Head elf dodge trigger on dead-center fresh rack (~14% chance, max 1x/game)
    if (lockedCone === 7 && all10Standing && !headDodgeUsed && rng() < 0.14) {
      var dodgeIds = [];
      for (var d = 0; d < standingPins.length; d++) {
        if (standingPins[d].id !== 1) {
          dodgeIds.push(standingPins[d].id);
        }
      }
      return {
        knockedIds: dodgeIds,
        headDodged: true,
        dodgeType: rng() < 0.5 ? 'sidestep' : 'splits',
        isGutter: false
      };
    }

    // Balanced strike likelihood when tapping while center/top cones are lit
    if (all10Standing && inSweetSpot) {
      var strikeChance = lockedCone === 7 ? 0.45 : 0.25;
      if (rng() < strikeChance) {
        return {
          knockedIds: standingPins.map(function (p) { return p.id; }),
          headDodged: false,
          dodgeType: null,
          isGutter: false
        };
      }
    }

    // Direct ball hit + chain scatter propagation
    var hitMap = {};
    for (var k = 0; k < standingPins.length; k++) {
      var pin = standingPins[k];
      var variance = (rng() - 0.5) * 0.06; // +-0.03
      if (Math.abs(u - pin.px) <= 0.24 + variance) {
        hitMap[pin.id] = true;
      }
    }

    // Chain-scatter through rows 1 -> 4
    var chainProb = inSweetSpot ? 0.68 : 0.65;
    var byRow = { 1: [], 2: [], 3: [], 4: [] };
    for (var r = 0; r < standingPins.length; r++) {
      byRow[standingPins[r].row].push(standingPins[r]);
    }
    for (var row = 1; row <= 3; row++) {
      var parents = byRow[row];
      var children = byRow[row + 1];
      for (var pIdx = 0; pIdx < parents.length; pIdx++) {
        var par = parents[pIdx];
        if (!hitMap[par.id]) continue;
        for (var cIdx = 0; cIdx < children.length; cIdx++) {
          var ch = children[cIdx];
          if (hitMap[ch.id]) continue;
          if (Math.abs(ch.px - par.px) <= 0.28 && rng() < chainProb) {
            hitMap[ch.id] = true;
          }
        }
      }
    }

    // Lateral splash within back row if center pins fell heavily
    var splashProb = inSweetSpot ? 0.38 : 0.35;
    var row4 = byRow[4];
    for (var b = 0; b < row4.length; b++) {
      if (hitMap[row4[b].id]) {
        for (var b2 = 0; b2 < row4.length; b2++) {
          if (!hitMap[row4[b2].id] && Math.abs(row4[b2].px - row4[b].px) <= 0.45 && rng() < splashProb) {
            hitMap[row4[b2].id] = true;
          }
        }
      }
    }

    var knockedIds = [];
    for (var m = 0; m < standingPins.length; m++) {
      if (hitMap[standingPins[m].id]) {
        knockedIds.push(standingPins[m].id);
      }
    }

    return {
      knockedIds: knockedIds,
      headDodged: false,
      dodgeType: null,
      isGutter: false
    };
  }

  ElfBowl.Physics = {
    CONE_X_LIST: CONE_X_LIST,
    CONE_Y: CONE_Y,
    STATIC_CONE: STATIC_CONE,
    CONE_STEP_SECONDS: CONE_STEP_SECONDS,
    TRAVEL_DURATION: TRAVEL_DURATION,
    HANDOFF_P: HANDOFF_P,
    PANIC_P: PANIC_P,
    REINDEER_HIT_T: REINDEER_HIT_T,
    PIN_LAYOUT: PIN_LAYOUT,
    AimController: AimController,
    coneToU: coneToU,
    isGutterU: isGutterU,
    computeLeftBallPosition: computeLeftBallPosition,
    computeRightBallPosition: computeRightBallPosition,
    resolvePinImpact: resolvePinImpact
  };
})(typeof window !== 'undefined' ? window : globalThis);
