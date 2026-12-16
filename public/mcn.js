/**
 * MCN — Momentum Compass Navigation (v1.0.0)
 *
 * Pure, zero-dependency UMD module with no DOM dependencies.
 * Explores multidimensional card/embedding spaces via 8 compass directions
 * mapped onto a true 2D orthonormal plane ("lens"), with bounded EMA momentum,
 * dimensionless local-scale target scoring, off-plane cohesion, ridge surfing
 * (zero dead ends), and recency cooldown.
 *
 * Usage:
 *   var engine = MCN.create({
 *     cards: cards,
 *     vectorize: function (card) { return card.vector; }
 *   });
 *   MCN.use(engine, 'memory');
 *   var result = engine.navigate('rightUp');
 */
var MCN = (function () {
  'use strict';

  // 8 canonical directions
  var DIRS = [
    'leftUp', 'up', 'rightUp',
    'left',          'right',
    'leftDown', 'down', 'rightDown'
  ];

  var OPPOSITE = {
    left: 'right', right: 'left',
    up: 'down', down: 'up',
    leftUp: 'rightDown', rightDown: 'leftUp',
    rightUp: 'leftDown', leftDown: 'rightUp'
  };

  // True 2D unit compass vectors (right = +e1, up = +e2; diagonals are 45° blends)
  var INV_SQRT2 = Math.SQRT1_2;
  var DIR_UNIT_2D = {
    right:     [1, 0],
    left:      [-1, 0],
    up:        [0, 1],
    down:      [0, -1],
    rightUp:   [INV_SQRT2, INV_SQRT2],
    leftUp:    [-INV_SQRT2, INV_SQRT2],
    rightDown: [INV_SQRT2, -INV_SQRT2],
    leftDown:  [-INV_SQRT2, -INV_SQRT2]
  };

  var UNDO_MAX = 50;
  var EPSILON = 1e-12;

  // --- Utilities ---

  function assign(target, src) {
    for (var k in src) {
      if (Object.prototype.hasOwnProperty.call(src, k)) target[k] = src[k];
    }
    return target;
  }

  function vectorLength(v) {
    var sum = 0;
    for (var i = 0; i < v.length; i++) sum += v[i] * v[i];
    return Math.sqrt(sum);
  }

  function normalizeVector(v) {
    var len = vectorLength(v);
    if (len <= EPSILON) return null;
    var out = new Array(v.length);
    for (var i = 0; i < v.length; i++) out[i] = v[i] / len;
    return out;
  }

  function dot(a, b) {
    var sum = 0;
    for (var i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
  }

  function orthogonalize(v, axes) {
    var out = v.slice();
    for (var a = 0; a < axes.length; a++) {
      var projection = dot(out, axes[a]);
      for (var j = 0; j < out.length; j++) out[j] -= projection * axes[a][j];
    }
    return normalizeVector(out);
  }

  function medianPositive(values) {
    if (!values.length) return 0;
    values.sort(function (a, b) { return a - b; });
    var mid = values.length >> 1;
    return (values.length & 1) ? values[mid] : 0.5 * (values[mid - 1] + values[mid]);
  }

  function readField(card, key) {
    return typeof key === 'function' ? key(card) : card[key];
  }

  function sameFilterValue(actual, expected) {
    if (Array.isArray(actual)) return actual.indexOf(expected) !== -1;
    return actual === expected;
  }

  // --- PCA & Lens Projection ---

  /**
   * Deterministic PCA via power iteration.
   * Uses symmetric covariance C = (1/n) X^T X when width <= 64 (fast for tabular/card data),
   * and matrix-free X^T (X v) when width > 64 (fast & memory-light for high-dim embeddings).
   */
  function buildPcaAxes(flatVectors, count, width, numAxes) {
    var axes = [];
    var useCov = width <= 64 && width < count;
    var cov = null;
    var proj = null;

    if (useCov) {
      cov = new Float64Array(width * width);
      for (var i = 0; i < count; i++) {
        var off = i * width;
        for (var r = 0; r < width; r++) {
          var vr = flatVectors[off + r];
          if (vr === 0) continue;
          var rowOff = r * width;
          for (var c = r; c < width; c++) {
            cov[rowOff + c] += vr * flatVectors[off + c];
          }
        }
      }
      var invN = 1 / count;
      for (var r = 0; r < width; r++) {
        for (var c = r; c < width; c++) {
          var val = cov[r * width + c] * invN;
          cov[r * width + c] = val;
          cov[c * width + r] = val;
        }
      }
    } else {
      proj = new Float64Array(count);
    }

    for (var axisIndex = 0; axisIndex < numAxes; axisIndex++) {
      var seed = new Array(width);
      for (var j = 0; j < width; j++) seed[j] = j === axisIndex % width ? 1 : 0;
      var current = orthogonalize(seed, axes);
      if (!current) {
        for (var candidate = 0; candidate < width && !current; candidate++) {
          seed = new Array(width);
          for (var j = 0; j < width; j++) seed[j] = j === candidate ? 1 : 0;
          current = orthogonalize(seed, axes);
        }
      }
      if (!current) break;

      for (var iter = 0; iter < 60; iter++) {
        var next = new Array(width);
        if (useCov) {
          for (var r = 0; r < width; r++) {
            var rowOff = r * width;
            var s = 0;
            for (var c = 0; c < width; c++) s += cov[rowOff + c] * current[c];
            next[r] = s;
          }
        } else {
          for (var i = 0; i < count; i++) {
            var off = i * width;
            var s = 0;
            for (var j = 0; j < width; j++) s += flatVectors[off + j] * current[j];
            proj[i] = s;
          }
          for (var j = 0; j < width; j++) next[j] = 0;
          for (var i = 0; i < count; i++) {
            var p = proj[i];
            if (p === 0) continue;
            var off = i * width;
            for (var j = 0; j < width; j++) next[j] += p * flatVectors[off + j];
          }
          for (var j = 0; j < width; j++) next[j] /= count;
        }

        if (vectorLength(next) <= EPSILON) break;
        next = orthogonalize(next, axes);
        if (!next) break;
        var alignment = Math.abs(dot(next, current));
        current = next;
        if (1 - alignment < 1e-9) break;
      }

      // Canonical sign: largest-magnitude coordinate is positive for determinism.
      var largest = 0;
      for (var j = 1; j < width; j++) {
        if (Math.abs(current[j]) > Math.abs(current[largest])) largest = j;
      }
      if (current[largest] < 0) {
        for (var j = 0; j < width; j++) current[j] = -current[j];
      }
      axes.push(current);
    }
    return axes;
  }

  function orthonormalizePair(pair, width, label) {
    if (!Array.isArray(pair) || pair.length !== 2) {
      throw new Error('MCN: ' + label + ' must contain exactly 2 axis vectors');
    }
    var raw = pair.map(function (axis, idx) {
      if (!Array.isArray(axis) || axis.length !== width) {
        throw new Error('MCN: ' + label + '[' + idx + '] must have length ' + width);
      }
      return axis.map(function (v) {
        if (typeof v !== 'number' || !isFinite(v)) {
          throw new Error('MCN: ' + label + ' must contain only finite numbers');
        }
        return v;
      });
    });
    var e1 = normalizeVector(raw[0]);
    if (!e1) throw new Error('MCN: ' + label + '[0] cannot be a zero vector');
    var e2 = orthogonalize(raw[1], [e1]);
    if (!e2) throw new Error('MCN: ' + label + ' axes must be linearly independent');
    return [e1, e2];
  }

  function projectLensCoords(flatVectors, count, width, pair) {
    var coords = new Float64Array(count * 2);
    var e1 = pair[0];
    var e2 = pair[1];
    for (var i = 0; i < count; i++) {
      var off = i * width;
      var x = 0;
      var y = 0;
      for (var j = 0; j < width; j++) {
        var val = flatVectors[off + j];
        x += val * e1[j];
        y += val * e2[j];
      }
      coords[i * 2] = x;
      coords[i * 2 + 1] = y;
    }
    return coords;
  }

  // --- Validation & Model Building ---

  function validateCards(cards) {
    if (!Array.isArray(cards) || cards.length < 2) {
      throw new Error('MCN: opts.cards must be an array with length >= 2');
    }
    var ids = {};
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (!c || typeof c !== 'object') throw new Error('MCN: opts.cards[' + i + '] must be an object');
      if (c.id === undefined || c.id === null) {
        throw new Error('MCN: opts.cards[' + i + '] is missing an id');
      }
      var idKey = '$' + String(c.id);
      if (Object.prototype.hasOwnProperty.call(ids, idKey)) {
        throw new Error('MCN: duplicate card id "' + c.id + '" (ids must be unique)');
      }
      ids[idKey] = true;
    }
  }

  function buildModel(cards, cfg) {
    var vectorize = cfg.vectorize !== undefined
      ? cfg.vectorize
      : function (card) { return card.vector; };
    if (typeof vectorize !== 'function') {
      throw new Error('MCN: vectorize must be a function');
    }

    var normalization = cfg.normalization == null ? 'center' : cfg.normalization;
    if (normalization !== 'center' && normalization !== 'zscore' && normalization !== 'none') {
      throw new Error('MCN: normalization must be "center", "zscore", or "none"');
    }

    var count = cards.length;
    var rawVectors = new Array(count);
    var width = 0;
    for (var i = 0; i < count; i++) {
      var vec = vectorize(cards[i]);
      if (!Array.isArray(vec) || vec.length < 2) {
        throw new Error('MCN: vectorize(cards[' + i + ']) must return an array with at least 2 finite numbers');
      }
      if (i === 0) width = vec.length;
      else if (vec.length !== width) {
        throw new Error('MCN: vectorize must return vectors with a consistent length');
      }
      var clean = new Array(width);
      for (var j = 0; j < width; j++) {
        var val = vec[j];
        if (typeof val !== 'number' || !isFinite(val)) {
          throw new Error('MCN: vectorize must return only finite numbers');
        }
        clean[j] = val;
      }
      rawVectors[i] = clean;
    }

    var means = new Float64Array(width);
    var scales = new Float64Array(width);
    for (var j = 0; j < width; j++) scales[j] = 1;

    if (normalization === 'center' || normalization === 'zscore') {
      for (var j = 0; j < width; j++) {
        var sum = 0;
        for (var i = 0; i < count; i++) sum += rawVectors[i][j];
        means[j] = sum / count;
      }
    }
    if (normalization === 'zscore') {
      for (var j = 0; j < width; j++) {
        var variance = 0;
        var m = means[j];
        for (var i = 0; i < count; i++) {
          var diff = rawVectors[i][j] - m;
          variance += diff * diff;
        }
        var std = Math.sqrt(variance / count);
        scales[j] = std > EPSILON ? std : 1;
      }
    }

    var flatVectors = new Float64Array(count * width);
    for (var i = 0; i < count; i++) {
      var off = i * width;
      var raw = rawVectors[i];
      for (var j = 0; j < width; j++) {
        flatVectors[off + j] = (raw[j] - means[j]) / scales[j];
      }
    }

    var lenses = [];
    if (cfg.lenses !== undefined) {
      if (!Array.isArray(cfg.lenses) || !cfg.lenses.length) {
        throw new Error('MCN: lenses must be a non-empty array of [e1, e2] axis pairs');
      }
      for (var l = 0; l < cfg.lenses.length; l++) {
        lenses.push(orthonormalizePair(cfg.lenses[l], width, 'lenses[' + l + ']'));
      }
    } else if (cfg.axes !== undefined) {
      lenses.push(orthonormalizePair(cfg.axes, width, 'axes'));
    } else {
      var maxAxes = Math.min(Math.floor(width / 2) * 2, 6);
      if (maxAxes < 2) maxAxes = 2;
      var pcaAxes = buildPcaAxes(flatVectors, count, width, maxAxes);
      for (var a = 0; a + 1 < pcaAxes.length; a += 2) {
        lenses.push([pcaAxes[a], pcaAxes[a + 1]]);
      }
    }

    var lensCoords = new Array(lenses.length);
    lensCoords[0] = projectLensCoords(flatVectors, count, width, lenses[0]);

    var idToIndex = {};
    for (var i = 0; i < count; i++) idToIndex['$' + String(cards[i].id)] = i;

    return {
      count: count,
      width: width,
      means: means,
      scales: scales,
      flatVectors: flatVectors,
      lenses: lenses,
      lensCoords: lensCoords,
      idToIndex: idToIndex
    };
  }

  // --- Private internals registry (keyed by engine id) ---
  var internals = {};
  var nextId = 1;

  // --- Engine factory ---

  function create(opts) {
    if (!opts || typeof opts !== 'object') {
      throw new Error('MCN: create(opts) requires an options object with opts.cards');
    }
    var nav = opts.navigation || {};
    if (nav.mode !== undefined && nav.mode !== 'compass') {
      throw new Error('MCN: navigation mode "' + nav.mode + '" is not supported in v1.0 (only 2D Momentum Compass is supported)');
    }

    validateCards(opts.cards);
    var cards = opts.cards;

    // Allow options either at top-level or nested under opts.navigation
    function pickOpt(key) {
      return nav[key] !== undefined ? nav[key] : opts[key];
    }

    var model = buildModel(cards, {
      vectorize: pickOpt('vectorize'),
      normalization: pickOpt('normalization'),
      axes: pickOpt('axes'),
      lenses: pickOpt('lenses')
    });

    var filterKeys = Array.isArray(opts.filters) ? opts.filters.slice() : [];
    var searchKeys = Array.isArray(opts.search) ? opts.search.slice() : [];
    for (var i = 0; i < filterKeys.length; i++) {
      if (typeof filterKeys[i] !== 'string' || !filterKeys[i]) {
        throw new Error('MCN: filters must contain non-empty field names');
      }
    }
    for (var i = 0; i < searchKeys.length; i++) {
      if (typeof searchKeys[i] !== 'string' || !searchKeys[i]) {
        throw new Error('MCN: search must contain non-empty field names');
      }
    }

    var selection = pickOpt('selection') || {};
    var strategy = selection.strategy !== undefined ? selection.strategy : pickOpt('strategy');
    if (strategy !== undefined && strategy !== 'weighted' && strategy !== 'uniform') {
      throw new Error('MCN: strategy must be "weighted" or "uniform"');
    }
    var temperature = selection.temperature != null ? selection.temperature :
      (pickOpt('temperature') != null ? pickOpt('temperature') : 0.35);
    if (typeof temperature !== 'number' || !isFinite(temperature) || temperature <= 0) {
      throw new Error('MCN: temperature must be a positive finite number');
    }

    var momentumWeight = pickOpt('momentum') == null ? 0.45 : pickOpt('momentum');
    var decay = pickOpt('decay') == null ? 0.6 : pickOpt('decay');
    var cohesion = pickOpt('cohesion') == null ? 1.0 : pickOpt('cohesion');
    var recentSize = pickOpt('recentSize') == null ? 8 : pickOpt('recentSize');
    var recentPenalty = pickOpt('recentPenalty') == null ? 0.05 : pickOpt('recentPenalty');
    var localKExplicit = pickOpt('localK') != null;
    var localK = localKExplicit ? pickOpt('localK') : 24;
    var topM = pickOpt('topM') == null ? 16 : pickOpt('topM');

    if (typeof momentumWeight !== 'number' || !isFinite(momentumWeight) || momentumWeight < 0 || momentumWeight >= 1) {
      throw new Error('MCN: momentum must be a finite number in [0, 1)');
    }
    if (typeof decay !== 'number' || !isFinite(decay) || decay < 0 || decay >= 1) {
      throw new Error('MCN: decay must be a finite number in [0, 1)');
    }
    if (typeof cohesion !== 'number' || !isFinite(cohesion) || cohesion < 0) {
      throw new Error('MCN: cohesion must be a finite number >= 0');
    }
    if (typeof recentSize !== 'number' || !isFinite(recentSize) || recentSize < 0) {
      throw new Error('MCN: recentSize must be a finite number >= 0');
    }
    if (typeof recentPenalty !== 'number' || !isFinite(recentPenalty) || recentPenalty <= 0 || recentPenalty > 1) {
      throw new Error('MCN: recentPenalty must be a finite number in (0, 1]');
    }
    if (typeof localK !== 'number' || !isFinite(localK) || localK < 1) {
      throw new Error('MCN: localK must be a finite number >= 1');
    }
    if (typeof topM !== 'number' || !isFinite(topM) || topM < 1) {
      throw new Error('MCN: topM must be a finite number >= 1');
    }
    recentSize = Math.floor(recentSize);
    localK = Math.min(Math.floor(localK), cards.length - 1);
    topM = Math.min(Math.floor(topM), cards.length - 1);

    var startIdx = opts.startIndex;
    if (startIdx === undefined || startIdx === null) {
      startIdx = Math.floor(Math.random() * cards.length);
    } else if (startIdx < 0 || startIdx >= cards.length) {
      throw new Error('MCN: startIndex out of range (0..' + (cards.length - 1) + ')');
    }

    var restartListeners = [];
    var cacheInvalidateListeners = [];
    var frameCache = null;

    function createState(startCard, filterMap) {
      return {
        cur: startCard,
        momentum: [0, 0],
        lensIndex: 0,
        recent: [],
        filterMap: assign({}, filterMap || {})
      };
    }

    var state = createState(cards[startIdx], {});

    function notifyRestart() {
      frameCache = null;
      for (var i = 0; i < restartListeners.length; i++) restartListeners[i]();
    }

    function notifyCacheInvalidate() {
      frameCache = null;
      for (var i = 0; i < cacheInvalidateListeners.length; i++) cacheInvalidateListeners[i]();
    }

    function cardMatchesFilters(card, filterMap) {
      var keys = Object.keys(filterMap);
      for (var i = 0; i < keys.length; i++) {
        if (!sameFilterValue(readField(card, keys[i]), filterMap[keys[i]])) return false;
      }
      return true;
    }

    function allMatchesFor(filterMap) {
      if (!Object.keys(filterMap).length) return cards.slice();
      var result = [];
      for (var i = 0; i < cards.length; i++) {
        if (cardMatchesFilters(cards[i], filterMap)) result.push(cards[i]);
      }
      return result;
    }

    function makeResult(card, candidates, momentum, lensIndex, filterMap, extra) {
      var result = {
        card: card,
        candidates: candidates,
        momentum: momentum.slice(),
        lensIndex: lensIndex
      };
      if (extra) assign(result, extra);
      var cached;
      Object.defineProperty(result, 'allMatches', {
        enumerable: true,
        get: function () {
          if (!cached) cached = allMatchesFor(filterMap);
          return cached;
        }
      });
      return result;
    }

    function ensureLensCoords(lensIndex) {
      if (!model.lensCoords[lensIndex]) {
        model.lensCoords[lensIndex] = projectLensCoords(
          model.flatVectors,
          model.count,
          model.width,
          model.lenses[lensIndex]
        );
      }
      return model.lensCoords[lensIndex];
    }

    function filterSignature(filterMap) {
      var keys = Object.keys(filterMap);
      if (!keys.length) return '';
      keys.sort();
      var parts = new Array(keys.length);
      for (var i = 0; i < keys.length; i++) {
        parts[i] = keys[i] + '=' + String(filterMap[keys[i]]);
      }
      return parts.join('\u0000');
    }

    /**
     * Compute (or reuse cached) per-card local geometric frame for the current card,
     * active lens, and active filter. Shared across all 8 directions in peekAll().
     */
    function getFrame(curIndex, lensIndex, filterMap) {
      var sig = filterSignature(filterMap);
      if (frameCache &&
          frameCache.curIndex === curIndex &&
          frameCache.lensIndex === lensIndex &&
          frameCache.sig === sig) {
        return frameCache;
      }

      var n = model.count;
      var width = model.width;
      var flat = model.flatVectors;
      var coords = ensureLensCoords(lensIndex);
      var hasFilters = sig.length > 0;

      var curOff = curIndex * width;
      var cx = coords[curIndex * 2];
      var cy = coords[curIndex * 2 + 1];

      var activeIndices = [];
      for (var i = 0; i < n; i++) {
        if (i === curIndex) continue;
        if (hasFilters && !cardMatchesFilters(cards[i], filterMap)) continue;
        activeIndices.push(i);
      }

      var count = activeIndices.length;
      if (count === 0) {
        frameCache = {
          curIndex: curIndex, lensIndex: lensIndex, sig: sig,
          count: 0, indices: activeIndices, dx: null, dy: null, perpSq: null,
          sPlane: 1, sPerp: 0
        };
        return frameCache;
      }

      var dxArr = new Float64Array(count);
      var dyArr = new Float64Array(count);
      var perpSqArr = new Float64Array(count);

      var targetK = localKExplicit ? localK : Math.min(localK, Math.max(4, Math.floor(count * 0.3)));
      var K = Math.min(targetK, count);
      var nearDist = new Float64Array(K);
      var nearPos = new Int32Array(K);
      var nearLen = 0;

      for (var p = 0; p < count; p++) {
        var idx = activeIndices[p];
        var off = idx * width;
        var fullSq = 0;
        for (var j = 0; j < width; j++) {
          var d = flat[off + j] - flat[curOff + j];
          fullSq += d * d;
        }
        var dx = coords[idx * 2] - cx;
        var dy = coords[idx * 2 + 1] - cy;
        var planeSq = dx * dx + dy * dy;
        var perpSq = fullSq - planeSq;
        if (perpSq < 0) perpSq = 0;

        dxArr[p] = dx;
        dyArr[p] = dy;
        perpSqArr[p] = perpSq;

        if (nearLen < K) {
          var pos = nearLen++;
          while (pos > 0 && fullSq < nearDist[pos - 1]) {
            nearDist[pos] = nearDist[pos - 1];
            nearPos[pos] = nearPos[pos - 1];
            pos--;
          }
          nearDist[pos] = fullSq;
          nearPos[pos] = p;
        } else if (fullSq < nearDist[K - 1]) {
          var pos = K - 1;
          while (pos > 0 && fullSq < nearDist[pos - 1]) {
            nearDist[pos] = nearDist[pos - 1];
            nearPos[pos] = nearPos[pos - 1];
            pos--;
          }
          nearDist[pos] = fullSq;
          nearPos[pos] = p;
        }
      }

      var planeSamples = [];
      var perpSamples = [];
      for (var k = 0; k < nearLen; k++) {
        var np = nearPos[k];
        var pd = Math.sqrt(dxArr[np] * dxArr[np] + dyArr[np] * dyArr[np]);
        if (pd > EPSILON) planeSamples.push(pd);
        var od = Math.sqrt(perpSqArr[np]);
        if (od > EPSILON) perpSamples.push(od);
      }

      if (!planeSamples.length) {
        for (var p = 0; p < count; p++) {
          var pd = Math.sqrt(dxArr[p] * dxArr[p] + dyArr[p] * dyArr[p]);
          if (pd > EPSILON) planeSamples.push(pd);
        }
      }
      if (!perpSamples.length) {
        for (var p = 0; p < count; p++) {
          var od = Math.sqrt(perpSqArr[p]);
          if (od > EPSILON) perpSamples.push(od);
        }
      }

      var sPlane = medianPositive(planeSamples);
      if (sPlane <= EPSILON) sPlane = 1;
      var sPerp = medianPositive(perpSamples);

      frameCache = {
        curIndex: curIndex,
        lensIndex: lensIndex,
        sig: sig,
        count: count,
        indices: activeIndices,
        dx: dxArr,
        dy: dyArr,
        perpSq: perpSqArr,
        sPlane: sPlane,
        sPerp: sPerp
      };
      return frameCache;
    }

    function buildRecentCostByIdx(recentIds) {
      if (!recentIds || !recentIds.length || recentPenalty >= 1) return null;
      var basePenalty = -temperature * Math.log(recentPenalty);
      var denom = Math.max(recentSize, recentIds.length) + 1;
      var map = {};
      var hasAny = false;
      for (var i = 0; i < recentIds.length; i++) {
        var idx = model.idToIndex['$' + String(recentIds[i])];
        if (idx === undefined) continue;
        var age = recentIds.length - 1 - i;
        var weight = 1 - age / denom;
        var add = basePenalty * weight;
        if (map[idx] === undefined || add > map[idx]) map[idx] = add;
        hasAny = true;
      }
      return hasAny ? map : null;
    }

    function buildExcludeByIdx(excludeIdMap) {
      if (!excludeIdMap) return null;
      var keys = Object.keys(excludeIdMap);
      if (!keys.length) return null;
      var map = {};
      var hasAny = false;
      for (var i = 0; i < keys.length; i++) {
        var idx = model.idToIndex[keys[i]];
        if (idx !== undefined) { map[idx] = true; hasAny = true; }
      }
      return hasAny ? map : null;
    }

    function scoreCandidates(frame, ux, uy, recentCostByIdx, excludeByIdx) {
      var count = frame.count;
      var indices = frame.indices;
      var dxArr = frame.dx;
      var dyArr = frame.dy;
      var perpSqArr = frame.perpSq;
      var invSp = 1 / frame.sPlane;
      var invPerpSq = frame.sPerp > EPSILON ? (cohesion / (frame.sPerp * frame.sPerp)) : 0;

      var M = Math.min(topM, count);
      var bestCost = new Float64Array(M);
      var bestIdx = new Int32Array(M);
      var bestLen = 0;
      var hasRecent = recentCostByIdx !== null;
      var hasExclude = excludeByIdx !== null;

      for (var p = 0; p < count; p++) {
        var cardIdx = indices[p];
        if (hasExclude && excludeByIdx[cardIdx]) continue;

        var nx = dxArr[p] * invSp - ux;
        var ny = dyArr[p] * invSp - uy;
        var cost = nx * nx + ny * ny + invPerpSq * perpSqArr[p];
        if (hasRecent) {
          var pen = recentCostByIdx[cardIdx];
          if (pen !== undefined) cost += pen;
        }

        if (bestLen < M) {
          var pos = bestLen++;
          while (pos > 0 && cost < bestCost[pos - 1]) {
            bestCost[pos] = bestCost[pos - 1];
            bestIdx[pos] = bestIdx[pos - 1];
            pos--;
          }
          bestCost[pos] = cost;
          bestIdx[pos] = cardIdx;
        } else if (cost < bestCost[M - 1]) {
          var pos = M - 1;
          while (pos > 0 && cost < bestCost[pos - 1]) {
            bestCost[pos] = bestCost[pos - 1];
            bestIdx[pos] = bestIdx[pos - 1];
            pos--;
          }
          bestCost[pos] = cost;
          bestIdx[pos] = cardIdx;
        }
      }

      var entries = new Array(bestLen);
      for (var i = 0; i < bestLen; i++) {
        entries[i] = { card: cards[bestIdx[i]], index: bestIdx[i], cost: bestCost[i] };
      }
      return entries;
    }

    function pickCandidate(entries, targetId) {
      if (targetId !== undefined) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].card.id === targetId) return entries[i];
        }
        var targetIdx = model.idToIndex['$' + String(targetId)];
        if (targetIdx !== undefined && cards[targetIdx].id !== state.cur.id &&
            cardMatchesFilters(cards[targetIdx], state.filterMap)) {
          return { card: cards[targetIdx], index: targetIdx, cost: 0 };
        }
      }
      if (strategy === 'uniform') {
        return entries[Math.floor(Math.random() * entries.length)];
      }
      var minCost = entries[0].cost;
      var total = 0;
      var weights = new Array(entries.length);
      for (var i = 0; i < entries.length; i++) {
        var w = Math.exp(-(entries[i].cost - minCost) / temperature);
        weights[i] = w;
        total += w;
      }
      var r = Math.random() * total;
      for (var i = 0; i < entries.length; i++) {
        r -= weights[i];
        if (r <= 0) return entries[i];
      }
      return entries[entries.length - 1];
    }

    function computeMove(dir, targetId, excludeIdMap) {
      if (DIRS.indexOf(dir) === -1) throw new Error('MCN: unknown direction "' + dir + '"');
      var curIndex = model.idToIndex['$' + String(state.cur.id)];
      var frame = getFrame(curIndex, state.lensIndex, state.filterMap);
      if (frame.count === 0) return null;

      var unit = DIR_UNIT_2D[dir];
      var mx = state.momentum[0];
      var my = state.momentum[1];
      var ex = unit[0] + momentumWeight * mx;
      var ey = unit[1] + momentumWeight * my;
      var elen = Math.sqrt(ex * ex + ey * ey);
      var ux = elen > EPSILON ? ex / elen : unit[0];
      var uy = elen > EPSILON ? ey / elen : unit[1];

      var recentCostByIdx = buildRecentCostByIdx(state.recent);
      var excludeByIdx = buildExcludeByIdx(excludeIdMap);
      var entries = scoreCandidates(frame, ux, uy, recentCostByIdx, excludeByIdx);
      if (!entries.length && excludeByIdx) {
        entries = scoreCandidates(frame, ux, uy, recentCostByIdx, null);
      }
      if (!entries.length) return null;

      var pickedEntry = pickCandidate(entries, targetId);
      var nextMx = decay * mx + (1 - decay) * unit[0];
      var nextMy = decay * my + (1 - decay) * unit[1];

      return {
        picked: pickedEntry.card,
        candidates: entries.map(function (e) { return e.card; }),
        nextMomentum: [nextMx, nextMy]
      };
    }

    function navigate(dir, targetId) {
      var move = computeMove(dir, targetId, null);
      if (!move) return null;

      var prevId = state.cur.id;
      var nextRecent = state.recent.slice();
      if (recentSize > 0) {
        nextRecent.push(prevId);
        if (nextRecent.length > recentSize) nextRecent.shift();
      }
      state.cur = move.picked;
      state.momentum = move.nextMomentum;
      state.recent = nextRecent;

      return makeResult(move.picked, move.candidates, state.momentum, state.lensIndex, state.filterMap);
    }

    function reset() {
      var available = cards.filter(function (card) { return cardMatchesFilters(card, state.filterMap); });
      var card = available[Math.floor(Math.random() * available.length)];
      state = createState(card, state.filterMap);
      frameCache = null;
    }

    function setLens(lensIndexOrPair) {
      var nextIndex;
      if (typeof lensIndexOrPair === 'number') {
        if (!isFinite(lensIndexOrPair) || Math.floor(lensIndexOrPair) !== lensIndexOrPair ||
            lensIndexOrPair < 0 || lensIndexOrPair >= model.lenses.length) {
          throw new Error('MCN: lensIndex out of range (0..' + (model.lenses.length - 1) + ')');
        }
        nextIndex = lensIndexOrPair;
      } else {
        var pair = orthonormalizePair(lensIndexOrPair, model.width, 'setLens(axes)');
        nextIndex = model.lenses.length;
        model.lenses.push(pair);
        model.lensCoords.push(null);
      }
      state.lensIndex = nextIndex;
      state.momentum = [0, 0];
      notifyCacheInvalidate();
      return getState();
    }

    function getState() {
      var s = {
        cur: state.cur,
        momentum: state.momentum.slice(),
        lensIndex: state.lensIndex,
        lensCount: model.lenses.length
      };
      if (filterKeys.length) s.filterMap = assign({}, state.filterMap);
      var _allMatches;
      Object.defineProperty(s, 'allMatches', {
        enumerable: true,
        get: function () {
          if (!_allMatches) _allMatches = allMatchesFor(s.filterMap || {});
          return _allMatches;
        }
      });
      return s;
    }

    function _getInternalState() {
      var s = getState();
      s._recent = state.recent.slice();
      return s;
    }

    function _setState(s) {
      state.cur = s.cur;
      state.momentum = Array.isArray(s.momentum) ? [s.momentum[0], s.momentum[1]] : [0, 0];
      state.lensIndex = typeof s.lensIndex === 'number' ? s.lensIndex : 0;
      state.recent = Array.isArray(s._recent) ? s._recent.slice() : [];
      if (s.filterMap) state.filterMap = assign({}, s.filterMap);
    }

    function assertConfiguredKey(key, configured, kind) {
      if (configured.indexOf(key) === -1) throw new Error('MCN: unknown ' + kind + ' key "' + key + '"');
    }

    function setFilter(key, value) {
      assertConfiguredKey(key, filterKeys, 'filter');
      var nextFilters = assign({}, state.filterMap);
      nextFilters[key] = value;
      var available = cards.filter(function (card) { return cardMatchesFilters(card, nextFilters); });
      if (!available.length) return null;
      state = createState(available[Math.floor(Math.random() * available.length)], nextFilters);
      notifyRestart();
      return getState();
    }

    function clearFilter(key) {
      var nextFilters = assign({}, state.filterMap);
      if (key === undefined) nextFilters = {};
      else {
        assertConfiguredKey(key, filterKeys, 'filter');
        delete nextFilters[key];
      }
      var available = cards.filter(function (card) { return cardMatchesFilters(card, nextFilters); });
      state = createState(available[Math.floor(Math.random() * available.length)], nextFilters);
      notifyRestart();
      return getState();
    }

    function jumpTo(query) {
      if (!query || typeof query !== 'object') throw new Error('MCN: jumpTo(query) requires an object');
      var keys = Object.keys(query);
      if (!keys.length) throw new Error('MCN: jumpTo(query) requires at least one search key');
      for (var i = 0; i < keys.length; i++) assertConfiguredKey(keys[i], searchKeys, 'search');
      var target = null;
      for (var i = 0; i < cards.length && !target; i++) {
        var match = true;
        for (var k = 0; k < keys.length; k++) {
          var actual = readField(cards[i], keys[k]);
          var expected = query[keys[k]];
          if (typeof actual === 'string' && typeof expected === 'string') {
            if (actual.toLowerCase() !== expected.toLowerCase()) { match = false; break; }
          } else if (actual !== expected) { match = false; break; }
        }
        if (match) target = cards[i];
      }
      if (!target) return null;
      state = createState(target, {});
      notifyRestart();
      return getState();
    }

    function getVectorData(cardOrId) {
      if (cardOrId === undefined) cardOrId = state.cur;
      var id = cardOrId && typeof cardOrId === 'object' ? cardOrId.id : cardOrId;
      var index = model.idToIndex['$' + String(id)];
      if (index === undefined) return null;
      var width = model.width;
      var off = index * width;
      var vec = new Array(width);
      for (var j = 0; j < width; j++) vec[j] = model.flatVectors[off + j];
      var coords = ensureLensCoords(state.lensIndex);
      return {
        vector: vec,
        coordinates: [coords[index * 2], coords[index * 2 + 1]],
        lensIndex: state.lensIndex,
        lensCount: model.lenses.length
      };
    }

    var engineId = nextId++;
    var engine = {
      cards: cards,
      navigate: navigate,
      reset: reset,
      getState: getState,
      setLens: setLens,
      getVectorData: getVectorData,
      _id: engineId
    };
    if (filterKeys.length) {
      engine.setFilter = setFilter;
      engine.clearFilter = clearFilter;
    }
    if (searchKeys.length) engine.jumpTo = jumpTo;

    internals[engineId] = {
      setState: _setState,
      getInternalState: _getInternalState,
      peekNavigate: function (dir, excludeIdMap) {
        return computeMove(dir, undefined, excludeIdMap);
      },
      resultFromState: function (flags) {
        var candidates = allMatchesFor(state.filterMap).filter(function (card) {
          return card.id !== state.cur.id;
        });
        return makeResult(state.cur, candidates, state.momentum, state.lensIndex, state.filterMap, flags);
      },
      onRestart: function (listener) { restartListeners.push(listener); },
      onCacheInvalidate: function (listener) { cacheInvalidateListeners.push(listener); }
    };
    return engine;
  }

  // --- Plugin system ---

  var plugins = {};

  function register(name, installer) {
    plugins[name] = installer;
  }

  function use(engine, name, opts) {
    if (!plugins[name]) throw new Error('MCN: unknown plugin "' + name + '"');
    var priv = internals[engine._id];
    if (priv) {
      if (!priv.installed) priv.installed = {};
      if (priv.installed[name]) return engine;
      priv.installed[name] = true;
    }
    plugins[name](engine, priv || {}, opts);
    return engine;
  }

  // --- Built-in plugin: memory (undo/redo + distinct 8-slot peek with cache preservation) ---

  register('memory', function (engine, priv, pluginOpts) {
    pluginOpts = pluginOpts || {};
    var autoUndo = pluginOpts.autoUndo !== false;
    var undoStack = [];   // { state, dir, peek }
    var redoStack = [];   // { state, dir, peek }
    var dirStack  = [];
    var maxSize = UNDO_MAX;

    var _navigate = engine.navigate;
    var _reset = engine.reset;
    var _getState = engine.getState;
    var peekCache = {};
    var peekAllCache = null;

    function snapshot() {
      return priv.getInternalState ? priv.getInternalState() : _getState.call(engine);
    }

    function restore(snap) {
      priv.setState({
        cur: snap.cur,
        filterMap: snap.filterMap ? assign({}, snap.filterMap) : undefined,
        momentum: snap.momentum ? snap.momentum.slice() : undefined,
        lensIndex: snap.lensIndex,
        _recent: snap._recent ? snap._recent.slice() : undefined
      });
    }

    function cloneEntry(e) { return e ? { card: e.card, type: e.type } : e; }

    function clonePeekMap(map) {
      var copy = {};
      for (var i = 0; i < DIRS.length; i++) {
        var d = DIRS[i];
        copy[d] = cloneEntry(map[d]);
      }
      return copy;
    }

    function snapshotPeek() {
      if (!peekAllCache) return null;
      return {
        cache: assign({}, peekCache),
        all: clonePeekMap(peekAllCache)
      };
    }

    function invalidateCache() {
      peekCache = {};
      peekAllCache = null;
    }

    function clearHistory() {
      undoStack = [];
      redoStack = [];
      dirStack = [];
      invalidateCache();
    }

    function dirHint(dir) {
      if (!autoUndo) return null;
      if (dirStack.length && dir === OPPOSITE[dirStack[dirStack.length - 1]]) {
        return 'undo';
      }
      if (redoStack.length && redoStack[redoStack.length - 1].dir === dir) {
        return 'redo';
      }
      return null;
    }

    function restorePeek(saved) {
      if (!saved) {
        invalidateCache();
        return;
      }
      var nextCache = assign({}, saved.cache);
      var nextAll = clonePeekMap(saved.all);
      for (var i = 0; i < DIRS.length; i++) {
        var d = DIRS[i];
        var hint = dirHint(d);
        if (hint === 'undo') {
          nextAll[d] = { card: undoStack[undoStack.length - 1].state.cur, type: 'undo' };
          delete nextCache[d];
        } else if (hint === 'redo') {
          nextAll[d] = { card: redoStack[redoStack.length - 1].state.cur, type: 'redo' };
          delete nextCache[d];
        } else if (nextAll[d]) {
          if (nextAll[d].type === 'redo') {
            nextAll[d] = { card: nextAll[d].card, type: 'navigate' };
            nextCache[d] = nextAll[d].card.id;
          } else if (nextAll[d].type === 'undo') {
            invalidateCache();
            return;
          } else if (nextAll[d].type === 'navigate' && nextAll[d].card) {
            nextCache[d] = nextAll[d].card.id;
          }
        }
      }
      peekCache = nextCache;
      peekAllCache = nextAll;
    }

    if (priv.onRestart) priv.onRestart(clearHistory);
    if (priv.onCacheInvalidate) priv.onCacheInvalidate(invalidateCache);

    engine.navigate = function (dir) {
      var hint = dirHint(dir);
      if (hint === 'undo') return engine.undo();
      if (hint === 'redo') return engine.redo();

      var snap = snapshot();
      var prevPeek = snapshotPeek();
      var targetId = peekCache[dir];
      var result = _navigate.call(engine, dir, targetId);
      if (result) {
        invalidateCache();
        undoStack.push({ state: snap, dir: dir, peek: prevPeek });
        if (undoStack.length > maxSize) {
          undoStack.shift();
          dirStack.shift();
        }
        redoStack = [];
        dirStack.push(dir);
        result.undone = false;
        result.redone = false;
      }
      return result;
    };

    engine.reset = function () {
      clearHistory();
      _reset.call(engine);
    };

    engine.undo = function () {
      if (!undoStack.length) return null;
      var curPeek = snapshotPeek();
      var entry = undoStack.pop();
      redoStack.push({ state: snapshot(), dir: entry.dir, peek: curPeek });
      restore(entry.state);
      dirStack.pop();
      restorePeek(entry.peek);
      return priv.resultFromState({ undone: true, redone: false });
    };

    engine.redo = function () {
      if (!redoStack.length) return null;
      var curPeek = snapshotPeek();
      var entry = redoStack.pop();
      undoStack.push({ state: snapshot(), dir: entry.dir, peek: curPeek });
      restore(entry.state);
      dirStack.push(entry.dir);
      restorePeek(entry.peek);
      return priv.resultFromState({ undone: false, redone: true });
    };

    engine.canUndo = function () { return undoStack.length > 0; };
    engine.canRedo = function () { return redoStack.length > 0; };

    function buildPeekAll() {
      var out = {};
      var usedIds = {};
      var pending = [];

      // Pass 1: resolve undo/redo directions first so navigate previews don't duplicate them
      for (var i = 0; i < DIRS.length; i++) {
        var dir = DIRS[i];
        var hint = dirHint(dir);
        if (hint === 'undo') {
          var uCard = undoStack[undoStack.length - 1].state.cur;
          out[dir] = { card: uCard, type: 'undo' };
          usedIds['$' + String(uCard.id)] = true;
        } else if (hint === 'redo') {
          var rCard = redoStack[redoStack.length - 1].state.cur;
          out[dir] = { card: rCard, type: 'redo' };
          usedIds['$' + String(rCard.id)] = true;
        } else {
          pending.push(dir);
        }
      }

      // Pass 2: resolve distinct forward navigation previews
      for (var i = 0; i < pending.length; i++) {
        var dir = pending[i];
        var move = priv.peekNavigate(dir, usedIds);
        if (move) {
          peekCache[dir] = move.picked.id;
          usedIds['$' + String(move.picked.id)] = true;
          out[dir] = { card: move.picked, type: 'navigate' };
        } else {
          out[dir] = null;
        }
      }
      peekAllCache = out;
    }

    engine.peek = function (dir) {
      if (!peekAllCache) buildPeekAll();
      return cloneEntry(peekAllCache[dir]);
    };

    engine.peekAll = function () {
      if (!peekAllCache) buildPeekAll();
      return clonePeekMap(peekAllCache);
    };
  });

  return {
    DIRS: DIRS,
    create: create,
    register: register,
    use: use
  };
})();

// UMD export — works in browser (global), CommonJS (require), and ESM (import)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = MCN;
  // Let Node ESM detect the named exports declared in mcn.d.ts.
  module.exports.DIRS = MCN.DIRS;
  module.exports.create = MCN.create;
  module.exports.register = MCN.register;
  module.exports.use = MCN.use;
}
