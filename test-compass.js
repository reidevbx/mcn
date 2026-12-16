/**
 * Verification script for Momentum Compass navigation (navigation.mode: 'compass').
 * Run with: node test-compass.js
 */
var DCL = require('./public/dcl.js');

var passed = 0;
var failed = 0;

function assert(cond, msg) {
  if (cond) { passed++; console.log('  ✅ ' + msg); }
  else { failed++; console.log('  ❌ ' + msg); }
}

function withRandom(value, fn) {
  var original = Math.random;
  Math.random = function () { return value; };
  try { fn(); } finally { Math.random = original; }
}

// 7x7 regular 2D grid centered at (0, 0), id = row*7 + col, center id = 24
function makeGridCards() {
  var cards = [];
  var id = 0;
  for (var y = -3; y <= 3; y++) {
    for (var x = -3; x <= 3; x++) {
      cards.push({
        id: id++,
        name: 'G_' + x + '_' + y,
        group: x >= 0 ? 'east' : 'west',
        vector: [x, y]
      });
    }
  }
  return cards;
}

// Deterministic pseudo-random generator for reproducible synthetic datasets
function makePrng(seed) {
  var s = seed >>> 0;
  return function () {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

console.log('\n=== Compass Test 1: true 2D geometry (8 compass directions) ===');
withRandom(0, function () {
  var cards = makeGridCards();
  var e = DCL.create({
    cards: cards,
    startIndex: 24, // (0, 0)
    navigation: {
      mode: 'compass',
      vectorize: function (c) { return c.vector; },
      axes: [[1, 0], [0, 1]],
      momentum: 0,
      temperature: 0.05
    }
  });

  var expectedSign = {
    right:     [1, 0],
    left:      [-1, 0],
    up:        [0, 1],
    down:      [0, -1],
    rightUp:   [1, 1],
    leftUp:    [-1, 1],
    rightDown: [1, -1],
    leftDown:  [-1, -1]
  };

  var allAligned = true;
  for (var i = 0; i < DCL.DIRS.length; i++) {
    var dir = DCL.DIRS[i];
    var e2 = DCL.create({
      cards: cards,
      startIndex: 24,
      navigation: {
        mode: 'compass',
        vectorize: function (c) { return c.vector; },
        axes: [[1, 0], [0, 1]],
        momentum: 0,
        temperature: 0.05
      }
    });
    var r = e2.navigate(dir);
    var v = r.card.vector;
    var exp = expectedSign[dir];
    var okX = exp[0] === 0 ? v[0] === 0 : Math.sign(v[0]) === exp[0];
    var okY = exp[1] === 0 ? v[1] === 0 : Math.sign(v[1]) === exp[1];
    if (!okX || !okY) allAligned = false;
  }
  assert(allAligned, 'all 8 directions move into their true 2D geometric sectors (diagonals blend x & y)');

  // Check default getVectorData() with no args returns current card
  var vd = e.getVectorData();
  assert(vd !== null && vd.coordinates.length === 2 && vd.lensIndex === 0 && vd.lensCount === 1,
    'getVectorData() defaults to state.cur and returns 2D lens coordinates');
});

console.log('\n=== Compass Test 2: zero dead ends & ridge surfing at extreme boundary ===');
withRandom(0, function () {
  var cards = makeGridCards();
  // Start at top-right corner (3, 3) — id 48
  var e = DCL.create({
    cards: cards,
    startIndex: 48,
    navigation: {
      mode: 'compass',
      vectorize: function (c) { return c.vector; },
      axes: [[1, 0], [0, 1]],
      temperature: 0.25,
      recentSize: 6
    }
  });

  var visited = {};
  var noNulls = true;
  var stayedHigh = true;
  for (var step = 0; step < 25; step++) {
    var r = e.navigate('up');
    if (!r) { noNulls = false; break; }
    visited[r.card.id] = true;
    // Should surf along the upper ridge (y >= 1), not drop to the bottom (-3)
    if (r.card.vector[1] < 1) stayedHigh = false;
  }
  assert(noNulls, '25 consecutive "up" moves from the top corner NEVER return null');
  assert(stayedHigh, 'pressing "up" at the boundary surfs the upper ridge (y >= 1)');
  assert(Object.keys(visited).length >= 5, 'recency cooldown prevents 2-card ping-pong (' + Object.keys(visited).length + ' unique cards)');
});

console.log('\n=== Compass Test 3: EMA momentum accumulation, bending & bounded reversal ===');
withRandom(0, function () {
  var cards = makeGridCards();
  var e = DCL.create({
    cards: cards,
    startIndex: 24, // (0, 0)
    navigation: {
      mode: 'compass',
      vectorize: function (c) { return c.vector; },
      axes: [[1, 0], [0, 1]],
      momentum: 0.6,
      decay: 0.5,
      temperature: 0.05
    }
  });

  var r1 = e.navigate('right');
  assert(r1.momentum[0] > 0 && Math.abs(r1.momentum[1]) < 1e-12, 'moving right builds positive x momentum');
  var r2 = e.navigate('right');
  assert(r2.momentum[0] > r1.momentum[0] && r2.momentum[0] < 1, 'repeated right strengthens momentum while staying < 1');

  // After strong rightward momentum, pressing left must STILL move left (x decreases)
  var beforeX = e.getState().cur.vector[0];
  var back = e.navigate('left');
  assert(back.card.vector[0] < beforeX, 'bounded momentum never overrides an explicit opposite-direction click');

  // Verify momentum bends a perpendicular move: after strong right, pressing up leans rightward
  var eFresh = DCL.create({
    cards: cards,
    startIndex: 24,
    navigation: {
      mode: 'compass',
      vectorize: function (c) { return c.vector; },
      axes: [[1, 0], [0, 1]],
      momentum: 0.75,
      decay: 0.5,
      temperature: 0.05
    }
  });
  var freshUp = eFresh.navigate('up');

  var eBias = DCL.create({
    cards: cards,
    startIndex: 21, // (-3, 0) so moving right lands near (-1, 0) or (0, 0)
    navigation: {
      mode: 'compass',
      vectorize: function (c) { return c.vector; },
      axes: [[1, 0], [0, 1]],
      momentum: 0.75,
      decay: 0.5,
      temperature: 0.05
    }
  });
  eBias.navigate('right');
  eBias.navigate('right');
  var preUpX = eBias.getState().cur.vector[0];
  var biasedUp = eBias.navigate('up');
  assert(freshUp.card.vector[0] === 0, 'fresh up moves straight vertically');
  assert(biasedUp.card.vector[0] > preUpX && biasedUp.card.vector[1] > 0,
    'accumulated right momentum gently leans a subsequent up move rightward');
});

console.log('\n=== Compass Test 4: orthogonal cohesion preserves off-plane vibe ===');
withRandom(0, function () {
  // Two identical 2D grids separated in dims 2..5: cluster A at [x,y,0,0,0,0], cluster B at [x,y,5,5,5,5]
  var cards = [];
  var id = 0;
  for (var cluster = 0; cluster < 2; cluster++) {
    var off = cluster === 0 ? 0 : 5;
    for (var y = -2; y <= 2; y++) {
      for (var x = -2; x <= 2; x++) {
        cards.push({
          id: id++,
          cluster: cluster,
          vector: [x, y, off, off, off, off]
        });
      }
    }
  }
  var e = DCL.create({
    cards: cards,
    startIndex: 12, // cluster 0, (0, 0)
    navigation: {
      mode: 'compass',
      vectorize: function (c) { return c.vector; },
      axes: [[1, 0, 0, 0, 0, 0], [0, 1, 0, 0, 0, 0]],
      cohesion: 1.5,
      temperature: 0.05
    }
  });

  var stayedInCluster = true;
  var dirs = ['right', 'up', 'left', 'down', 'rightUp'];
  for (var i = 0; i < dirs.length; i++) {
    var r = e.navigate(dirs[i]);
    if (r.card.cluster !== 0) stayedInCluster = false;
  }
  assert(stayedInCluster, 'orthogonal cohesion keeps drift inside the current vibe cluster');
});

console.log('\n=== Compass Test 5: default center normalization preserves user feature weights ===');
(function () {
  // Dim 0 & 1 have range [-10, 10]; Dim 2 is a tiny weighted indicator [0, 0.05]
  var rand = makePrng(42);
  var cards = [];
  for (var i = 0; i < 60; i++) {
    cards.push({
      id: i,
      vector: [
        (rand() - 0.5) * 20,
        (rand() - 0.5) * 10,
        i === 0 ? 0.05 : 0
      ]
    });
  }
  var eCenter = DCL.create({
    cards: cards,
    startIndex: 0,
    navigation: { mode: 'compass', vectorize: function (c) { return c.vector; } }
  });
  var eZscore = DCL.create({
    cards: cards,
    startIndex: 0,
    navigation: { mode: 'compass', normalization: 'zscore', vectorize: function (c) { return c.vector; } }
  });

  var vCenter = eCenter.getVectorData(0).vector;
  var vZscore = eZscore.getVectorData(0).vector;
  assert(Math.abs(vCenter[2]) < 0.1, 'default "center" normalization preserves tiny feature weight (|v[2]|=' + Math.abs(vCenter[2]).toFixed(4) + ')');
  assert(Math.abs(vZscore[2]) > 5, 'opt-in "zscore" scales rare indicator up as expected (|v[2]|=' + Math.abs(vZscore[2]).toFixed(2) + ')');
})();

console.log('\n=== Compass Test 6: distinct 8-slot peekAll() & peek->navigate consistency ===');
withRandom(0.2, function () {
  var cards = makeGridCards();
  var e = DCL.create({
    cards: cards,
    startIndex: 24,
    navigation: {
      mode: 'compass',
      vectorize: function (c) { return c.vector; },
      axes: [[1, 0], [0, 1]]
    }
  });
  DCL.use(e, 'memory');

  var before = JSON.stringify(e.getState());
  var peeks = e.peekAll();
  var after = JSON.stringify(e.getState());
  assert(before === after, 'peekAll() is non-mutating');

  var seen = {};
  var curId = e.getState().cur.id;
  var allValid = true;
  for (var i = 0; i < DCL.DIRS.length; i++) {
    var d = DCL.DIRS[i];
    var p = peeks[d];
    if (!p || !p.card || p.card.id === curId) allValid = false;
    else seen[p.card.id] = true;
  }
  assert(allValid, 'all 8 peekAll() slots are non-null and differ from cur');
  assert(Object.keys(seen).length === 8, 'all 8 surrounding preview slots show distinct cards');

  // Verify idempotency & peek->navigate exact target match
  var peeks2 = e.peekAll();
  assert(peeks.rightUp.card.id === peeks2.rightUp.card.id, 'peekAll() is idempotent');
  var nav = e.navigate('rightUp');
  assert(nav.card.id === peeks.rightUp.card.id, 'navigate() lands on the exact card shown by peekAll()');
});

console.log('\n=== Compass Test 7: memory undo/redo restores momentum, lens & recent ===');
withRandom(0.1, function () {
  var rand = makePrng(7);
  var cards = [];
  for (var i = 0; i < 40; i++) {
    cards.push({ id: i, vector: [rand(), rand(), rand(), rand()] });
  }
  var e = DCL.create({
    cards: cards,
    startIndex: 0,
    navigation: { mode: 'compass', vectorize: function (c) { return c.vector; } }
  });
  DCL.use(e, 'memory');

  var s0 = e.getState();
  var m1 = e.navigate('right');
  var s1 = e.getState();
  e.navigate('up');
  var u1 = e.undo();
  assert(u1.undone === true && u1.card.id === m1.card.id, 'undo returns to previous card');
  assert(JSON.stringify(e.getState().momentum) === JSON.stringify(s1.momentum), 'undo restores exact momentum');
  var u2 = e.undo();
  assert(u2.card.id === s0.cur.id && e.getState().momentum[0] === 0 && e.getState().momentum[1] === 0,
    'full undo restores initial card and zero momentum');
  var r1 = e.redo();
  assert(r1.redone === true && r1.card.id === m1.card.id, 'redo replays forward card');
  assert(JSON.stringify(e.getState().momentum) === JSON.stringify(s1.momentum), 'redo restores momentum');

  // Test autoUndo: false option
  var eNoAuto = DCL.create({
    cards: cards,
    startIndex: 0,
    navigation: { mode: 'compass', vectorize: function (c) { return c.vector; } }
  });
  DCL.use(eNoAuto, 'memory', { autoUndo: false });
  eNoAuto.navigate('right');
  var opp = eNoAuto.navigate('left');
  assert(opp.undone === false, 'memory plugin with autoUndo:false navigates freely in opposite direction');
  assert(eNoAuto.canUndo() && eNoAuto.undo().undone === true, 'explicit undo() still works with autoUndo:false');
});

console.log('\n=== Compass Test 8: lens switching (PCA pairs & custom axes) ===');
(function () {
  var rand = makePrng(99);
  var cards = [];
  for (var i = 0; i < 50; i++) {
    cards.push({
      id: i,
      vector: [rand() * 10, rand() * 6, rand() * 3, rand() * 1.5, rand() * 0.8, rand() * 0.4]
    });
  }
  var e = DCL.create({
    cards: cards,
    startIndex: 0,
    navigation: { mode: 'compass', vectorize: function (c) { return c.vector; } }
  });
  DCL.use(e, 'memory');

  assert(e.getState().lensCount === 3, '6D vectors automatically produce 3 PCA lenses (PC1-2, PC3-4, PC5-6)');
  var p0 = e.peekAll();
  e.navigate('right');
  var curBefore = e.getState().cur.id;
  var switched = e.setLens(1);
  assert(switched.lensIndex === 1 && switched.cur.id === curBefore, 'setLens(1) changes lens while staying on cur');
  assert(switched.momentum[0] === 0 && switched.momentum[1] === 0, 'setLens resets momentum');
  var p1 = e.peekAll();
  assert(p1.right.card.id !== curBefore, 'peekAll() refreshes cleanly after setLens');

  // Custom lens at runtime
  var custom = e.setLens([[1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0]]);
  assert(custom.lensIndex === 3 && custom.lensCount === 4, 'setLens([e1, e2]) registers and activates a custom lens');
  assert(p0.right !== null, 'initial lens produced valid preview');
})();

console.log('\n=== Compass Test 9: filters, search & atomic failure ===');
withRandom(0, function () {
  var cards = [
    { id: 0, name: 'Pikachu', type: 'Electric', vector: [0.1, 0.2, 0.1] },
    { id: 1, name: 'Raichu', type: 'Electric', vector: [0.4, 0.5, 0.2] },
    { id: 2, name: 'Zapdos', type: 'Electric', vector: [0.9, 0.8, 0.5] },
    { id: 3, name: 'Squirtle', type: 'Water', vector: [0.1, 0.1, 0.9] }
  ];
  var e = DCL.create({
    cards: cards,
    startIndex: 0,
    navigation: { mode: 'compass', vectorize: function (c) { return c.vector; } },
    filters: ['type'],
    search: ['name']
  });
  DCL.use(e, 'memory');

  // Filter to single card -> navigate returns null safely
  var solo = e.setFilter('type', 'Water');
  assert(solo !== null && solo.cur.name === 'Squirtle', 'filter to single matching card succeeds');
  assert(e.navigate('up') === null, 'navigating when filter leaves only 1 card returns null');
  assert(e.peekAll().up === null, 'peekAll() returns null slots when filter leaves only 1 card');

  // Filter to >= 2 cards -> never dead ends
  var elec = e.setFilter('type', 'Electric');
  assert(elec !== null && elec.cur.type === 'Electric', 'filter to Electric succeeds');
  var okElec = true;
  for (var i = 0; i < 10; i++) {
    var r = e.navigate('up');
    if (!r || r.card.type !== 'Electric') okElec = false;
  }
  assert(okElec, '10 consecutive moves inside Electric filter stay in-filter and never dead-end');

  // Search clears filter, momentum & history
  var jumped = e.jumpTo({ name: 'squirtle' });
  assert(jumped !== null && jumped.cur.name === 'Squirtle', 'jumpTo finds card case-insensitively');
  assert(Object.keys(jumped.filterMap).length === 0 && jumped.momentum[0] === 0 && !e.canUndo(),
    'jumpTo clears filter, momentum, and memory history');

  // Atomic failures
  var snap = JSON.stringify(e.getState());
  assert(e.setFilter('type', 'Ghost') === null && JSON.stringify(e.getState()) === snap,
    'empty filter fails atomically');
  assert(e.jumpTo({ name: 'Mewtwo' }) === null && JSON.stringify(e.getState()) === snap,
    'missing search fails atomically');
});

console.log('\n=== Compass Test 10: degenerate data (2 cards, duplicates, low-rank, high-dim CLIP) ===');
(function () {
  // 10a: 2-card minimum dataset
  var tiny = DCL.create({
    cards: [{ id: 'a', vector: [0, 0] }, { id: 'b', vector: [1, 1] }],
    startIndex: 0,
    navigation: { mode: 'compass', vectorize: function (c) { return c.vector; } }
  });
  DCL.use(tiny, 'memory');
  var tp = tiny.peekAll();
  assert(tp.right && tp.right.card.id === 'b' && tp.up && tp.up.card.id === 'b',
    '2-card dataset fills all peekAll slots cleanly without null');
  assert(tiny.navigate('right').card.id === 'b', '2-card dataset navigates cleanly');

  // 10b: Duplicate vectors (like many 60 HP Basic Pokémon cards)
  var dupCards = [];
  for (var i = 0; i < 30; i++) dupCards.push({ id: i, vector: [0.2, 0.2, 0.2] });
  dupCards.push({ id: 30, vector: [0.6, 0.2, 0.2] });
  dupCards.push({ id: 31, vector: [0.2, 0.6, 0.2] });
  var dupEng = DCL.create({
    cards: dupCards,
    startIndex: 0,
    navigation: {
      mode: 'compass',
      vectorize: function (c) { return c.vector; },
      axes: [[1, 0, 0], [0, 1, 0]],
      temperature: 0.05
    }
  });
  withRandom(0, function () {
    var r = dupEng.navigate('right');
    assert(r !== null && r.card.id === 30, 'breaks out of 30-card identical-vector cluster when moving right');
  });

  // 10c: All-identical zero-variance vectors (rank 0)
  var allSame = [];
  for (var i = 0; i < 10; i++) allSame.push({ id: i, vector: [1, 1, 1] });
  var sameEng = DCL.create({
    cards: allSame,
    startIndex: 0,
    navigation: { mode: 'compass', vectorize: function (c) { return c.vector; } }
  });
  var sameMove = sameEng.navigate('up');
  assert(sameMove !== null && sameMove.card.id !== 0, 'rank-0 all-identical dataset still navigates without NaN or null');

  // 10d: High-dimensional CLIP-like unit embeddings (n=300, D=256)
  var rand = makePrng(2026);
  var clipCards = [];
  for (var i = 0; i < 300; i++) {
    var v = [];
    var norm = 0;
    for (var d = 0; d < 256; d++) {
      var x = rand() - 0.5;
      v.push(x);
      norm += x * x;
    }
    norm = Math.sqrt(norm);
    for (var d = 0; d < 256; d++) v[d] /= norm;
    clipCards.push({ id: i, vector: v });
  }
  var t0 = Date.now();
  var clipEng = DCL.create({
    cards: clipCards,
    startIndex: 0,
    navigation: { mode: 'compass', vectorize: function (c) { return c.vector; } }
  });
  DCL.use(clipEng, 'memory');
  var initMs = Date.now() - t0;
  var t1 = Date.now();
  var clipPeeks = clipEng.peekAll();
  var clipMove = clipEng.navigate('rightUp');
  var stepMs = Date.now() - t1;
  assert(clipMove !== null && Object.keys(clipPeeks).length === 8,
    '256D CLIP-like embeddings initialize & navigate cleanly (init=' + initMs + 'ms, peekAll+nav=' + stepMs + 'ms)');
})();

console.log('\n=== Compass Test 11: deterministic PCA & input validation ===');
(function () {
  var rand = makePrng(123);
  var cards = [];
  for (var i = 0; i < 30; i++) cards.push({ id: i, vector: [rand(), rand(), rand(), rand()] });
  var a = DCL.create({ cards: cards, startIndex: 0, navigation: { mode: 'compass', vectorize: function (c) { return c.vector; } } });
  var b = DCL.create({ cards: cards, startIndex: 0, navigation: { mode: 'compass', vectorize: function (c) { return c.vector; } } });
  var deterministic = cards.every(function (c) {
    return JSON.stringify(a.getVectorData(c).coordinates) === JSON.stringify(b.getVectorData(c).coordinates);
  });
  assert(deterministic, 'matrix-free PCA produces deterministic coordinates');

  function throws(fn) {
    try { fn(); return false; } catch (err) { return true; }
  }
  assert(throws(function () {
    DCL.create({ cards: cards, navigation: { mode: 'compass' } });
  }), 'rejects missing vectorize');
  assert(throws(function () {
    DCL.create({ cards: [{ id: 0, v: [1] }, { id: 1, v: [2] }], navigation: { mode: 'compass', vectorize: function (c) { return c.v; } } });
  }), 'rejects vector length < 2');
  assert(throws(function () {
    DCL.create({ cards: cards, navigation: { mode: 'compass', vectorize: function (c) { return c.vector; }, momentum: 1 } });
  }), 'rejects momentum >= 1');
  assert(throws(function () {
    DCL.create({ cards: cards, navigation: { mode: 'compass', vectorize: function (c) { return c.vector; }, axes: [[1, 0, 0, 0], [2, 0, 0, 0]] } });
  }), 'rejects collinear custom axes');
  assert(throws(function () {
    a.setLens(99);
  }), 'rejects out-of-range lensIndex');
  assert(throws(function () {
    a.navigate('bogus');
  }), 'rejects unknown direction');
})();

console.log('\n=== Compass Test 12: peek cache preservation across undo/redo (autoUndo true & false) ===');
(function () {
  var rand = makePrng(31415);
  var cards = [];
  for (var i = 0; i < 80; i++) {
    cards.push({ id: i, vector: [rand(), rand(), rand(), rand()] });
  }

  // Case A: autoUndo: true (default) — test A -> B -> undo -> A -> navigate(other) & redo -> B -> navigate(other)
  var e = DCL.create({
    cards: cards,
    startIndex: 0,
    navigation: { mode: 'compass', vectorize: function (c) { return c.vector; }, temperature: 0.6 }
  });
  DCL.use(e, 'memory');

  var peekA0 = e.peekAll();
  // Mutate returned peekAll object to ensure cache isolation
  peekA0.up.type = 'MUTATED';
  var peekA0Fresh = e.peekAll();
  assert(peekA0Fresh.up.type === 'navigate', 'mutating peekAll() output does not pollute internal cache');

  var resB = e.navigate('right');
  assert(resB.card.id === peekA0Fresh.right.card.id, 'A->B lands on previewed card');
  var peekB0 = e.peekAll();

  // Undo to A (via opposite direction 'left')
  var backA = e.navigate('left');
  assert(backA.undone === true && backA.card.id === 0, 'undo returns to A');
  var peekA1 = e.peekAll();
  var allSameA = DCL.DIRS.every(function (d) { return peekA1[d].card.id === peekA0Fresh[d].card.id; });
  assert(allSameA, 'after undo to A, all 8 compass preview cards are preserved identically');
  assert(peekA1.right.type === 'redo', 'undone direction right has type redo at A');

  // Redo to B (via 'right')
  var backB = e.navigate('right');
  assert(backB.redone === true && backB.card.id === resB.card.id, 'redo returns to B');
  var peekB1 = e.peekAll();
  var allSameB = DCL.DIRS.every(function (d) { return peekB1[d].card.id === peekB0[d].card.id; });
  assert(allSameB, 'after redo to B, all 8 compass preview cards are preserved identically');
  assert(peekB1.left.type === 'undo', 'after redo to B, opposite direction left has type undo');

  // Multi-step A -> B -> C -> undo -> undo -> redo -> branch to new direction (with different RNG!)
  var resC = e.navigate('up');
  assert(resC.card.id === peekB1.up.card.id, 'B->C lands on previewed card');
  e.peekAll();
  e.undo(); // back to B
  e.undo(); // back to A
  var peekA2 = e.peekAll();
  assert(DCL.DIRS.every(function (d) { return peekA2[d].card.id === peekA0Fresh[d].card.id; }),
    'multi-step undo back to A still preserves all 8 original preview cards');
  e.redo(); // back to B (C remains on redoStack)
  var peekB2 = e.peekAll();
  assert(peekB2.up.type === 'redo' && peekB2.up.card.id === resC.card.id,
    'redo back to B keeps C as redo target');
  var expectedBranchId = peekB2.rightDown.card.id;
  // Force Math.random to an extreme value to prove peekCache targetId is truly used (not re-sampled)
  withRandom(0.999999, function () {
    var branch = e.navigate('rightDown');
    assert(branch.card.id === expectedBranchId,
      'branching to rightDown after undo/redo lands 100% on peekAll card despite extreme RNG');
  });

  // Case B: autoUndo: false — undo/redo still restores all 8 cards & peekCache IDs
  var eNoAuto = DCL.create({
    cards: cards,
    startIndex: 0,
    navigation: { mode: 'compass', vectorize: function (c) { return c.vector; }, temperature: 0.6 }
  });
  DCL.use(eNoAuto, 'memory', { autoUndo: false });
  var naPeekA = eNoAuto.peekAll();
  var naB = eNoAuto.navigate('right');
  var naPeekB = eNoAuto.peekAll();
  eNoAuto.undo();
  var naPeekA_after = eNoAuto.peekAll();
  assert(DCL.DIRS.every(function (d) {
    return naPeekA_after[d].card.id === naPeekA[d].card.id && naPeekA_after[d].type === 'navigate';
  }), 'autoUndo:false restores all 8 cards as navigate after undo');
  withRandom(0.999999, function () {
    var moved = eNoAuto.navigate('leftUp');
    assert(moved.card.id === naPeekA_after.leftUp.card.id,
      'autoUndo:false navigates to exact restored preview card after undo');
  });
  eNoAuto.undo(); // back to A
  var backToB = eNoAuto.navigate('right');
  assert(backToB.card.id === naB.card.id,
    'autoUndo:false preserves original right preview card B as forward target after undo');

  // Case C: setLens after undo invalidates restored preview cache cleanly
  eNoAuto.setLens(1);
  assert(eNoAuto.getState().lensIndex === 1, 'setLens after undo updates lensIndex');
  assert(eNoAuto.peekAll().up.card.id !== eNoAuto.getState().cur.id,
    'peekAll rebuilds cleanly after setLens');
  assert(naPeekB.up !== null, 'precondition: B had valid previews');
})();

console.log('\n' + '='.repeat(50));
console.log('Results: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exit(1);
console.log('All compass navigation tests passed!');
