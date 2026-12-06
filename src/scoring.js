(function (global) {
  'use strict';

  var ElfBowl = (global.ElfBowl = global.ElfBowl || {});

  function createEmptyFrames() {
    var frames = [];
    for (var i = 0; i < 10; i++) {
      frames.push({
        rolls: [],
        isStrike: false,
        isSpare: false,
        isComplete: false
      });
    }
    return frames;
  }

  function BowlingScorer() {
    this.reset();
  }

  BowlingScorer.prototype.reset = function () {
    this.frames = createEmptyFrames();
    this.currentFrame = 0; // 0..9
    this.standingPinsCount = 10;
    this.gameOver = false;
  };

  BowlingScorer.prototype.getCurrentFrameNumber = function () {
    return this.gameOver ? 10 : this.currentFrame + 1;
  };

  BowlingScorer.prototype.getCurrentRollNumber = function () {
    if (this.gameOver) return 0;
    return this.frames[this.currentFrame].rolls.length + 1;
  };

  BowlingScorer.prototype.isFreshRack = function () {
    if (this.gameOver) return false;
    var f = this.frames[this.currentFrame];
    if (this.currentFrame < 9) {
      return f.rolls.length === 0;
    }
    // Frame 10 fresh rack rules:
    // Roll 1: fresh
    // Roll 2: fresh if Roll 1 == 10
    // Roll 3: fresh if (r1 == 10 && r2 == 10) OR (r1 < 10 && r1 + r2 == 10)
    if (f.rolls.length === 0) return true;
    if (f.rolls.length === 1) return f.rolls[0] === 10;
    if (f.rolls.length === 2) {
      return (f.rolls[0] === 10 && f.rolls[1] === 10) ||
             (f.rolls[0] < 10 && f.rolls[0] + f.rolls[1] === 10);
    }
    return false;
  };

  BowlingScorer.prototype.recordRoll = function (pinsKnocked) {
    if (this.gameOver) {
      return {
        frameIndex: 9,
        rollIndex: 2,
        pins: 0,
        isStrike: false,
        isSpare: false,
        frameComplete: true,
        needsFreshRack: false,
        gameOver: true
      };
    }

    var fi = this.currentFrame;
    var frame = this.frames[fi];
    var pins = Math.max(0, Math.min(this.standingPinsCount, Math.round(pinsKnocked)));
    var rollIndex = frame.rolls.length;
    frame.rolls.push(pins);

    var isStrike = false;
    var isSpare = false;
    var frameComplete = false;
    var needsFreshRack = false;

    if (fi < 9) {
      if (rollIndex === 0) {
        if (pins === 10) {
          isStrike = true;
          frame.isStrike = true;
          frame.isComplete = true;
          frameComplete = true;
          this.currentFrame++;
          this.standingPinsCount = 10;
          needsFreshRack = true;
        } else {
          this.standingPinsCount = 10 - pins;
        }
      } else {
        if (frame.rolls[0] + pins === 10) {
          isSpare = true;
          frame.isSpare = true;
        }
        frame.isComplete = true;
        frameComplete = true;
        this.currentFrame++;
        this.standingPinsCount = 10;
        needsFreshRack = true;
      }
    } else {
      // Frame 10 (fi === 9)
      if (rollIndex === 0) {
        if (pins === 10) {
          isStrike = true;
          frame.isStrike = true;
          this.standingPinsCount = 10;
          needsFreshRack = true;
        } else {
          this.standingPinsCount = 10 - pins;
        }
      } else if (rollIndex === 1) {
        var r1 = frame.rolls[0];
        if (r1 === 10) {
          if (pins === 10) {
            isStrike = true;
            this.standingPinsCount = 10;
            needsFreshRack = true;
          } else {
            this.standingPinsCount = 10 - pins;
          }
        } else if (r1 + pins === 10) {
          isSpare = true;
          frame.isSpare = true;
          this.standingPinsCount = 10;
          needsFreshRack = true;
        } else {
          // Open Frame 10 ends immediately after Roll 2
          frame.isComplete = true;
          frameComplete = true;
          this.standingPinsCount = 0;
          this.gameOver = true;
        }
      } else {
        // Roll 3 in Frame 10
        var fr1 = frame.rolls[0];
        var fr2 = frame.rolls[1];
        if (fr1 === 10 && fr2 === 10 && pins === 10) {
          isStrike = true;
        } else if (fr1 === 10 && fr2 < 10 && fr2 + pins === 10) {
          isSpare = true;
        } else if (fr1 < 10 && fr1 + fr2 === 10 && pins === 10) {
          isStrike = true;
        }
        frame.isComplete = true;
        frameComplete = true;
        this.standingPinsCount = 0;
        this.gameOver = true;
      }
    }

    return {
      frameIndex: fi,
      rollIndex: rollIndex,
      pins: pins,
      isStrike: isStrike,
      isSpare: isSpare,
      frameComplete: frameComplete,
      needsFreshRack: needsFreshRack,
      gameOver: this.gameOver
    };
  };

  BowlingScorer.prototype._allRollsAfter = function (frameIndex) {
    var list = [];
    for (var i = frameIndex + 1; i < 10; i++) {
      var r = this.frames[i].rolls;
      for (var j = 0; j < r.length; j++) {
        list.push(r[j]);
      }
    }
    return list;
  };

  BowlingScorer.prototype.getFrameScore = function (frameIndex) {
    var f = this.frames[frameIndex];
    if (!f || !f.isComplete) return null;

    if (frameIndex < 9) {
      if (f.isStrike) {
        var nextRolls = this._allRollsAfter(frameIndex);
        if (nextRolls.length < 2) return null;
        return 10 + nextRolls[0] + nextRolls[1];
      }
      if (f.isSpare) {
        var after = this._allRollsAfter(frameIndex);
        if (after.length < 1) return null;
        return 10 + after[0];
      }
      return f.rolls[0] + f.rolls[1];
    }

    // Frame 10
    var sum = 0;
    for (var k = 0; k < f.rolls.length; k++) {
      sum += f.rolls[k];
    }
    return sum;
  };

  BowlingScorer.prototype.getCumulativeScore = function (frameIndex) {
    var total = 0;
    for (var i = 0; i <= frameIndex; i++) {
      var fs = this.getFrameScore(i);
      if (fs === null) return null;
      total += fs;
    }
    return total;
  };

  BowlingScorer.prototype.getTotalScore = function () {
    var lastResolved = 0;
    for (var i = 0; i < 10; i++) {
      var cum = this.getCumulativeScore(i);
      if (cum !== null) {
        lastResolved = cum;
      }
    }
    return lastResolved;
  };

  BowlingScorer.prototype.getRollSymbol = function (frameIndex, rollIndex) {
    var f = this.frames[frameIndex];
    if (!f || rollIndex >= f.rolls.length) return '';
    var val = f.rolls[rollIndex];

    if (frameIndex < 9) {
      if (rollIndex === 0) {
        if (val === 10) return 'X';
        return val === 0 ? '-' : String(val);
      }
      if (f.rolls[0] + val === 10) return '/';
      return val === 0 ? '-' : String(val);
    }

    // Frame 10
    if (rollIndex === 0) {
      if (val === 10) return 'X';
      return val === 0 ? '-' : String(val);
    }
    if (rollIndex === 1) {
      if (f.rolls[0] === 10) {
        if (val === 10) return 'X';
        return val === 0 ? '-' : String(val);
      }
      if (f.rolls[0] + val === 10) return '/';
      return val === 0 ? '-' : String(val);
    }
    // rollIndex === 2
    if (f.rolls[0] === 10) {
      if (f.rolls[1] === 10) {
        if (val === 10) return 'X';
        return val === 0 ? '-' : String(val);
      }
      if (f.rolls[1] + val === 10) return '/';
      return val === 0 ? '-' : String(val);
    }
    // Roll 1 + Roll 2 was a spare
    if (val === 10) return 'X';
    return val === 0 ? '-' : String(val);
  };

  BowlingScorer.prototype.getFrameDisplay = function (frameIndex) {
    return {
      rolls: [
        this.getRollSymbol(frameIndex, 0),
        this.getRollSymbol(frameIndex, 1),
        frameIndex === 9 ? this.getRollSymbol(frameIndex, 2) : ''
      ],
      cumulative: this.getCumulativeScore(frameIndex),
      isStrike: this.frames[frameIndex].isStrike,
      isSpare: this.frames[frameIndex].isSpare,
      isComplete: this.frames[frameIndex].isComplete
    };
  };

  ElfBowl.BowlingScorer = BowlingScorer;
})(typeof window !== 'undefined' ? window : globalThis);
