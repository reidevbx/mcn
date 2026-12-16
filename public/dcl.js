/**
 * DCL — Directional Constraint Locking (core algorithm)
 *
 * Pure algorithm module with no DOM dependencies.
 * Can be used standalone or imported by a UI layer.
 *
 * Classic card shape: { id: Number, attrs: { leftUp, up, ..., rightDown } }
 * Vector / Compass card shape: any unique-id object accepted by navigation.vectorize(card).
 * Cards are frozen (immutable) after generation.
 *
 * Usage:
 *   var engine = DCL.create({ cardCount: 100, seed: 2025 });
 *   var result = engine.navigate('right');
 *   // result = { card, candidates, allMatches, released, lockMap, lockOrder }
 */
var DCL = (function () {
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

  // --- Named constants ---
  var LCG_MULT = 1664525;
  var LCG_INC  = 1013904223;
  var SEED_STEP = 31337;
  var UNDO_MAX = 50;
  var VECTOR_EPSILON = 1e-12;

  var DIR_AXIS = {
    up: { axis: 0, sign: 1 }, down: { axis: 0, sign: -1 },
    rightUp: { axis: 1, sign: 1 }, leftDown: { axis: 1, sign: -1 },
    right: { axis: 2, sign: 1 }, left: { axis: 2, sign: -1 },
    rightDown: { axis: 3, sign: 1 }, leftUp: { axis: 3, sign: -1 }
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

  // --- Seed mixer (splitmix32-style avalanche) ---
  // Per-card seeds are generated linearly (baseSeed + i * SEED_STEP). Fed
  // straight into the LCG they produce strongly correlated shuffles for
  // neighbouring cards (the first LCG output is a linear function of the
  // seed), skewing adjacent-card value repeats far from uniform. Mixing
  // gives each card an effectively independent stream.
  function mix32(x) {
    x = (x + 0x9E3779B9) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x21F0AAAD) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 0x735A2D97) >>> 0;
    return (x ^ (x >>> 15)) >>> 0;
  }

  // --- Seeded shuffle (LCG) ---
  function shuffle(arr, seed) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      // 32-bit integer LCG path (Math.imul) avoids float precision loss when
      // the incoming seed is large (e.g. Date.now()-based default seeds).
      seed = (Math.imul(seed >>> 0, LCG_MULT) + LCG_INC) >>> 0;
      var j = Math.floor((seed / 0x100000000) * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  // --- Card generation ---
  function generateCards(count, baseSeed, categories) {
    if (baseSeed == null) baseSeed = Date.now();
    if (typeof baseSeed !== 'number' || !isFinite(baseSeed)) {
      throw new Error('DCL: seed must be a finite number');
    }
    var n = categories || 8;
    // Build the full value pool [1..n], then shuffle and take first 8
    var pool = [];
    for (var v = 1; v <= n; v++) pool.push(v);

    var cards = [];
    for (var i = 0; i < count; i++) {
      var shuffled = shuffle(pool, mix32(baseSeed + i * SEED_STEP));
      var attrs = {};
      for (var d = 0; d < DIRS.length; d++) attrs[DIRS[d]] = shuffled[d];
      var card = { id: i, attrs: attrs };
      Object.freeze(attrs);
      Object.freeze(card);
      cards.push(card);
    }
    return cards;
  }

  // --- Inverted index for O(1) constraint lookups ---

  function buildIndex(cards) {
    var idx = {};
    for (var d = 0; d < DIRS.length; d++) {
      idx[DIRS[d]] = {};
    }
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      for (var d = 0; d < DIRS.length; d++) {
        var dir = DIRS[d];
        var val = c.attrs[dir];
        if (!idx[dir][val]) idx[dir][val] = [];
        idx[dir][val].push(c);
      }
    }
    return idx;
  }

  // --- Query functions ---

  /** Match cards using inverted index intersection (fast path) or linear scan (fallback) */
  function matchCards(cards, lockMap, excludeId, index) {
    var keys = Object.keys(lockMap);
    // Return a copy so callers can't mutate the cards array we hold internally.
    if (!keys.length && excludeId === undefined) return cards.slice();

    var result;
    if (index && keys.length > 0) {
      // Pick the smallest bucket as starting set
      var smallest = keys[0];
      for (var i = 1; i < keys.length; i++) {
        var bucket = index[keys[i]] && index[keys[i]][lockMap[keys[i]]];
        var sBucket = index[smallest] && index[smallest][lockMap[smallest]];
        if (bucket && sBucket && bucket.length < sBucket.length) smallest = keys[i];
      }
      var base = (index[smallest] && index[smallest][lockMap[smallest]]) || [];
      if (keys.length === 1) {
        // Copy: base is a live index bucket; callers must not mutate it.
        result = base.slice();
      } else {
        result = [];
        for (var i = 0; i < base.length; i++) {
          var c = base[i];
          var match = true;
          for (var k = 0; k < keys.length; k++) {
            if (keys[k] === smallest) continue;
            if (c.attrs[keys[k]] !== lockMap[keys[k]]) { match = false; break; }
          }
          if (match) result.push(c);
        }
      }
    } else {
      result = cards.filter(function (c) {
        for (var i = 0; i < keys.length; i++) {
          if (c.attrs[keys[i]] !== lockMap[keys[i]]) return false;
        }
        return true;
      });
    }

    if (excludeId !== undefined) {
      result = result.filter(function (c) { return c.id !== excludeId; });
    }
    return result;
  }

  // --- Shallow object copy ---
  function assign(target, src) {
    for (var k in src) {
      if (src.hasOwnProperty(k)) target[k] = src[k];
    }
    return target;
  }

  function cloneLockMap(src) {
    var out = {};
    for (var k in src) {
      if (!src.hasOwnProperty(k)) continue;
      var value = src[k];
      out[k] = value && typeof value === 'object' ? assign({}, value) : value;
    }
    return out;
  }

  function vectorLength(v) {
    var sum = 0;
    for (var i = 0; i < v.length; i++) sum += v[i] * v[i];
    return Math.sqrt(sum);
  }

  function normalizeVector(v) {
    var len = vectorLength(v);
    if (len <= VECTOR_EPSILON) return null;
    return v.map(function (x) { return x / len; });
  }

  function dot(a, b) {
    var sum = 0;
    for (var i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
  }

  function standardizeVectors(rawVectors) {
    var width = rawVectors[0].length;
    var means = [];
    var scales = [];
    for (var j = 0; j < width; j++) {
      var mean = 0;
      for (var i = 0; i < rawVectors.length; i++) mean += rawVectors[i][j];
      mean /= rawVectors.length;
      means[j] = mean;
      var variance = 0;
      for (var i = 0; i < rawVectors.length; i++) {
        var diff = rawVectors[i][j] - mean;
        variance += diff * diff;
      }
      scales[j] = Math.sqrt(variance / rawVectors.length) || 1;
    }
    return {
      means: means,
      scales: scales,
      vectors: rawVectors.map(function (v) {
        return v.map(function (x, j) { return (x - means[j]) / scales[j]; });
      })
    };
  }

  function orthogonalize(v, axes) {
    var out = v.slice();
    for (var a = 0; a < axes.length; a++) {
      var projection = dot(out, axes[a]);
      for (var j = 0; j < out.length; j++) out[j] -= projection * axes[a][j];
    }
    return normalizeVector(out);
  }

  /** Deterministic PCA via covariance power iteration with deflation. */
  function buildPcaAxes(vectors, count) {
    var width = vectors[0].length;
    var covariance = [];
    for (var r = 0; r < width; r++) {
      covariance[r] = [];
      for (var c = 0; c < width; c++) {
        var sum = 0;
        for (var i = 0; i < vectors.length; i++) sum += vectors[i][r] * vectors[i][c];
        covariance[r][c] = sum / vectors.length;
      }
    }

    var axes = [];
    for (var axisIndex = 0; axisIndex < count; axisIndex++) {
      var seed = [];
      for (var j = 0; j < width; j++) seed[j] = j === axisIndex % width ? 1 : 0;
      var current = orthogonalize(seed, axes);
      if (!current) {
        for (var candidate = 0; candidate < width && !current; candidate++) {
          seed = [];
          for (var j = 0; j < width; j++) seed[j] = j === candidate ? 1 : 0;
          current = orthogonalize(seed, axes);
        }
      }
      if (!current) throw new Error('DCL: vector data cannot produce ' + count + ' independent axes');

      for (var iteration = 0; iteration < 100; iteration++) {
        var next = [];
        for (var r = 0; r < width; r++) next[r] = dot(covariance[r], current);
        next = orthogonalize(next, axes);
        if (!next) break;
        var alignment = Math.abs(dot(next, current));
        current = next;
        if (1 - alignment < 1e-10) break;
      }

      // Fix PCA's arbitrary sign so the same dataset always gives the same directions.
      var largest = 0;
      for (var j = 1; j < width; j++) {
        if (Math.abs(current[j]) > Math.abs(current[largest])) largest = j;
      }
      if (current[largest] < 0) current = current.map(function (x) { return -x; });
      axes.push(current);
    }
    return axes;
  }

  function squaredDistance(a, b) {
    var sum = 0;
    for (var i = 0; i < a.length; i++) {
      var diff = a[i] - b[i];
      sum += diff * diff;
    }
    return sum;
  }

  function readField(card, key) {
    return typeof key === 'function' ? key(card) : card[key];
  }

  function sameFilterValue(actual, expected) {
    if (Array.isArray(actual)) return actual.indexOf(expected) !== -1;
    return actual === expected;
  }

  // --- Private internals registry (keyed by engine id) ---
  var internals = {};
  var nextId = 1;

  // --- Validate externally-supplied cards (opts.cards) ---
  function validateCardCollection(cards) {
    if (!Array.isArray(cards) || cards.length < 2) {
      throw new Error('DCL: opts.cards must be an array with length >= 2');
    }
    var ids = {};
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (!c || typeof c !== 'object') throw new Error('DCL: opts.cards[' + i + '] must be an object');
      if (c.id === undefined || c.id === null) {
        throw new Error('DCL: opts.cards[' + i + '] is missing an id');
      }
      var idKey = '$' + String(c.id);
      if (ids.hasOwnProperty(idKey)) {
        throw new Error('DCL: duplicate card id "' + c.id + '" (ids must be unique)');
      }
      ids[idKey] = true;
    }
  }

  // Classic mode relies on eight distinct numeric directional attributes.
  function validateClassicCards(cards) {
    validateCardCollection(cards);
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (typeof c.attrs !== 'object' || c.attrs === null) {
        throw new Error('DCL: opts.cards[' + i + '] is missing an attrs object');
      }
      var seen = {};
      for (var d = 0; d < DIRS.length; d++) {
        var v = c.attrs[DIRS[d]];
        if (typeof v !== 'number' || !isFinite(v)) {
          throw new Error('DCL: opts.cards[' + i + '] has non-numeric value for direction "' + DIRS[d] + '"');
        }
        if (seen.hasOwnProperty(v)) {
          throw new Error('DCL: opts.cards[' + i + '] has duplicate value ' + v + ' (the 8 directional values must be distinct)');
        }
        seen[v] = true;
      }
    }
  }

  function buildVectorModel(cards, config) {
    if (typeof config.vectorize !== 'function') {
      throw new Error('DCL: vector navigation requires navigation.vectorize(card)');
    }
    var dimensions = config.dimensions == null ? 4 : config.dimensions;
    if (dimensions !== 4) {
      throw new Error('DCL: vector navigation currently requires dimensions: 4');
    }

    var rawVectors = cards.map(function (card, i) {
      var vector = config.vectorize(card);
      if (!Array.isArray(vector) || vector.length < dimensions) {
        throw new Error('DCL: vectorize(cards[' + i + ']) must return an array with at least 4 values');
      }
      return vector.map(function (value) {
        if (typeof value !== 'number' || !isFinite(value)) {
          throw new Error('DCL: vectorize must return only finite numbers');
        }
        return value;
      });
    });
    var width = rawVectors[0].length;
    for (var i = 1; i < rawVectors.length; i++) {
      if (rawVectors[i].length !== width) {
        throw new Error('DCL: vectorize must return vectors with a consistent length');
      }
    }

    var standardized = standardizeVectors(rawVectors);
    var axes;
    if (config.axes !== undefined) {
      if (!Array.isArray(config.axes) || config.axes.length !== dimensions) {
        throw new Error('DCL: navigation.axes must contain exactly 4 vectors');
      }
      axes = config.axes.map(function (axis, i) {
        if (!Array.isArray(axis) || axis.length !== width) {
          throw new Error('DCL: navigation.axes[' + i + '] has the wrong length');
        }
        var normalized = normalizeVector(axis.map(function (value) {
          if (typeof value !== 'number' || !isFinite(value)) {
            throw new Error('DCL: navigation.axes must contain only finite numbers');
          }
          return value;
        }));
        if (!normalized) throw new Error('DCL: navigation.axes cannot contain a zero vector');
        return normalized;
      });
    } else {
      axes = buildPcaAxes(standardized.vectors, dimensions);
    }

    var coordinates = standardized.vectors.map(function (vector) {
      return axes.map(function (axis) { return dot(vector, axis); });
    });
    var idToIndex = {};
    for (var i = 0; i < cards.length; i++) idToIndex['$' + String(cards[i].id)] = i;
    return {
      rawVectors: rawVectors,
      vectors: standardized.vectors,
      means: standardized.means,
      scales: standardized.scales,
      axes: axes,
      coordinates: coordinates,
      idToIndex: idToIndex
    };
  }

  // --- Compass navigation model (2D Momentum Compass) ---

  /**
   * Deterministic PCA via power iteration.
   * Uses symmetric covariance C = (1/n) X^T X when width <= 64 (fast for tabular/card data),
   * and matrix-free X^T (X v) when width > 64 (fast & memory-light for high-dim embeddings).
   */
  function buildFastPcaAxes(flatVectors, count, width, numAxes) {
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
      var seed = [];
      for (var j = 0; j < width; j++) seed[j] = j === axisIndex % width ? 1 : 0;
      var current = orthogonalize(seed, axes);
      if (!current) {
        for (var candidate = 0; candidate < width && !current; candidate++) {
          seed = [];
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
          // proj = X * current
          for (var i = 0; i < count; i++) {
            var off = i * width;
            var s = 0;
            for (var j = 0; j < width; j++) s += flatVectors[off + j] * current[j];
            proj[i] = s;
          }
          // next = (1 / count) * X^T * proj
          for (var j = 0; j < width; j++) next[j] = 0;
          for (var i = 0; i < count; i++) {
            var p = proj[i];
            if (p === 0) continue;
            var off = i * width;
            for (var j = 0; j < width; j++) next[j] += p * flatVectors[off + j];
          }
          for (var j = 0; j < width; j++) next[j] /= count;
        }

        // If residual variance is zero (rank-deficient data), keep orthonormal fallback axis.
        if (vectorLength(next) <= VECTOR_EPSILON) break;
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
      throw new Error('DCL: ' + label + ' must contain exactly 2 axis vectors');
    }
    var raw = pair.map(function (axis, idx) {
      if (!Array.isArray(axis) || axis.length !== width) {
        throw new Error('DCL: ' + label + '[' + idx + '] must have length ' + width);
      }
      return axis.map(function (v) {
        if (typeof v !== 'number' || !isFinite(v)) {
          throw new Error('DCL: ' + label + ' must contain only finite numbers');
        }
        return v;
      });
    });
    var e1 = normalizeVector(raw[0]);
    if (!e1) throw new Error('DCL: ' + label + '[0] cannot be a zero vector');
    var e2 = orthogonalize(raw[1], [e1]);
    if (!e2) throw new Error('DCL: ' + label + ' axes must be linearly independent');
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

  function medianPositive(values) {
    if (!values.length) return 0;
    values.sort(function (a, b) { return a - b; });
    var mid = values.length >> 1;
    return (values.length & 1) ? values[mid] : 0.5 * (values[mid - 1] + values[mid]);
  }

  function buildCompassModel(cards, config) {
    if (typeof config.vectorize !== 'function') {
      throw new Error('DCL: compass navigation requires navigation.vectorize(card)');
    }
    var normalization = config.normalization == null ? 'center' : config.normalization;
    if (normalization !== 'center' && normalization !== 'zscore' && normalization !== 'none') {
      throw new Error('DCL: compass normalization must be "center", "zscore", or "none"');
    }

    var count = cards.length;
    var rawVectors = new Array(count);
    var width = 0;
    for (var i = 0; i < count; i++) {
      var vec = config.vectorize(cards[i]);
      if (!Array.isArray(vec) || vec.length < 2) {
        throw new Error('DCL: vectorize(cards[' + i + ']) must return an array with at least 2 finite numbers');
      }
      if (i === 0) width = vec.length;
      else if (vec.length !== width) {
        throw new Error('DCL: vectorize must return vectors with a consistent length');
      }
      var clean = new Array(width);
      for (var j = 0; j < width; j++) {
        var val = vec[j];
        if (typeof val !== 'number' || !isFinite(val)) {
          throw new Error('DCL: vectorize must return only finite numbers');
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
        scales[j] = std > VECTOR_EPSILON ? std : 1;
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
    if (config.lenses !== undefined) {
      if (!Array.isArray(config.lenses) || !config.lenses.length) {
        throw new Error('DCL: navigation.lenses must be a non-empty array of [e1, e2] axis pairs');
      }
      for (var l = 0; l < config.lenses.length; l++) {
        lenses.push(orthonormalizePair(config.lenses[l], width, 'navigation.lenses[' + l + ']'));
      }
    } else if (config.axes !== undefined) {
      lenses.push(orthonormalizePair(config.axes, width, 'navigation.axes'));
    } else {
      var maxAxes = Math.min(Math.floor(width / 2) * 2, 6);
      if (maxAxes < 2) maxAxes = 2;
      var pcaAxes = buildFastPcaAxes(flatVectors, count, width, maxAxes);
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

  // --- Engine factory ---

  function create(opts) {
    opts = opts || {};
    var navigation = opts.navigation || {};
    var vectorMode = navigation.mode === 'vector';
    var compassMode = navigation.mode === 'compass';
    var spatialMode = vectorMode || compassMode;
    if (navigation.mode !== undefined && navigation.mode !== 'vector' &&
        navigation.mode !== 'classic' && navigation.mode !== 'compass') {
      throw new Error('DCL: unknown navigation mode "' + navigation.mode + '"');
    }
    var cardCount = opts.cardCount || 40;
    var baseSeed = opts.seed != null ? opts.seed : Date.now();
    var categories = opts.categories || 8;
    if (cardCount < 2) throw new Error('DCL: cardCount must be >= 2');
    if (!spatialMode && categories < 8) throw new Error('DCL: categories must be >= 8');
    var cards;
    if (opts.cards) {
      if (spatialMode) validateCardCollection(opts.cards);
      else validateClassicCards(opts.cards);
      cards = opts.cards;
    } else {
      if (spatialMode) throw new Error('DCL: ' + navigation.mode + ' navigation requires opts.cards');
      cards = generateCards(cardCount, baseSeed, categories);
    }
    var _index = spatialMode ? null : buildIndex(cards);
    var vectorModel = vectorMode ? buildVectorModel(cards, navigation) : null;
    var compassModel = compassMode ? buildCompassModel(cards, navigation) : null;
    var filterKeys = Array.isArray(opts.filters) ? opts.filters.slice() : [];
    var searchKeys = Array.isArray(opts.search) ? opts.search.slice() : [];
    for (var configuredIndex = 0; configuredIndex < filterKeys.length; configuredIndex++) {
      if (typeof filterKeys[configuredIndex] !== 'string' || !filterKeys[configuredIndex]) {
        throw new Error('DCL: filters must contain non-empty field names');
      }
    }
    for (var configuredIndex = 0; configuredIndex < searchKeys.length; configuredIndex++) {
      if (typeof searchKeys[configuredIndex] !== 'string' || !searchKeys[configuredIndex]) {
        throw new Error('DCL: search must contain non-empty field names');
      }
    }
    var restartListeners = [];
    var cacheInvalidateListeners = [];
    var nearestK = navigation.nearestK == null ? 50 : navigation.nearestK;
    var maxNeighbors = navigation.maxNeighbors == null ? cards.length - 1 : navigation.maxNeighbors;
    if (vectorMode &&
        (typeof nearestK !== 'number' || !isFinite(nearestK) || nearestK < 1 ||
         typeof maxNeighbors !== 'number' || !isFinite(maxNeighbors) || maxNeighbors < 1)) {
      throw new Error('DCL: nearestK and maxNeighbors must be finite numbers >= 1');
    }
    nearestK = Math.min(Math.floor(nearestK), cards.length - 1);
    maxNeighbors = Math.min(Math.floor(maxNeighbors), cards.length - 1);
    if (maxNeighbors < nearestK) maxNeighbors = nearestK;
    var selection = navigation.selection || {};
    var strategy = selection.strategy !== undefined ? selection.strategy : navigation.strategy;
    if (spatialMode && strategy !== undefined &&
        strategy !== 'weighted' && strategy !== 'uniform') {
      throw new Error('DCL: selection.strategy must be "weighted" or "uniform"');
    }
    var temperature = selection.temperature != null ? selection.temperature :
      (compassMode && navigation.temperature != null ? navigation.temperature : (compassMode ? 0.35 : 1));
    if (spatialMode && (typeof temperature !== 'number' || !isFinite(temperature) || temperature <= 0)) {
      throw new Error('DCL: selection.temperature must be a positive finite number');
    }

    // Compass-specific knobs (all dimensionless with sensible defaults)
    var compassMomentum = navigation.momentum == null ? 0.45 : navigation.momentum;
    var compassDecay = navigation.decay == null ? 0.6 : navigation.decay;
    var compassCohesion = navigation.cohesion == null ? 1.0 : navigation.cohesion;
    var compassRecentSize = navigation.recentSize == null ? 8 : navigation.recentSize;
    var compassRecentPenalty = navigation.recentPenalty == null ? 0.05 : navigation.recentPenalty;
    var compassLocalK = navigation.localK == null ? 24 : navigation.localK;
    var compassLocalKExplicit = navigation.localK != null;
    var compassTopM = navigation.topM == null ? 16 : navigation.topM;
    if (compassMode) {
      if (typeof compassMomentum !== 'number' || !isFinite(compassMomentum) || compassMomentum < 0 || compassMomentum >= 1) {
        throw new Error('DCL: navigation.momentum must be a finite number in [0, 1)');
      }
      if (typeof compassDecay !== 'number' || !isFinite(compassDecay) || compassDecay < 0 || compassDecay >= 1) {
        throw new Error('DCL: navigation.decay must be a finite number in [0, 1)');
      }
      if (typeof compassCohesion !== 'number' || !isFinite(compassCohesion) || compassCohesion < 0) {
        throw new Error('DCL: navigation.cohesion must be a finite number >= 0');
      }
      if (typeof compassRecentSize !== 'number' || !isFinite(compassRecentSize) || compassRecentSize < 0) {
        throw new Error('DCL: navigation.recentSize must be a finite number >= 0');
      }
      if (typeof compassRecentPenalty !== 'number' || !isFinite(compassRecentPenalty) || compassRecentPenalty <= 0 || compassRecentPenalty > 1) {
        throw new Error('DCL: navigation.recentPenalty must be a finite number in (0, 1]');
      }
      if (typeof compassLocalK !== 'number' || !isFinite(compassLocalK) || compassLocalK < 1) {
        throw new Error('DCL: navigation.localK must be a finite number >= 1');
      }
      if (typeof compassTopM !== 'number' || !isFinite(compassTopM) || compassTopM < 1) {
        throw new Error('DCL: navigation.topM must be a finite number >= 1');
      }
      compassRecentSize = Math.floor(compassRecentSize);
      compassLocalK = Math.min(Math.floor(compassLocalK), cards.length - 1);
      compassTopM = Math.min(Math.floor(compassTopM), cards.length - 1);
    }

    var startIdx = opts.startIndex;
    if (startIdx === undefined || startIdx === null) {
      startIdx = Math.floor(Math.random() * cards.length);
    } else if (startIdx < 0 || startIdx >= cards.length) {
      throw new Error('DCL: startIndex out of range (0..' + (cards.length - 1) + ')');
    }
    var state = createState(cards[startIdx], {});
    var compassFrameCache = null;

    function createState(startCard, filterMap) {
      var s = {
        cur: startCard,
        lockMap: {},
        lockOrder: [],
        filterMap: assign({}, filterMap || {})
      };
      if (compassMode) {
        s.momentum = [0, 0];
        s.lensIndex = 0;
        s.recent = [];
      }
      return s;
    }

    function notifyRestart() {
      compassFrameCache = null;
      for (var i = 0; i < restartListeners.length; i++) restartListeners[i]();
    }

    function notifyCacheInvalidate() {
      compassFrameCache = null;
      for (var i = 0; i < cacheInvalidateListeners.length; i++) cacheInvalidateListeners[i]();
    }

    function cardMatchesFilters(card, filterMap) {
      var keys = Object.keys(filterMap);
      for (var i = 0; i < keys.length; i++) {
        if (!sameFilterValue(readField(card, keys[i]), filterMap[keys[i]])) return false;
      }
      return true;
    }

    function classicMatches(lockMap, excludeId, filterMap) {
      var result = matchCards(cards, lockMap, excludeId, _index);
      if (Object.keys(filterMap).length) {
        result = result.filter(function (card) { return cardMatchesFilters(card, filterMap); });
      }
      return result;
    }

    function vectorMatchesLocks(cardIndex, lockMap, ignoredAxis) {
      var keys = Object.keys(lockMap);
      for (var i = 0; i < keys.length; i++) {
        var lock = lockMap[keys[i]];
        if (lock.axis === ignoredAxis) continue;
        var coordinate = vectorModel.coordinates[cardIndex][lock.axis];
        if (lock.polarity === 'positive' && coordinate + VECTOR_EPSILON < lock.threshold) return false;
        if (lock.polarity === 'negative' && coordinate - VECTOR_EPSILON > lock.threshold) return false;
      }
      return true;
    }

    function vectorAllMatches(lockMap, filterMap) {
      var result = [];
      for (var i = 0; i < cards.length; i++) {
        if (cardMatchesFilters(cards[i], filterMap) && vectorMatchesLocks(i, lockMap)) result.push(cards[i]);
      }
      return result;
    }

    function compassAllMatches(filterMap) {
      if (!Object.keys(filterMap).length) return cards.slice();
      var result = [];
      for (var i = 0; i < cards.length; i++) {
        if (cardMatchesFilters(cards[i], filterMap)) result.push(cards[i]);
      }
      return result;
    }

    function allMatchesFor(lockMap, filterMap) {
      if (compassMode) return compassAllMatches(filterMap);
      return vectorMode ? vectorAllMatches(lockMap, filterMap) : classicMatches(lockMap, undefined, filterMap);
    }

    function makeResult(card, candidates, released, lockMap, lockOrder, filterMap, extra) {
      var result = {
        card: card,
        candidates: candidates,
        released: released,
        lockMap: cloneLockMap(lockMap),
        lockOrder: lockOrder.slice()
      };
      if (extra) assign(result, extra);
      var cached;
      Object.defineProperty(result, 'allMatches', {
        enumerable: true,
        get: function () {
          if (!cached) cached = allMatchesFor(lockMap, filterMap);
          return cached;
        }
      });
      return result;
    }

    /**
     * nav(d) — core navigation step
     *
     * Returns an object describing what happened:
     *   { card, candidates, allMatches, released, lockMap, lockOrder }
     *
     * Throws on a direction outside DIRS.
     */
    function navigateClassic(dir, targetId) {
      if (DIRS.indexOf(dir) === -1) {
        throw new Error('DCL: unknown direction "' + dir + '"');
      }
      var cur = state.cur;
      var nMap = assign({}, state.lockMap);
      var nOrd = state.lockOrder.slice();

      // Step 1: lock if not already locked
      if (!Object.prototype.hasOwnProperty.call(nMap, dir)) {
        nMap[dir] = cur.attrs[dir];
        nOrd.push(dir);
      }

      // Step 2: compute candidates
      var candidates = classicMatches(nMap, cur.id, state.filterMap);

      // Step 3: FIFO unlock until non-empty
      var released = [];
      while (!candidates.length && nOrd.length > 0) {
        var oldest = nOrd.shift();
        released.push({ dir: oldest, val: nMap[oldest] });
        delete nMap[oldest];
        candidates = classicMatches(nMap, cur.id, state.filterMap);
      }

      if (!candidates.length) return null; // should not happen if |C| > 1

      // Update state
      state.lockMap = nMap;
      state.lockOrder = nOrd;
      // Step 4: select from candidate pool
      var picked = null;
      if (targetId !== undefined) {
        for (var i = 0; i < candidates.length; i++) {
          if (candidates[i].id === targetId) { picked = candidates[i]; break; }
        }
      }
      state.cur = picked || candidates[Math.floor(Math.random() * candidates.length)];

      return makeResult(state.cur, candidates, released, nMap, nOrd, state.filterMap);
    }

    function vectorCandidates(curIndex, axisInfo, lockMap) {
      var currentVector = vectorModel.vectors[curIndex];
      var currentCoordinate = vectorModel.coordinates[curIndex][axisInfo.axis];
      var ranked = [];
      var hasDirectionalCard = false;
      for (var i = 0; i < cards.length; i++) {
        if (i === curIndex || !cardMatchesFilters(cards[i], state.filterMap)) continue;
        var delta = axisInfo.sign * (vectorModel.coordinates[i][axisInfo.axis] - currentCoordinate);
        if (delta > VECTOR_EPSILON) hasDirectionalCard = true;
        ranked.push({
          card: cards[i],
          index: i,
          delta: delta,
          distance: Math.sqrt(squaredDistance(currentVector, vectorModel.vectors[i]))
        });
      }
      // No card exists farther in this direction under the active filter: true local extreme.
      if (!hasDirectionalCard) return { extreme: true, candidates: [] };
      ranked.sort(function (a, b) {
        return a.distance === b.distance ? String(a.card.id).localeCompare(String(b.card.id)) : a.distance - b.distance;
      });

      var limit = Math.min(nearestK, ranked.length);
      var cap = Math.min(maxNeighbors, ranked.length);
      while (true) {
        var candidates = [];
        for (var i = 0; i < limit; i++) {
          if (ranked[i].delta > VECTOR_EPSILON &&
              vectorMatchesLocks(ranked[i].index, lockMap, axisInfo.axis)) {
            candidates.push(ranked[i]);
          }
        }
        if (candidates.length || limit >= cap) return { extreme: false, candidates: candidates };
        limit = Math.min(cap, limit * 2);
      }
    }

    function pickVectorCandidate(entries, targetId) {
      if (targetId !== undefined) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].card.id === targetId) return entries[i];
        }
      }
      if (selection.strategy === 'uniform') {
        return entries[Math.floor(Math.random() * entries.length)];
      }
      var minDistance = entries[0].distance;
      var total = 0;
      var weights = [];
      for (var i = 0; i < entries.length; i++) {
        var weight = Math.exp(-(entries[i].distance - minDistance) / temperature);
        weights.push(weight);
        total += weight;
      }
      var point = Math.random() * total;
      for (var i = 0; i < entries.length; i++) {
        point -= weights[i];
        if (point <= 0) return entries[i];
      }
      return entries[entries.length - 1];
    }

    function navigateVector(dir, targetId) {
      if (DIRS.indexOf(dir) === -1) throw new Error('DCL: unknown direction "' + dir + '"');
      var axisInfo = DIR_AXIS[dir];
      var axisKey = 'axis' + axisInfo.axis;
      var curIndex = vectorModel.idToIndex['$' + String(state.cur.id)];
      var nMap = cloneLockMap(state.lockMap);
      var nOrd = state.lockOrder.filter(function (key) { return key !== axisKey; });
      delete nMap[axisKey];

      var found = vectorCandidates(curIndex, axisInfo, nMap);
      if (found.extreme) return null;
      var released = [];
      while (!found.candidates.length && nOrd.length) {
        var oldest = nOrd.shift();
        var oldLock = cloneLockMap({ value: nMap[oldest] }).value;
        released.push({ dir: oldLock.dir, axis: oldest, val: oldLock });
        delete nMap[oldest];
        found = vectorCandidates(curIndex, axisInfo, nMap);
      }
      if (!found.candidates.length) return null;

      var pickedEntry = pickVectorCandidate(found.candidates, targetId);
      var picked = pickedEntry.card;
      var threshold = vectorModel.coordinates[pickedEntry.index][axisInfo.axis];
      nMap[axisKey] = Object.freeze({
        axis: axisInfo.axis,
        polarity: axisInfo.sign > 0 ? 'positive' : 'negative',
        threshold: threshold,
        dir: dir
      });
      nOrd.push(axisKey);
      state.cur = picked;
      state.lockMap = nMap;
      state.lockOrder = nOrd;
      return makeResult(picked, found.candidates.map(function (entry) { return entry.card; }), released,
        nMap, nOrd, state.filterMap);
    }

    // --- Compass navigation core (2D Momentum Compass) ---

    function ensureLensCoords(lensIndex) {
      if (!compassModel.lensCoords[lensIndex]) {
        compassModel.lensCoords[lensIndex] = projectLensCoords(
          compassModel.flatVectors,
          compassModel.count,
          compassModel.width,
          compassModel.lenses[lensIndex]
        );
      }
      return compassModel.lensCoords[lensIndex];
    }

    function filterSignature(filterMap) {
      var keys = Object.keys(filterMap);
      if (!keys.length) return '';
      keys.sort();
      var parts = [];
      for (var i = 0; i < keys.length; i++) {
        parts.push(keys[i] + '=' + String(filterMap[keys[i]]));
      }
      return parts.join('\u0000');
    }

    /**
     * Compute (or reuse cached) per-card geometric frame for the current card,
     * active lens, and active filter. Shared across all 8 directions in peekAll().
     */
    function getCompassFrame(curIndex, lensIndex, filterMap) {
      var sig = filterSignature(filterMap);
      if (compassFrameCache &&
          compassFrameCache.curIndex === curIndex &&
          compassFrameCache.lensIndex === lensIndex &&
          compassFrameCache.sig === sig) {
        return compassFrameCache;
      }

      var n = compassModel.count;
      var width = compassModel.width;
      var flat = compassModel.flatVectors;
      var coords = ensureLensCoords(lensIndex);
      var hasFilters = sig.length > 0;

      var curOff = curIndex * width;
      var cx = coords[curIndex * 2];
      var cy = coords[curIndex * 2 + 1];

      // Collect eligible indices (excluding curIndex)
      var activeIndices = [];
      for (var i = 0; i < n; i++) {
        if (i === curIndex) continue;
        if (hasFilters && !cardMatchesFilters(cards[i], filterMap)) continue;
        activeIndices.push(i);
      }

      var count = activeIndices.length;
      if (count === 0) {
        compassFrameCache = {
          curIndex: curIndex, lensIndex: lensIndex, sig: sig,
          count: 0, indices: activeIndices, dx: null, dy: null, perpSq: null,
          sPlane: 1, sPerp: 0
        };
        return compassFrameCache;
      }

      var dxArr = new Float64Array(count);
      var dyArr = new Float64Array(count);
      var perpSqArr = new Float64Array(count);

      // Maintain fixed-size sorted buffer of K nearest cards (by full squared distance)
      var targetK = compassLocalKExplicit ? compassLocalK : Math.min(compassLocalK, Math.max(4, Math.floor(count * 0.3)));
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

        // Insertion into top-K nearest buffer (no full O(n log n) sort)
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

      // Compute scale-invariant local medians from non-zero neighbor displacements
      var planeSamples = [];
      var perpSamples = [];
      for (var k = 0; k < nearLen; k++) {
        var np = nearPos[k];
        var pd = Math.sqrt(dxArr[np] * dxArr[np] + dyArr[np] * dyArr[np]);
        if (pd > VECTOR_EPSILON) planeSamples.push(pd);
        var od = Math.sqrt(perpSqArr[np]);
        if (od > VECTOR_EPSILON) perpSamples.push(od);
      }

      // Fallback to global non-zero median if all K nearest are duplicate vectors
      if (!planeSamples.length) {
        for (var p = 0; p < count; p++) {
          var pd = Math.sqrt(dxArr[p] * dxArr[p] + dyArr[p] * dyArr[p]);
          if (pd > VECTOR_EPSILON) planeSamples.push(pd);
        }
      }
      if (!perpSamples.length) {
        for (var p = 0; p < count; p++) {
          var od = Math.sqrt(perpSqArr[p]);
          if (od > VECTOR_EPSILON) perpSamples.push(od);
        }
      }

      var sPlane = medianPositive(planeSamples);
      if (sPlane <= VECTOR_EPSILON) sPlane = 1;
      var sPerp = medianPositive(perpSamples); // 0 if purely 2D dataset

      compassFrameCache = {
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
      return compassFrameCache;
    }

    function buildRecentCostByIdx(recentIds) {
      if (!recentIds || !recentIds.length || compassRecentPenalty >= 1) return null;
      var basePenalty = -temperature * Math.log(compassRecentPenalty);
      var denom = Math.max(compassRecentSize, recentIds.length) + 1;
      var map = {};
      var hasAny = false;
      // recentIds[0] is oldest, recentIds[len - 1] is most recent
      for (var i = 0; i < recentIds.length; i++) {
        var idx = compassModel.idToIndex['$' + String(recentIds[i])];
        if (idx === undefined) continue;
        var age = recentIds.length - 1 - i; // 0 = most recent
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
        var idx = compassModel.idToIndex[keys[i]];
        if (idx !== undefined) { map[idx] = true; hasAny = true; }
      }
      return hasAny ? map : null;
    }

    function scoreCompassCandidates(frame, ux, uy, recentCostByIdx, excludeByIdx) {
      var count = frame.count;
      var indices = frame.indices;
      var dxArr = frame.dx;
      var dyArr = frame.dy;
      var perpSqArr = frame.perpSq;
      var invSp = 1 / frame.sPlane;
      var invPerpSq = frame.sPerp > VECTOR_EPSILON ? (compassCohesion / (frame.sPerp * frame.sPerp)) : 0;

      var M = Math.min(compassTopM, count);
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

    function pickCompassCandidate(entries, targetId) {
      if (targetId !== undefined) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].card.id === targetId) return entries[i];
        }
        // Accept any valid filter-matching non-cur targetId (e.g. from de-duplicated peekAll)
        var targetIdx = compassModel.idToIndex['$' + String(targetId)];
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

    function computeCompassMove(dir, targetId, excludeIdMap) {
      if (DIRS.indexOf(dir) === -1) throw new Error('DCL: unknown direction "' + dir + '"');
      var curIndex = compassModel.idToIndex['$' + String(state.cur.id)];
      var frame = getCompassFrame(curIndex, state.lensIndex, state.filterMap);
      if (frame.count === 0) return null;

      var unit = DIR_UNIT_2D[dir];
      var mx = state.momentum[0];
      var my = state.momentum[1];
      var ex = unit[0] + compassMomentum * mx;
      var ey = unit[1] + compassMomentum * my;
      var elen = Math.sqrt(ex * ex + ey * ey);
      var ux = elen > VECTOR_EPSILON ? ex / elen : unit[0];
      var uy = elen > VECTOR_EPSILON ? ey / elen : unit[1];

      var recentCostByIdx = buildRecentCostByIdx(state.recent);
      var excludeByIdx = buildExcludeByIdx(excludeIdMap);
      var entries = scoreCompassCandidates(frame, ux, uy, recentCostByIdx, excludeByIdx);
      if (!entries.length && excludeByIdx) {
        // Fallback when dataset has fewer than 9 cards: allow reuse instead of dead end
        entries = scoreCompassCandidates(frame, ux, uy, recentCostByIdx, null);
      }
      if (!entries.length) return null;

      var pickedEntry = pickCompassCandidate(entries, targetId);
      var nextMx = compassDecay * mx + (1 - compassDecay) * unit[0];
      var nextMy = compassDecay * my + (1 - compassDecay) * unit[1];

      return {
        picked: pickedEntry.card,
        candidates: entries.map(function (e) { return e.card; }),
        nextMomentum: [nextMx, nextMy]
      };
    }

    function navigateCompass(dir, targetId) {
      var move = computeCompassMove(dir, targetId, null);
      if (!move) return null;

      var prevId = state.cur.id;
      var nextRecent = state.recent.slice();
      if (compassRecentSize > 0) {
        nextRecent.push(prevId);
        if (nextRecent.length > compassRecentSize) nextRecent.shift();
      }
      state.cur = move.picked;
      state.momentum = move.nextMomentum;
      state.recent = nextRecent;

      return makeResult(move.picked, move.candidates, [], state.lockMap, state.lockOrder, state.filterMap, {
        momentum: move.nextMomentum.slice(),
        lensIndex: state.lensIndex
      });
    }

    function navigate(dir, targetId) {
      if (compassMode) return navigateCompass(dir, targetId);
      return vectorMode ? navigateVector(dir, targetId) : navigateClassic(dir, targetId);
    }

    function reset() {
      var available = cards.filter(function (card) { return cardMatchesFilters(card, state.filterMap); });
      var card = available[Math.floor(Math.random() * available.length)];
      state = createState(card, state.filterMap);
      compassFrameCache = null;
    }

    function setLens(lensIndexOrPair) {
      if (!compassMode) throw new Error('DCL: setLens() is only available in compass mode');
      var nextIndex;
      if (typeof lensIndexOrPair === 'number') {
        if (!isFinite(lensIndexOrPair) || Math.floor(lensIndexOrPair) !== lensIndexOrPair ||
            lensIndexOrPair < 0 || lensIndexOrPair >= compassModel.lenses.length) {
          throw new Error('DCL: lensIndex out of range (0..' + (compassModel.lenses.length - 1) + ')');
        }
        nextIndex = lensIndexOrPair;
      } else {
        var pair = orthonormalizePair(lensIndexOrPair, compassModel.width, 'setLens(axes)');
        nextIndex = compassModel.lenses.length;
        compassModel.lenses.push(pair);
        compassModel.lensCoords.push(null);
      }
      state.lensIndex = nextIndex;
      state.momentum = [0, 0];
      notifyCacheInvalidate();
      return getState();
    }

    function getState() {
      var s = {
        cur: state.cur,
        lockMap: cloneLockMap(state.lockMap),
        lockOrder: state.lockOrder.slice()
      };
      if (compassMode) {
        s.momentum = state.momentum.slice();
        s.lensIndex = state.lensIndex;
        s.lensCount = compassModel.lenses.length;
      }
      if (filterKeys.length) s.filterMap = assign({}, state.filterMap);
      // Lazy getter — allMatches is only computed when accessed
      var _allMatches;
      Object.defineProperty(s, 'allMatches', {
        enumerable: true,
        get: function () {
          // Use the snapshot's lockMap, not live state — otherwise a later
          // navigate() would make s.allMatches inconsistent with s.lockMap.
          if (!_allMatches) _allMatches = allMatchesFor(s.lockMap, s.filterMap || {});
          return _allMatches;
        }
      });
      return s;
    }

    function _getInternalState() {
      var s = getState();
      if (compassMode) s._recent = state.recent.slice();
      return s;
    }

    /** Restore full internal state (used by plugins via internals registry) */
    function _setState(s) {
      state.cur = s.cur;
      state.lockMap = cloneLockMap(s.lockMap);
      state.lockOrder = s.lockOrder.slice();
      if (s.filterMap) state.filterMap = assign({}, s.filterMap);
      if (compassMode) {
        state.momentum = Array.isArray(s.momentum) ? [s.momentum[0], s.momentum[1]] : [0, 0];
        state.lensIndex = typeof s.lensIndex === 'number' ? s.lensIndex : 0;
        state.recent = Array.isArray(s._recent) ? s._recent.slice() : [];
      }
    }

    function assertConfiguredKey(key, configured, kind) {
      if (configured.indexOf(key) === -1) throw new Error('DCL: unknown ' + kind + ' key "' + key + '"');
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
      if (!query || typeof query !== 'object') throw new Error('DCL: jumpTo(query) requires an object');
      var keys = Object.keys(query);
      if (!keys.length) throw new Error('DCL: jumpTo(query) requires at least one search key');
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
      if (!spatialMode) return null;
      if (cardOrId === undefined) cardOrId = state.cur;
      var id = cardOrId && typeof cardOrId === 'object' ? cardOrId.id : cardOrId;
      if (compassMode) {
        var index = compassModel.idToIndex['$' + String(id)];
        if (index === undefined) return null;
        var width = compassModel.width;
        var off = index * width;
        var vec = new Array(width);
        for (var j = 0; j < width; j++) vec[j] = compassModel.flatVectors[off + j];
        var coords = ensureLensCoords(state.lensIndex);
        return {
          vector: vec,
          coordinates: [coords[index * 2], coords[index * 2 + 1]],
          lensIndex: state.lensIndex,
          lensCount: compassModel.lenses.length
        };
      }
      var index = vectorModel.idToIndex['$' + String(id)];
      if (index === undefined) return null;
      return {
        vector: vectorModel.vectors[index].slice(),
        coordinates: vectorModel.coordinates[index].slice()
      };
    }

    var engineId = nextId++;
    var engine = {
      cards: cards,
      navigate: navigate,
      reset: reset,
      getState: getState,
      _id: engineId
    };
    if (filterKeys.length) {
      engine.setFilter = setFilter;
      engine.clearFilter = clearFilter;
    }
    if (searchKeys.length) engine.jumpTo = jumpTo;
    if (spatialMode) engine.getVectorData = getVectorData;
    if (compassMode) engine.setLens = setLens;
    internals[engineId] = {
      setState: _setState,
      getInternalState: _getInternalState,
      index: _index,
      peekNavigate: compassMode ? function (dir, excludeIdMap) {
        return computeCompassMove(dir, undefined, excludeIdMap);
      } : null,
      resultFromState: function (flags) {
        var extra = compassMode ? {
          momentum: state.momentum.slice(),
          lensIndex: state.lensIndex
        } : null;
        return assign(makeResult(state.cur, allMatchesFor(state.lockMap, state.filterMap).filter(function (card) {
          return card.id !== state.cur.id;
        }), [], state.lockMap, state.lockOrder, state.filterMap, extra), flags);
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
    if (!plugins[name]) throw new Error('DCL: unknown plugin "' + name + '"');
    var priv = internals[engine._id];
    if (priv) {
      // Idempotent install: re-using the same plugin would otherwise wrap
      // navigate/reset/getState again, stacking layers that are hard to reason about.
      if (!priv.installed) priv.installed = {};
      if (priv.installed[name]) return engine;
      priv.installed[name] = true;
    }
    plugins[name](engine, priv || {}, opts);
    return engine;
  }

  // --- Built-in plugin: memory (undo/redo with direction awareness) ---
  //
  // Stores full state snapshots so undo/redo restores locks / momentum correctly.
  // Optionally detects opposite-direction navigation and converts it to undo/redo
  // (autoUndo: true by default).

  register('memory', function (engine, priv, pluginOpts) {
    pluginOpts = pluginOpts || {};
    var autoUndo = pluginOpts.autoUndo !== false;
    var undoStack = [];   // each entry: { state, dir, peek }
    var redoStack = [];   // each entry: { state, dir, peek }
    var dirStack  = [];   // path of directions taken, enables full backtracking
    var maxSize = UNDO_MAX;

    var _navigate = engine.navigate;
    var _reset = engine.reset;
    var _getState = engine.getState;
    var peekCache = {};   // dir → cardId — ensures peek/navigate consistency
    var peekAllCache = null;  // cached peekAll result, invalidated on state change

    function snapshot() {
      return priv.getInternalState ? priv.getInternalState() : _getState.call(engine);
    }

    function restore(snap) {
      priv.setState({
        cur: snap.cur,
        lockMap: cloneLockMap(snap.lockMap),
        lockOrder: snap.lockOrder.slice(),
        filterMap: snap.filterMap ? assign({}, snap.filterMap) : undefined,
        momentum: snap.momentum ? snap.momentum.slice() : undefined,
        lensIndex: snap.lensIndex,
        _recent: snap._recent ? snap._recent.slice() : undefined
      });
    }

    // Return an isolated copy of a peek entry so callers can't pollute the cache.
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
            // Previously undone forward target is still a valid forward target from this state.
            nextAll[d] = { card: nextAll[d].card, type: 'navigate' };
            nextCache[d] = nextAll[d].card.id;
          } else if (nextAll[d].type === 'undo') {
            // Stale undo entry (e.g. parent entry evicted after maxSize overflow): rebuild cleanly.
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

    function resultFromState(flags) {
      if (priv.resultFromState) return priv.resultFromState(flags);
      var s = _getState.call(engine);
      var r = assign({
        card: s.cur,
        candidates: matchCards(engine.cards, s.lockMap, s.cur.id, priv.index),
        released: [],
        lockMap: s.lockMap,
        lockOrder: s.lockOrder
      }, flags);
      var _allM;
      Object.defineProperty(r, 'allMatches', {
        enumerable: true,
        get: function () {
          if (!_allM) _allM = matchCards(engine.cards, s.lockMap, undefined, priv.index);
          return _allM;
        }
      });
      return r;
    }

    // Check if dir backtracks (opposite of the last direction in the path)
    function dirHint(dir) {
      if (!autoUndo) return null;
      if (dirStack.length && dir === OPPOSITE[dirStack[dirStack.length - 1]]) {
        return 'undo';
      }
      // Repeating the just-undone direction is a redo — at ANY depth, not only
      // when the whole path is unwound. (redoStack is cleared on every fresh
      // navigate, so it is only non-empty right after undo(s). The redo dir can
      // never equal OPPOSITE[dirStack top] — that move would have been an undo,
      // not a forward step — so this never conflicts with the undo branch above.)
      if (redoStack.length && redoStack[redoStack.length - 1].dir === dir) {
        return 'redo';
      }
      return null;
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
      return resultFromState({ undone: true, redone: false });
    };

    engine.redo = function () {
      if (!redoStack.length) return null;
      var curPeek = snapshotPeek();
      var entry = redoStack.pop();
      undoStack.push({ state: snapshot(), dir: entry.dir, peek: curPeek });
      restore(entry.state);
      dirStack.push(entry.dir);
      restorePeek(entry.peek);
      return resultFromState({ undone: false, redone: true });
    };

    engine.canUndo = function () { return undoStack.length > 0; };
    engine.canRedo = function () { return redoStack.length > 0; };

    function buildPeekAll() {
      var out = {};
      var snap = snapshot();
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

      // Pass 2: resolve forward navigation previews
      for (var i = 0; i < pending.length; i++) {
        var dir = pending[i];
        if (priv.peekNavigate) {
          var move = priv.peekNavigate(dir, usedIds);
          if (move) {
            peekCache[dir] = move.picked.id;
            usedIds['$' + String(move.picked.id)] = true;
            out[dir] = { card: move.picked, type: 'navigate' };
          } else {
            out[dir] = null;
          }
        } else {
          var result = _navigate.call(engine, dir);
          restore(snap);
          if (result) {
            peekCache[dir] = result.card.id;
            out[dir] = { card: result.card, type: 'navigate' };
          } else {
            out[dir] = null;
          }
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
      // Hand back a fresh map of copied entries; the internal cache stays private.
      var copy = {};
      for (var i = 0; i < DIRS.length; i++) copy[DIRS[i]] = cloneEntry(peekAllCache[DIRS[i]]);
      return copy;
    };
  });

  // Public API
  var api = {
    DIRS: DIRS,
    create: create,
    register: register,
    use: use,
    generateCards: generateCards,
    getPool: function (cards, lockMap, excludeId) { return matchCards(cards, lockMap, excludeId); },
    getAllMatch: function (cards, lockMap) { return matchCards(cards, lockMap); }
  };

  return api;
})();

// UMD export — works in browser (global), CommonJS (require), and ESM (import)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = DCL;
}
