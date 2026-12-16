/**
 * MCN v1.0.0 — Unified Verification Suite (2D Momentum Compass + Memory Plugin)
 * Run with: node test.js
 */
var MCN = require('./public/mcn.js');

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

function makePrng(seed) {
  var s = seed >>> 0;
  return function () {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

// 7x7 regular 2D grid centered at (0, 0), center id = 24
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

console.log('\n=== Test 1: Public API & option styles (top-level, default vectorize, navigation wrapper) ===');
(function () {
  var cards = makeGridCards();
  assert(Array.isArray(MCN.DIRS) && MCN.DIRS.length === 8, 'MCN.DIRS exposes 8 canonical directions');
  assert(typeof MCN.create === 'function' && typeof MCN.use === 'function' && typeof MCN.register === 'function',
    'MCN exports create, use, register');
  assert(MCN.generateCards === undefined && MCN.getPool === undefined && MCN.getAllMatch === undefined,
    'legacy classic exports are removed in v1.0.0');

  // Default vectorize reads card.vector automatically
  var e1 = MCN.create({ cards: cards, startIndex: 24 });
  assert(e1.getState().cur.id === 24, 'default vectorize reads card.vector with zero boilerplate');
  assert(e1._setState === undefined, 'internal _setState is not exposed on public engine');

  // Nested navigation: { mode: "compass", ... } remains supported
  var e2 = MCN.create({
    cards: cards,
    startIndex: 24,
    navigation: {
      mode: 'compass',
      vectorize: function (c) { return c.vector; },
      momentum: 0.3
    }
  });
  assert(e2.navigate('right') !== null, 'nested navigation: { mode: "compass" } options work cleanly');

  // Idempotent plugin installation
  MCN.use(e1, 'memory');
  var navFn = e1.navigate;
  MCN.use(e1, 'memory');
  assert(e1.navigate === navFn, 'MCN.use(engine, "memory") is idempotent');
})();

console.log('\n=== Test 2: True 2D compass geometry (8 directions) ===');
withRandom(0, function () {
  var cards = makeGridCards();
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
  for (var i = 0; i < MCN.DIRS.length; i++) {
    var dir = MCN.DIRS[i];
    var e = MCN.create({
      cards: cards,
      startIndex: 24,
      axes: [[1, 0], [0, 1]],
      momentum: 0,
      temperature: 0.05
    });
    var r = e.navigate(dir);
    var v = r.card.vector;
    var exp = expectedSign[dir];
    var okX = exp[0] === 0 ? v[0] === 0 : Math.sign(v[0]) === exp[0];
    var okY = exp[1] === 0 ? v[1] === 0 : Math.sign(v[1]) === exp[1];
    if (!okX || !okY) allAligned = false;
  }
  assert(allAligned, 'all 8 directions move into true 2D geometric sectors (diagonals blend x & y)');

  var e0 = MCN.create({ cards: cards, startIndex: 24, axes: [[1, 0], [0, 1]] });
  var vd = e0.getVectorData();
  assert(vd !== null && vd.coordinates.length === 2 && vd.lensIndex === 0 && vd.lensCount === 1,
    'getVectorData() defaults to state.cur and returns 2D lens coordinates');
});

console.log('\n=== Test 3: Zero dead ends & ridge surfing at extreme boundary ===');
withRandom(0, function () {
  var cards = makeGridCards();
  var e = MCN.create({
    cards: cards,
    startIndex: 48, // top-right corner (3, 3)
    axes: [[1, 0], [0, 1]],
    temperature: 0.25,
    recentSize: 6
  });

  var visited = {};
  var noNulls = true;
  var stayedHigh = true;
  for (var step = 0; step < 25; step++) {
    var r = e.navigate('up');
    if (!r) { noNulls = false; break; }
    visited[r.card.id] = true;
    if (r.card.vector[1] < 1) stayedHigh = false;
  }
  assert(noNulls, '25 consecutive "up" moves from top corner NEVER return null');
  assert(stayedHigh, 'pressing "up" at boundary surfs the upper ridge (y >= 1)');
  assert(Object.keys(visited).length >= 5, 'recency cooldown prevents 2-card ping-pong (' + Object.keys(visited).length + ' unique cards)');
});

console.log('\n=== Test 4: EMA momentum accumulation, bending & bounded reversal ===');
withRandom(0, function () {
  var cards = makeGridCards();
  var e = MCN.create({
    cards: cards,
    startIndex: 24,
    axes: [[1, 0], [0, 1]],
    momentum: 0.6,
    decay: 0.5,
    temperature: 0.05
  });

  var r1 = e.navigate('right');
  assert(r1.momentum[0] > 0 && Math.abs(r1.momentum[1]) < 1e-12, 'moving right builds positive x momentum');
  var r2 = e.navigate('right');
  assert(r2.momentum[0] > r1.momentum[0] && r2.momentum[0] < 1, 'repeated right strengthens momentum while staying < 1');

  var beforeX = e.getState().cur.vector[0];
  var back = e.navigate('left');
  assert(back.card.vector[0] < beforeX, 'bounded momentum never overrides an explicit opposite-direction click');

  var eFresh = MCN.create({
    cards: cards,
    startIndex: 24,
    axes: [[1, 0], [0, 1]],
    momentum: 0.75,
    decay: 0.5,
    temperature: 0.05
  });
  var freshUp = eFresh.navigate('up');

  var eBias = MCN.create({
    cards: cards,
    startIndex: 21,
    axes: [[1, 0], [0, 1]],
    momentum: 0.75,
    decay: 0.5,
    temperature: 0.05
  });
  eBias.navigate('right');
  eBias.navigate('right');
  var preUpX = eBias.getState().cur.vector[0];
  var biasedUp = eBias.navigate('up');
  assert(freshUp.card.vector[0] === 0, 'fresh up moves straight vertically');
  assert(biasedUp.card.vector[0] > preUpX && biasedUp.card.vector[1] > 0,
    'accumulated right momentum gently leans a subsequent up move rightward');
});

console.log('\n=== Test 5: Orthogonal cohesion preserves off-plane vibe ===');
withRandom(0, function () {
  var cards = [];
  var id = 0;
  for (var cluster = 0; cluster < 2; cluster++) {
    var off = cluster === 0 ? 0 : 5;
    for (var y = -2; y <= 2; y++) {
      for (var x = -2; x <= 2; x++) {
        cards.push({ id: id++, cluster: cluster, vector: [x, y, off, off, off, off] });
      }
    }
  }
  var e = MCN.create({
    cards: cards,
    startIndex: 12,
    axes: [[1, 0, 0, 0, 0, 0], [0, 1, 0, 0, 0, 0]],
    cohesion: 1.5,
    temperature: 0.05
  });
  var stayed = ['right', 'up', 'left', 'down', 'rightUp'].every(function (d) {
    return e.navigate(d).card.cluster === 0;
  });
  assert(stayed, 'orthogonal cohesion keeps drift inside the current vibe cluster');
});

console.log('\n=== Test 6: Default center normalization preserves custom feature weights ===');
(function () {
  var rand = makePrng(42);
  var cards = [];
  for (var i = 0; i < 60; i++) {
    cards.push({ id: i, vector: [(rand() - 0.5) * 20, (rand() - 0.5) * 10, i === 0 ? 0.05 : 0] });
  }
  var eCenter = MCN.create({ cards: cards, startIndex: 0 });
  var eZscore = MCN.create({ cards: cards, startIndex: 0, normalization: 'zscore' });
  var eNone   = MCN.create({ cards: cards, startIndex: 0, normalization: 'none' });

  assert(Math.abs(eCenter.getVectorData(0).vector[2]) < 0.1, 'default "center" preserves tiny feature weight');
  assert(Math.abs(eZscore.getVectorData(0).vector[2]) > 5, 'opt-in "zscore" scales rare indicator up');
  assert(eNone.getVectorData(0).vector[2] === 0.05, '"none" leaves raw vector untouched');
})();

console.log('\n=== Test 7: Distinct 8-slot peekAll() & peek->navigate consistency ===');
withRandom(0.2, function () {
  var cards = makeGridCards();
  var e = MCN.create({ cards: cards, startIndex: 24, axes: [[1, 0], [0, 1]] });
  MCN.use(e, 'memory');

  var before = JSON.stringify(e.getState());
  var peeks = e.peekAll();
  var after = JSON.stringify(e.getState());
  assert(before === after, 'peekAll() is non-mutating');

  var seen = {};
  var curId = e.getState().cur.id;
  var allValid = true;
  for (var i = 0; i < MCN.DIRS.length; i++) {
    var d = MCN.DIRS[i];
    var p = peeks[d];
    if (!p || !p.card || p.card.id === curId) allValid = false;
    else seen[p.card.id] = true;
  }
  assert(allValid, 'all 8 peekAll() slots are non-null and differ from cur');
  assert(Object.keys(seen).length === 8, 'all 8 surrounding preview slots show distinct cards');

  var peeks2 = e.peekAll();
  assert(peeks.rightUp.card.id === peeks2.rightUp.card.id, 'peekAll() is idempotent');
  var nav = e.navigate('rightUp');
  assert(nav.card.id === peeks.rightUp.card.id, 'navigate() lands on the exact card shown by peekAll()');
});

console.log('\n=== Test 8: Memory undo/redo, peek cache preservation, overflow & autoUndo ===');
(function () {
  var rand = makePrng(31415);
  var cards = [];
  for (var i = 0; i < 80; i++) {
    cards.push({ id: i, vector: [rand(), rand(), rand(), rand()] });
  }

  // 8a: Full state + peek cache preservation with autoUndo: true
  var e = MCN.create({ cards: cards, startIndex: 0, temperature: 0.6 });
  MCN.use(e, 'memory');

  var s0 = e.getState();
  var peekA0 = e.peekAll();
  peekA0.up.type = 'MUTATED';
  var peekA0Fresh = e.peekAll();
  assert(peekA0Fresh.up.type === 'navigate', 'mutating peekAll() output does not pollute internal cache');

  var resB = e.navigate('right');
  var sB = e.getState();
  assert(resB.card.id === peekA0Fresh.right.card.id, 'A->B lands on previewed card');
  var peekB0 = e.peekAll();

  var backA = e.navigate('left');
  assert(backA.undone === true && backA.card.id === s0.cur.id, 'opposite direction triggers undo back to A');
  assert(e.getState().momentum[0] === 0 && e.getState().momentum[1] === 0, 'undo restores initial zero momentum');
  var peekA1 = e.peekAll();
  assert(MCN.DIRS.every(function (d) { return peekA1[d].card.id === peekA0Fresh[d].card.id; }),
    'after undo to A, all 8 preview cards match pre-leave A identically');
  assert(peekA1.right.type === 'redo', 'undone direction right has type redo');

  var backB = e.navigate('right');
  assert(backB.redone === true && backB.card.id === resB.card.id, 'redo returns to B');
  assert(JSON.stringify(e.getState().momentum) === JSON.stringify(sB.momentum), 'redo restores exact momentum');
  var peekB1 = e.peekAll();
  assert(MCN.DIRS.every(function (d) { return peekB1[d].card.id === peekB0[d].card.id; }),
    'after redo to B, all 8 preview cards match pre-undo B identically');
  assert(peekB1.left.type === 'undo', 'after redo to B, opposite direction left has type undo');

  // Multi-step A -> B -> C -> undo -> undo -> redo -> branch to new direction
  var resC = e.navigate('up');
  assert(resC.card.id === peekB1.up.card.id, 'B->C lands on previewed card');
  e.peekAll();
  e.undo();
  e.undo();
  assert(MCN.DIRS.every(function (d) { return e.peekAll()[d].card.id === peekA0Fresh[d].card.id; }),
    'multi-step undo back to A still preserves all 8 original preview cards');
  e.redo();
  var peekB2 = e.peekAll();
  assert(peekB2.up.type === 'redo' && peekB2.up.card.id === resC.card.id,
    'redo back to B keeps C as redo target');
  var expectedBranchId = peekB2.rightDown.card.id;
  withRandom(0.999999, function () {
    var branch = e.navigate('rightDown');
    assert(branch.card.id === expectedBranchId,
      'branching after undo/redo lands 100% on restored peekAll card despite extreme RNG');
  });

  // 8b: Unpeeked node restores cleanly and rebuilds on next peekAll
  var eUnpeeked = MCN.create({ cards: cards, startIndex: 0 });
  MCN.use(eUnpeeked, 'memory');
  eUnpeeked.navigate('right');
  eUnpeeked.undo();
  assert(eUnpeeked.peekAll().right.type === 'redo' && eUnpeeked.peekAll().up.type === 'navigate',
    'unpeeked node rebuilds peekAll cleanly after undo');

  // 8c: autoUndo: false
  var eNoAuto = MCN.create({ cards: cards, startIndex: 0, temperature: 0.6 });
  MCN.use(eNoAuto, 'memory', { autoUndo: false });
  var naPeekA = eNoAuto.peekAll();
  var naB = eNoAuto.navigate('right');
  var opp = eNoAuto.navigate('left');
  assert(opp.undone === false, 'autoUndo:false navigates freely in opposite direction');
  eNoAuto.undo();
  eNoAuto.undo(); // back to A
  var naPeekA2 = eNoAuto.peekAll();
  assert(MCN.DIRS.every(function (d) {
    return naPeekA2[d].card.id === naPeekA[d].card.id && naPeekA2[d].type === 'navigate';
  }), 'autoUndo:false restores all 8 preview cards as navigate after undo');
  withRandom(0.999999, function () {
    var moved = eNoAuto.navigate('leftUp');
    assert(moved.card.id === naPeekA2.leftUp.card.id, 'autoUndo:false lands on restored preview card');
  });
  eNoAuto.undo();
  assert(eNoAuto.navigate('right').card.id === naB.card.id, 'autoUndo:false keeps original right card B after undo');

  // 8d: Stack overflow (maxSize = 50) keeps undoStack & dirStack synced
  var eOver = MCN.create({ cards: cards, startIndex: 0 });
  MCN.use(eOver, 'memory');
  for (var step = 0; step < 65; step++) eOver.navigate('right');
  var undoCount = 0;
  while (eOver.canUndo()) {
    eOver.undo();
    undoCount++;
  }
  assert(undoCount === 50 && !eOver.canUndo(), 'undo stack caps cleanly at 50 entries');
  assert(eOver.redo().redone === true, 'redo works cleanly after unwinding from overflow');
})();

console.log('\n=== Test 9: Lens switching (PCA pairs & custom axes) ===');
(function () {
  var rand = makePrng(99);
  var cards = [];
  for (var i = 0; i < 50; i++) {
    cards.push({
      id: i,
      vector: [rand() * 10, rand() * 6, rand() * 3, rand() * 1.5, rand() * 0.8, rand() * 0.4]
    });
  }
  var e = MCN.create({ cards: cards, startIndex: 0 });
  MCN.use(e, 'memory');

  assert(e.getState().lensCount === 3, '6D vectors automatically produce 3 PCA lenses (PC1-2, PC3-4, PC5-6)');
  e.peekAll();
  e.navigate('right');
  var curBefore = e.getState().cur.id;
  var switched = e.setLens(1);
  assert(switched.lensIndex === 1 && switched.cur.id === curBefore, 'setLens(1) changes lens while staying on cur');
  assert(switched.momentum[0] === 0 && switched.momentum[1] === 0, 'setLens resets momentum');
  assert(e.peekAll().right.card.id !== curBefore, 'peekAll refreshes cleanly after setLens');

  var custom = e.setLens([[1, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0]]);
  assert(custom.lensIndex === 3 && custom.lensCount === 4, 'setLens([e1, e2]) registers and activates a custom lens');
})();

console.log('\n=== Test 10: Filters, search & atomic failure ===');
withRandom(0, function () {
  var cards = [
    { id: 0, name: 'Pikachu', type: 'Electric', vector: [0.1, 0.2, 0.1] },
    { id: 1, name: 'Raichu', type: 'Electric', vector: [0.4, 0.5, 0.2] },
    { id: 2, name: 'Zapdos', type: 'Electric', vector: [0.9, 0.8, 0.5] },
    { id: 3, name: 'Squirtle', type: 'Water', vector: [0.1, 0.1, 0.9] }
  ];
  var e = MCN.create({ cards: cards, startIndex: 0, filters: ['type'], search: ['name'] });
  MCN.use(e, 'memory');

  var solo = e.setFilter('type', 'Water');
  assert(solo !== null && solo.cur.name === 'Squirtle', 'filter to single matching card succeeds');
  assert(e.navigate('up') === null, 'navigating when filter leaves only 1 card returns null');
  assert(e.peekAll().up === null, 'peekAll returns null slots when filter leaves only 1 card');

  var elec = e.setFilter('type', 'Electric');
  assert(elec !== null && elec.cur.type === 'Electric', 'filter to Electric succeeds');
  var okElec = true;
  for (var i = 0; i < 10; i++) {
    var r = e.navigate('up');
    if (!r || r.card.type !== 'Electric') okElec = false;
  }
  assert(okElec, '10 consecutive moves inside Electric filter stay in-filter and never dead-end');

  var jumped = e.jumpTo({ name: 'squirtle' });
  assert(jumped !== null && jumped.cur.name === 'Squirtle', 'jumpTo finds card case-insensitively');
  assert(Object.keys(jumped.filterMap).length === 0 && jumped.momentum[0] === 0 && !e.canUndo(),
    'jumpTo clears filter, momentum, and memory history');

  var snap = JSON.stringify(e.getState());
  assert(e.setFilter('type', 'Ghost') === null && JSON.stringify(e.getState()) === snap, 'empty filter fails atomically');
  assert(e.jumpTo({ name: 'Mewtwo' }) === null && JSON.stringify(e.getState()) === snap, 'missing search fails atomically');

  e.setFilter('type', 'Electric');
  var cleared = e.clearFilter();
  assert(Object.keys(cleared.filterMap).length === 0 && cleared.allMatches.length === 4, 'clearFilter restores full pool');
});

console.log('\n=== Test 11: Degenerate data (2 cards, duplicates, rank-0, 256D CLIP embeddings) ===');
(function () {
  var tiny = MCN.create({
    cards: [{ id: 'a', vector: [0, 0] }, { id: 'b', vector: [1, 1] }],
    startIndex: 0
  });
  MCN.use(tiny, 'memory');
  var tp = tiny.peekAll();
  assert(tp.right && tp.right.card.id === 'b' && tp.up && tp.up.card.id === 'b',
    '2-card dataset fills all peekAll slots cleanly without null');
  assert(tiny.navigate('right').card.id === 'b', '2-card dataset navigates cleanly');

  var dupCards = [];
  for (var i = 0; i < 30; i++) dupCards.push({ id: i, vector: [0.2, 0.2, 0.2] });
  dupCards.push({ id: 30, vector: [0.6, 0.2, 0.2] });
  dupCards.push({ id: 31, vector: [0.2, 0.6, 0.2] });
  var dupEng = MCN.create({ cards: dupCards, startIndex: 0, axes: [[1, 0, 0], [0, 1, 0]], temperature: 0.05 });
  withRandom(0, function () {
    assert(dupEng.navigate('right').card.id === 30, 'breaks out of 30-card identical-vector cluster');
  });

  var allSame = [];
  for (var i = 0; i < 10; i++) allSame.push({ id: i, vector: [1, 1, 1] });
  var sameEng = MCN.create({ cards: allSame, startIndex: 0 });
  var sameMove = sameEng.navigate('up');
  assert(sameMove !== null && sameMove.card.id !== 0, 'rank-0 all-identical dataset still navigates without NaN or null');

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
  var clipEng = MCN.create({ cards: clipCards, startIndex: 0 });
  MCN.use(clipEng, 'memory');
  var initMs = Date.now() - t0;
  var t1 = Date.now();
  var clipPeeks = clipEng.peekAll();
  var clipMove = clipEng.navigate('rightUp');
  var stepMs = Date.now() - t1;
  assert(clipMove !== null && Object.keys(clipPeeks).length === 8,
    '256D CLIP-like embeddings initialize & navigate cleanly (init=' + initMs + 'ms, peekAll+nav=' + stepMs + 'ms)');
})();

console.log('\n=== Test 12: Deterministic PCA & strict input validation ===');
(function () {
  var rand = makePrng(123);
  var cards = [];
  for (var i = 0; i < 30; i++) cards.push({ id: i, vector: [rand(), rand(), rand(), rand()] });
  var a = MCN.create({ cards: cards, startIndex: 0 });
  var b = MCN.create({ cards: cards, startIndex: 0 });
  var deterministic = cards.every(function (c) {
    return JSON.stringify(a.getVectorData(c).coordinates) === JSON.stringify(b.getVectorData(c).coordinates);
  });
  assert(deterministic, 'PCA produces deterministic coordinates');

  function throws(fn) {
    try { fn(); return false; } catch (err) { return true; }
  }
  assert(throws(function () { MCN.create(); }), 'rejects missing opts');
  assert(throws(function () { MCN.create({ cards: [{ id: 0, vector: [1, 2] }] }); }), 'rejects cards.length < 2');
  assert(throws(function () { MCN.create({ cards: [{ id: 0, vector: [1, 2] }, { id: 0, vector: [3, 4] }] }); }), 'rejects duplicate card ids');
  assert(throws(function () { MCN.create({ cards: [{ id: 0 }, { id: 1 }] }); }), 'rejects missing card.vector when no vectorize provided');
  assert(throws(function () { MCN.create({ cards: [{ id: 0, vector: [1] }, { id: 1, vector: [2] }] }); }), 'rejects vector length < 2');
  assert(throws(function () { MCN.create({ cards: [{ id: 0, vector: [1, NaN] }, { id: 1, vector: [2, 3] }] }); }), 'rejects non-finite vector values');
  assert(throws(function () { MCN.create({ cards: cards, navigation: { mode: 'classic' } }); }), 'rejects removed classic mode');
  assert(throws(function () { MCN.create({ cards: cards, navigation: { mode: 'vector' } }); }), 'rejects removed vector mode');
  assert(throws(function () { MCN.create({ cards: cards, momentum: 1 }); }), 'rejects momentum >= 1');
  assert(throws(function () { MCN.create({ cards: cards, axes: [[1, 0, 0, 0], [2, 0, 0, 0]] }); }), 'rejects collinear custom axes');
  assert(throws(function () { a.setLens(99); }), 'rejects out-of-range lensIndex');
  assert(throws(function () { a.navigate('bogus'); }), 'rejects unknown direction');
  assert(throws(function () { a.navigate('__proto__'); }), 'rejects __proto__ direction');
})();

console.log('\n' + '='.repeat(50));
console.log('Results: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exit(1);
console.log('All v1.0.0 tests passed!');
