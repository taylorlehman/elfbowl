(function (global) {
  'use strict';

  var ElfBowl = (global.ElfBowl = global.ElfBowl || {});

  var FIREBASE_SDK_BASE = 'https://www.gstatic.com/firebasejs/11.6.0/';
  var APP_METADATA = {
    appId: '1:370144035090:web:b446f000a74a33f44173cb',
    measurementId: 'G-JTP8YBDNE6'
  };
  var COLLECTION_NAME = 'elfbowl_scores';

  function sanitizeName(rawName) {
    var cleaned = String(rawName == null ? '' : rawName).replace(/[\r\n\t]+/g, ' ').trim();
    if (!cleaned) cleaned = 'Elf Bowler';
    return cleaned.slice(0, 18);
  }

  function sanitizeCupCode(rawCode) {
    var cleaned = String(rawCode == null ? '' : rawCode).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 2 || cleaned.length > 5) return null;
    return cleaned;
  }

  function formatCupName(rawName, cupCode) {
    var code = sanitizeCupCode(cupCode);
    var cleaned = String(rawName == null ? '' : rawName).replace(/[\r\n\t]+/g, ' ').trim();
    if (!code) {
      return sanitizeName(cleaned);
    }
    // Strip any existing [CODE] prefix so we do not double-prefix
    cleaned = cleaned.replace(/^\[[A-Za-z0-9]{2,5}\]\s*/, '').trim();
    var prefix = '[' + code + '] ';
    var maxPlayerLen = Math.max(1, 18 - prefix.length);
    var base = cleaned ? cleaned.slice(0, maxPlayerLen).trim() : 'Bowler';
    if (!base) base = 'Bowler';
    return (prefix + base).slice(0, 18);
  }

  function stripCupPrefix(name, cupCode) {
    var raw = String(name == null ? '' : name);
    var code = sanitizeCupCode(cupCode);
    if (!code) {
      return { matched: false, displayName: raw };
    }
    var prefix = '[' + code + '] ';
    if (raw.slice(0, prefix.length).toUpperCase() === prefix) {
      return { matched: true, displayName: raw.slice(prefix.length).trim() || 'Bowler' };
    }
    return { matched: false, displayName: raw };
  }

  function clampInt(val, min, max) {
    var n = parseInt(val, 10);
    if (!Number.isFinite(n)) n = 0;
    return Math.max(min, Math.min(max, n));
  }

  function normalizeEntry(docId, data) {
    var d = data || {};
    var createdAtMs = Date.now();
    if (typeof d.createdAtMs === 'number') {
      createdAtMs = d.createdAtMs;
    } else if (d.createdAt && typeof d.createdAt.toMillis === 'function') {
      createdAtMs = d.createdAt.toMillis();
    }
    return {
      id: docId || null,
      name: sanitizeName(d.name),
      score: clampInt(d.score, 0, 300),
      strikes: clampInt(d.strikes, 0, 12),
      spares: clampInt(d.spares, 0, 10),
      createdAtMs: createdAtMs
    };
  }

  function sortScoresDesc(list) {
    return list.slice().sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (b.strikes !== a.strikes) return b.strikes - a.strikes;
      return (a.createdAtMs || 0) - (b.createdAtMs || 0);
    });
  }

  function createFirebaseService() {
    var readyPromise = null;
    var mode = 'local'; // 'local' | 'firebase'
    var db = null;
    var firestoreMod = null;
    var analytics = null;
    var analyticsMod = null;
    var localScores = [];
    var sessionOnlyScores = [];
    var eventLog = [];
    var pendingEvents = [];

    function _mergeUniqueById(primary, secondary) {
      var seen = {};
      var merged = [];
      var lists = [primary || [], secondary || []];
      for (var l = 0; l < lists.length; l++) {
        var arr = lists[l];
        for (var i = 0; i < arr.length; i++) {
          var item = arr[i];
          if (!item) continue;
          var key = item.id || (item.name + '|' + item.score + '|' + item.createdAtMs);
          if (!seen[key]) {
            seen[key] = true;
            merged.push(item);
          }
        }
      }
      return merged;
    }

    function _filterCupEntries(list, cupCode, limitN) {
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var info = stripCupPrefix(list[i].name, cupCode);
        if (info.matched) {
          out.push(list[i]);
        }
      }
      return sortScoresDesc(out).slice(0, limitN);
    }

    function _canTryNetworkInit() {
      if (typeof global.fetch !== 'function') return false;
      if (!global.location) return false;
      var proto = String(global.location.protocol || '');
      return proto === 'http:' || proto === 'https:';
    }

    function init() {
      if (readyPromise) return readyPromise;
      if (!_canTryNetworkInit()) {
        readyPromise = Promise.resolve({ mode: 'local', analyticsEnabled: false });
        return readyPromise;
      }

      readyPromise = global.fetch('/__/firebase/init.json', { cache: 'no-store' })
        .then(function (resp) {
          if (!resp || !resp.ok) return null;
          return resp.json();
        })
        .then(function (config) {
          if (!config || !config.projectId || !config.apiKey) {
            return { mode: 'local', analyticsEnabled: false };
          }
          var merged = Object.assign({}, config);
          if (!merged.appId) merged.appId = APP_METADATA.appId;
          if (!merged.measurementId) {
            merged.measurementId = (typeof global.ELF_BOWL_MEASUREMENT_ID === 'string' && global.ELF_BOWL_MEASUREMENT_ID)
              ? global.ELF_BOWL_MEASUREMENT_ID
              : APP_METADATA.measurementId;
          }

          return Promise.all([
            import(FIREBASE_SDK_BASE + 'firebase-app.js'),
            import(FIREBASE_SDK_BASE + 'firebase-firestore.js'),
            import(FIREBASE_SDK_BASE + 'firebase-analytics.js').catch(function () { return null; })
          ]).then(function (mods) {
            var appMod = mods[0];
            firestoreMod = mods[1];
            analyticsMod = mods[2];

            var existing = typeof appMod.getApps === 'function' ? appMod.getApps() : [];
            var app = existing && existing.length > 0
              ? existing[0]
              : appMod.initializeApp(merged);
            db = firestoreMod.getFirestore(app);
            mode = 'firebase';

            var finishAnalytics = Promise.resolve(false);
            if (analyticsMod && merged.measurementId && typeof analyticsMod.isSupported === 'function') {
              finishAnalytics = analyticsMod.isSupported().then(function (supported) {
                if (!supported) return false;
                analytics = analyticsMod.getAnalytics(app);
                while (pendingEvents.length > 0) {
                  var queued = pendingEvents.shift();
                  try {
                    analyticsMod.logEvent(analytics, queued.name, queued.params);
                  } catch (_err) {
                    // Ignore non-fatal analytics dispatch issues
                  }
                }
                return true;
              }).catch(function () {
                return false;
              });
            }

            return finishAnalytics.then(function (analyticsEnabled) {
              return { mode: mode, analyticsEnabled: analyticsEnabled };
            });
          });
        })
        .catch(function () {
          mode = 'local';
          db = null;
          return { mode: 'local', analyticsEnabled: false };
        });

      return readyPromise;
    }

    function getMode() {
      return mode;
    }

    function trackEvent(eventName, params) {
      var cleanName = String(eventName || '').trim();
      if (!cleanName) return;
      var payload = params && typeof params === 'object' ? Object.assign({}, params) : {};
      eventLog.push({ name: cleanName, params: payload, time: Date.now() });
      if (eventLog.length > 100) eventLog.shift();

      if (analytics && analyticsMod && typeof analyticsMod.logEvent === 'function') {
        try {
          analyticsMod.logEvent(analytics, cleanName, payload);
        } catch (_err) {
          // Safe no-op on blocked analytics
        }
      } else if (_canTryNetworkInit()) {
        pendingEvents.push({ name: cleanName, params: payload });
        if (pendingEvents.length > 25) pendingEvents.shift();
      }
    }

    function getLocalScores(maxCount) {
      var limitN = clampInt(maxCount || 10, 1, 50);
      return sortScoresDesc(localScores).slice(0, limitN);
    }

    function fetchTopScores(maxCount) {
      var limitN = clampInt(maxCount || 10, 1, 50);
      return init().then(function () {
        if (mode !== 'firebase' || !db || !firestoreMod) {
          return { mode: 'local', scores: getLocalScores(limitN), error: null };
        }
        var q = firestoreMod.query(
          firestoreMod.collection(db, COLLECTION_NAME),
          firestoreMod.orderBy('score', 'desc'),
          firestoreMod.limit(limitN)
        );
        return firestoreMod.getDocs(q).then(function (snap) {
          var fetched = [];
          snap.forEach(function (docSnap) {
            fetched.push(normalizeEntry(docSnap.id, docSnap.data()));
          });
          localScores = sortScoresDesc(_mergeUniqueById(fetched, sessionOnlyScores)).slice(0, 50);
          return { mode: 'firebase', scores: sortScoresDesc(fetched).slice(0, limitN), error: null };
        }).catch(function (err) {
          return {
            mode: 'local',
            scores: getLocalScores(limitN),
            error: err && err.message ? err.message : 'Unable to load online scores'
          };
        });
      });
    }

    function fetchCupScores(cupCode, maxCount) {
      var code = sanitizeCupCode(cupCode);
      var limitN = clampInt(maxCount || 10, 1, 50);
      if (!code) {
        return fetchTopScores(limitN);
      }
      return init().then(function () {
        if (mode !== 'firebase' || !db || !firestoreMod) {
          var localCup = _filterCupEntries(_mergeUniqueById(localScores, sessionOnlyScores), code, limitN);
          return { mode: 'local', cupCode: code, scores: localCup, error: null };
        }
        var colRef = firestoreMod.collection(db, COLLECTION_NAME);
        var qRecent = firestoreMod.query(colRef, firestoreMod.orderBy('createdAt', 'desc'), firestoreMod.limit(50));
        var qTop = firestoreMod.query(colRef, firestoreMod.orderBy('score', 'desc'), firestoreMod.limit(50));
        return Promise.all([
          firestoreMod.getDocs(qRecent),
          firestoreMod.getDocs(qTop)
        ]).then(function (snaps) {
          var combined = [];
          for (var s = 0; s < snaps.length; s++) {
            snaps[s].forEach(function (docSnap) {
              combined.push(normalizeEntry(docSnap.id, docSnap.data()));
            });
          }
          var merged = _mergeUniqueById(combined, sessionOnlyScores);
          return {
            mode: 'firebase',
            cupCode: code,
            scores: _filterCupEntries(merged, code, limitN),
            error: null
          };
        }).catch(function (err) {
          var fallbackCup = _filterCupEntries(_mergeUniqueById(localScores, sessionOnlyScores), code, limitN);
          return {
            mode: 'local',
            cupCode: code,
            scores: fallbackCup,
            error: err && err.message ? err.message : 'Unable to load online cup scores'
          };
        });
      });
    }

    function recordLocalScore(rawEntry) {
      var entry = normalizeEntry('local-' + Date.now() + '-' + localScores.length, rawEntry);
      localScores = sortScoresDesc(localScores.concat([entry])).slice(0, 50);
      sessionOnlyScores = sortScoresDesc(sessionOnlyScores.concat([entry])).slice(0, 25);
      return entry;
    }

    function submitScore(rawEntry, opts) {
      opts = opts || {};
      var sanitized = normalizeEntry(null, rawEntry);
      var localEntry = recordLocalScore(sanitized);
      trackEvent('post_score', {
        score: sanitized.score,
        strikes: sanitized.strikes,
        spares: sanitized.spares
      });

      return init().then(function () {
        if (opts.skipRemote) {
          return {
            mode: 'local',
            skippedRemoteCheat: true,
            entry: localEntry,
            scores: getLocalScores(10),
            error: null
          };
        }
        if (mode !== 'firebase' || !db || !firestoreMod) {
          return {
            mode: 'local',
            skippedRemoteCheat: false,
            entry: localEntry,
            scores: getLocalScores(10),
            error: null
          };
        }
        var payload = {
          name: sanitized.name,
          score: sanitized.score,
          strikes: sanitized.strikes,
          spares: sanitized.spares,
          createdAt: firestoreMod.serverTimestamp()
        };
        return firestoreMod.addDoc(firestoreMod.collection(db, COLLECTION_NAME), payload)
          .then(function (docRef) {
            return fetchTopScores(10).then(function (topRes) {
              return {
                mode: 'firebase',
                skippedRemoteCheat: false,
                entry: Object.assign({}, sanitized, { id: docRef.id }),
                scores: topRes.scores,
                error: topRes.error
              };
            });
          })
          .catch(function (err) {
            return {
              mode: 'local',
              skippedRemoteCheat: false,
              entry: localEntry,
              scores: getLocalScores(10),
              error: err && err.message ? err.message : 'Unable to save score online'
            };
          });
      });
    }

    return {
      init: init,
      getMode: getMode,
      trackEvent: trackEvent,
      getEventLog: function () { return eventLog.slice(); },
      getLocalScores: getLocalScores,
      recordLocalScore: recordLocalScore,
      fetchTopScores: fetchTopScores,
      fetchCupScores: fetchCupScores,
      submitScore: submitScore,
      sanitizeName: sanitizeName,
      sanitizeCupCode: sanitizeCupCode,
      formatCupName: formatCupName,
      stripCupPrefix: stripCupPrefix
    };
  }

  ElfBowl.Firebase = createFirebaseService();
})(typeof window !== 'undefined' ? window : globalThis);
