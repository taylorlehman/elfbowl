(function (global) {
  'use strict';

  var ElfBowl = (global.ElfBowl = global.ElfBowl || {});

  function createPinEntities() {
    var layout = ElfBowl.Physics.PIN_LAYOUT;
    var pins = [];
    for (var i = 0; i < layout.length; i++) {
      var def = layout[i];
      pins.push({
        id: def.id,
        row: def.row,
        rightX: def.rightX,
        rightY: def.rightY,
        leftX: def.leftX,
        leftY: def.leftY,
        zSub: def.zSub,
        px: def.px,
        standing: true,
        swept: false,
        state: 'idle', // idle, panic, dodge_sidestep, dodge_splits, tumble, knocked_down, moon, fart_strain, nose_pinch, sign_local, sign_santasux, sign_wages, dance
        animTimer: (def.id * 0.17) % 1.0,
        hoistOffsetY: 0,
        tumbleX: 0,
        tumbleY: 0,
        tumbleVx: 0,
        tumbleVy: 0,
        tumbleRot: 0,
        tumbleTimer: 0,
        knockedVariant: def.id % 2
      });
    }
    return pins;
  }

  function createEntityWorld() {
    return {
      pins: createPinEntities(),
      santa: {
        pose: 'back_peek', // back_peek, back_throw, back_celebrate, front_happy, front_annoyed
        animTimer: 0,
        throwProgress: 0
      },
      pinsetter: {
        clawY: -220, // relative offset from rest above pins (0 = gripped on heads)
        clawsOpen: false,
        sweepY: -180,
        sweepActive: false,
        stuckPinId: null,
        tugCount: 0,
        tugOffsetY: 0
      },
      reindeer: {
        active: false,
        entryFrame: Math.random() < 0.5 ? 2 : 3,
        entering: false,
        x: -60,
        y: 392,
        ko: false,
        animTimer: 0
      },
      frog: {
        active: false,
        x: -20,
        y: 382,
        vx: 76,
        squashed: false,
        splatX: 0,
        splatY: 0,
        splatTimer: 0,
        croakTimer: 0,
        spawnCount: 0
      },
      hawk: {
        active: false,
        x: 420,
        y: -40,
        phase: 'dive', // dive -> carry
        carryingFrog: false,
        timer: 0
      },
      rabbit: {
        active: false,
        x: -20,
        y: 410,
        vx: 95,
        phase: 'hop_in', // hop_in -> squat -> hop_out
        squatTimer: 0,
        poopDropped: false,
        spawnCount: 0
      },
      poopDecal: {
        active: false,
        x: 199,
        y: 412
      },
      fartCloud: {
        active: false,
        pinId: null,
        flipX: false,
        x: 600,
        y: 340,
        timer: 0,
        duration: 2.0
      },
      snowflakes: createSnowflakes(46)
    };
  }

  function createSnowflakes(count) {
    var list = [];
    for (var i = 0; i < count; i++) {
      list.push({
        x: Math.random() * 800,
        y: Math.random() * 600,
        speedY: 35 + Math.random() * 35,
        phase: Math.random() * Math.PI * 2,
        ampX: 8 + Math.random() * 14,
        isCrystal: i % 4 === 0,
        size: i % 4 === 0 ? 5 : 2 + (i % 2)
      });
    }
    return list;
  }

  function updateSnowflakes(flakes, dt) {
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.y += f.speedY * dt;
      f.phase += dt * 1.4;
      f.x += Math.sin(f.phase) * f.ampX * dt;
      if (f.y > 610) {
        f.y = -10;
        f.x = Math.random() * 800;
      }
      if (f.x < -10) f.x += 820;
      if (f.x > 810) f.x -= 820;
    }
  }

  function updateParticles(world, dt) {
    if (world.fartCloud.active) {
      world.fartCloud.timer += dt;
      if (world.fartCloud.timer >= world.fartCloud.duration) {
        world.fartCloud.active = false;
      }
    }
  }

  function resetPinsForFreshRack(world) {
    var layout = ElfBowl.Physics.PIN_LAYOUT;
    for (var i = 0; i < world.pins.length; i++) {
      var p = world.pins[i];
      var def = layout[i];
      p.rightX = def.rightX;
      p.rightY = def.rightY;
      p.standing = true;
      p.swept = false;
      p.state = 'idle';
      p.hoistOffsetY = 0;
      p.tumbleX = 0;
      p.tumbleY = 0;
      p.tumbleVx = 0;
      p.tumbleVy = 0;
      p.tumbleRot = 0;
      p.tumbleTimer = 0;
    }
    world.pinsetter.stuckPinId = null;
    world.pinsetter.tugOffsetY = 0;
    world.fartCloud.active = false;
  }

  function knockDownPin(pin, impulseSign) {
    pin.standing = false;
    pin.state = 'tumble';
    pin.tumbleTimer = 0;
    pin.tumbleX = 0;
    pin.tumbleY = 0;
    var side = impulseSign || (pin.px < 0 ? -1 : (pin.px > 0 ? 1 : (pin.id % 2 === 0 ? -1 : 1)));
    pin.tumbleVx = side * (65 + (pin.id % 3) * 35);
    pin.tumbleVy = -(130 + (pin.row * 18));
    pin.tumbleRot = 0;
  }

  function updatePinTumbles(world, dt) {
    for (var i = 0; i < world.pins.length; i++) {
      var p = world.pins[i];
      p.animTimer += dt;
      if (p.state === 'tumble') {
        p.tumbleTimer += dt;
        p.tumbleX += p.tumbleVx * dt;
        p.tumbleY += p.tumbleVy * dt;
        p.tumbleVy += 540 * dt;
        p.tumbleRot += (p.tumbleVx >= 0 ? 1 : -1) * 7.5 * dt;
        if (p.tumbleTimer >= 0.42 && p.tumbleY >= 0) {
          p.tumbleY = 12;
          p.state = 'knocked_down';
        }
      }
    }
  }

  function pickWeightedGag(rng) {
    var r = (typeof rng === 'function' ? rng() : Math.random()) * 100;
    if (r < 20) return 'moon';
    if (r < 40) return 'fart';
    if (r < 58) return 'dance';
    if (r < 72) return 'sign_local';
    if (r < 86) return 'sign_santasux';
    return 'sign_wages';
  }

  function applyElfGag(world, gagName, audio) {
    var standing = [];
    var i;
    for (i = 0; i < world.pins.length; i++) {
      var pin = world.pins[i];
      if (!pin.standing) continue;
      standing.push(pin);
      pin.state = 'idle';
    }
    if (standing.length === 0) return null;

    var lead = standing.find(function (p) { return p.id === 1; }) || standing[0];

    if (gagName === 'moon') {
      for (i = 0; i < standing.length; i++) {
        standing[i].state = 'moon';
      }
      if (audio) audio.playVoice('vo_elf_hey_santa');
      return { type: 'moon', phaseTimer: 0, fartFired: false, slapCount: 0 };
    }

    if (gagName === 'fart') {
      var farter =
        standing.find(function (p) { return p.id === 1; }) ||
        standing.find(function (p) { return p.id === 3; }) ||
        standing.find(function (p) { return p.id === 2; }) ||
        standing[0];
      if (farter) {
        farter.state = 'fart_strain';
        farter.animTimer = 0;
      }
      if (audio) audio.playVoice('vo_elf_strain');
      return { type: 'fart', phaseTimer: 0, farterId: farter ? farter.id : 1, fartFired: false, blamed: false };
    }

    if (gagName === 'dance') {
      for (i = 0; i < standing.length; i++) {
        standing[i].state = 'dance';
      }
      if (audio) {
        audio.playBgm('bgm_elf_elf_baby');
        audio.playVoice('vo_elf_elf_baby');
      }
      return { type: 'dance', phaseTimer: 0 };
    }

    if (gagName === 'sign_local' || gagName === 'sign_santasux' || gagName === 'sign_wages') {
      var signer = standing.find(function (p) { return (p.id === 2 || p.id === 4 || p.id === 5); }) || lead;
      if (signer) {
        signer.state = gagName;
      }
      if (gagName === 'sign_wages' && audio) {
        audio.playVoice('vo_elf_chant_wages');
      }
      return { type: gagName, phaseTimer: 0 };
    }

    return null;
  }

  ElfBowl.Entities = {
    createPinEntities: createPinEntities,
    createEntityWorld: createEntityWorld,
    updateSnowflakes: updateSnowflakes,
    updateParticles: updateParticles,
    resetPinsForFreshRack: resetPinsForFreshRack,
    knockDownPin: knockDownPin,
    updatePinTumbles: updatePinTumbles,
    pickWeightedGag: pickWeightedGag,
    applyElfGag: applyElfGag
  };
})(typeof window !== 'undefined' ? window : globalThis);
