/**
 * Verification script for vector similarity navigation.
 * Run with: node test-vector.js
 */
var DCL = require('./public/dcl.js');

var passed = 0;
var failed = 0;

function assert(cond, msg) {
  if (cond) { passed++; console.log('  ✅ ' + msg); }
  else { failed++; console.log('  ❌ ' + msg); }
}

function makeCards() {
  return [
    { id: 0, name: 'Pikachu', type: 'Electric', vector: [0, 0, 0, 0] },
    { id: 1, name: 'Raichu', type: 'Electric', vector: [1, 0, 0, 0] },
    { id: 2, name: 'Zapdos', type: 'Electric', vector: [2, 0, 0, 0] },
    { id: 3, name: 'Zekrom', type: 'Dragon', vector: [3, 0, 0, 0] },
    { id: 4, name: 'Plusle', type: 'Electric', vector: [1, 1, 0, 0] },
    { id: 5, name: 'Minun', type: 'Electric', vector: [1, 2, 0, 0] },
    { id: 6, name: 'Squirtle', type: 'Water', vector: [0, 0, 1, 0] },
    { id: 7, name: 'Charmander', type: 'Fire', vector: [0, 0, 0, 1] }
  ];
}

function createVectorEngine(extra) {
  var opts = {
    cards: makeCards(),
    startIndex: 0,
    navigation: {
      mode: 'vector',
      vectorize: function (card) { return card.vector; },
      axes: [
        [1, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1]
      ],
      nearestK: 2,
      maxNeighbors: 7,
      selection: { strategy: 'uniform' }
    },
    filters: ['type'],
    search: ['name']
  };
  if (extra) {
    for (var key in extra) opts[key] = extra[key];
  }
  return DCL.create(opts);
}

function withRandom(value, fn) {
  var original = Math.random;
  Math.random = function () { return value; };
  try { fn(); } finally { Math.random = original; }
}

console.log('\n=== Vector Test 1: forward movement and destination threshold ===');
withRandom(0, function () {
  var e = createVectorEngine();
  var before = e.getVectorData(0).coordinates[0];
  var result = e.navigate('up');
  var after = e.getVectorData(result.card).coordinates[0];
  assert(result !== null, 'positive navigation succeeds');
  assert(after > before, 'up moves to a strictly larger axis-0 coordinate');
  assert(result.lockMap.axis0.threshold === after, 'threshold is updated to the destination coordinate');
  assert(result.lockMap.axis0.polarity === 'positive', 'positive polarity is stored');
  assert(result.lockOrder[0] === 'axis0', 'lock order stores the canonical axis key');
});

console.log('\n=== Vector Test 2: other-axis movement preserves prior threshold ===');
withRandom(0, function () {
  var e = createVectorEngine();
  e.navigate('up');
  var threshold = e.getState().lockMap.axis0.threshold;
  var result = e.navigate('rightUp');
  assert(result !== null, 'second-axis navigation succeeds');
  assert(result.lockMap.axis0.threshold === threshold, 'axis-0 threshold stays frozen');
  assert(result.lockMap.axis1.threshold === e.getVectorData(result.card).coordinates[1],
    'axis-1 threshold uses its destination');
  assert(result.lockOrder.join(',') === 'axis0,axis1', 'locks accumulate by axis');
});

console.log('\n=== Vector Test 3: opposite direction overwrites the same axis ===');
withRandom(0, function () {
  var e = createVectorEngine();
  var up = e.navigate('up');
  var upCoordinate = e.getVectorData(up.card).coordinates[0];
  var down = e.navigate('down');
  var downCoordinate = e.getVectorData(down.card).coordinates[0];
  assert(downCoordinate < upCoordinate, 'down moves to a strictly smaller coordinate');
  assert(Object.keys(down.lockMap).length === 1, 'opposite movement does not create a second lock');
  assert(down.lockMap.axis0.polarity === 'negative', 'the shared axis polarity is overwritten');
  assert(down.lockMap.axis0.threshold === downCoordinate, 'negative threshold uses the destination');
});

console.log('\n=== Vector Test 4: an extreme is a no-op ===');
withRandom(0, function () {
  var e = createVectorEngine({ startIndex: 3 });
  var before = JSON.stringify(e.getState());
  var result = e.navigate('up');
  var after = JSON.stringify(e.getState());
  assert(result === null, 'moving beyond the maximum returns null');
  assert(after === before, 'extreme navigation does not mutate state');
});

console.log('\n=== Vector Test 5: memory and peek integration ===');
withRandom(0, function () {
  var e = createVectorEngine();
  DCL.use(e, 'memory');
  var before = JSON.stringify(e.getState());
  var peek = e.peek('up');
  var afterPeek = JSON.stringify(e.getState());
  var move = e.navigate('up');
  assert(peek && peek.type === 'navigate', 'peek identifies a vector navigation');
  assert(before === afterPeek, 'vector peek is non-mutating');
  assert(move.card.id === peek.card.id, 'navigate reuses the vector peek target');
  var back = e.navigate('down');
  assert(back.undone === true && back.card.id === 0, 'opposite direction still triggers undo');
});

console.log('\n=== Vector Test 6: filter restarts exploration ===');
withRandom(0, function () {
  var e = createVectorEngine();
  DCL.use(e, 'memory');
  e.navigate('up');
  assert(e.canUndo(), 'precondition: navigation created history');
  e.peek('up');
  var filtered = e.setFilter('type', 'Water');
  assert(filtered !== null && filtered.cur.type === 'Water', 'filter chooses a matching new start');
  assert(Object.keys(filtered.lockMap).length === 0, 'filter clears vector locks');
  assert(!e.canUndo() && !e.canRedo(), 'filter clears undo and redo history');
  assert(filtered.filterMap.type === 'Water', 'active filter is exposed in state');
  assert(e.peek('up') === null, 'filter invalidates the old peek cache');
});

console.log('\n=== Vector Test 7: search restarts and clears filters ===');
withRandom(0, function () {
  var e = createVectorEngine();
  DCL.use(e, 'memory');
  e.setFilter('type', 'Water');
  var found = e.jumpTo({ name: 'pikachu' });
  assert(found !== null && found.cur.name === 'Pikachu', 'search is exact and case-insensitive');
  assert(Object.keys(found.filterMap).length === 0, 'search clears active filters');
  assert(Object.keys(found.lockMap).length === 0, 'search clears vector locks');
  assert(!e.canUndo() && !e.canRedo(), 'search starts a fresh history');
});

console.log('\n=== Vector Test 8: failed filter/search are atomic ===');
withRandom(0, function () {
  var e = createVectorEngine();
  var before = JSON.stringify(e.getState());
  assert(e.setFilter('type', 'Missing') === null, 'empty filter returns null');
  assert(JSON.stringify(e.getState()) === before, 'empty filter leaves state unchanged');
  assert(e.jumpTo({ name: 'Missing' }) === null, 'missing search returns null');
  assert(JSON.stringify(e.getState()) === before, 'missing search leaves state unchanged');
});

console.log('\n=== Vector Test 9: FIFO releases conflicting vector locks ===');
withRandom(0, function () {
  var e = createVectorEngine();
  e.navigate('up');
  e.navigate('rightUp');
  var result = e.navigate('right');
  assert(result !== null && result.card.name === 'Squirtle', 'navigation succeeds after releasing blockers');
  assert(result.released.length === 2, 'FIFO releases older conflicting axes');
  assert(result.lockOrder.join(',') === 'axis2', 'the actively moved axis is retained');
});

console.log('\n=== Vector Test 10: automatic PCA is deterministic ===');
(function () {
  var cards = makeCards();
  function make() {
    return DCL.create({
      cards: cards,
      startIndex: 0,
      navigation: { mode: 'vector', vectorize: function (card) { return card.vector; } }
    });
  }
  var a = make();
  var b = make();
  var same = cards.every(function (card) {
    return JSON.stringify(a.getVectorData(card).coordinates) === JSON.stringify(b.getVectorData(card).coordinates);
  });
  assert(same, 'same vectors produce the same PCA coordinates');
})();

console.log('\n=== Vector Test 11: validation ===');
(function () {
  var threw = false;
  try {
    DCL.create({ cards: makeCards(), navigation: { mode: 'vector' } });
  } catch (err) { threw = true; }
  assert(threw, 'vector mode requires a vectorize function');

  threw = false;
  try {
    DCL.create({
      cards: makeCards(),
      navigation: { mode: 'vector', vectorize: function () { return [1, 2, NaN, 4]; } }
    });
  } catch (err) { threw = true; }
  assert(threw, 'non-finite vector values are rejected');
})();

console.log('\n=== Vector Test 12: peek cache preserved across undo/redo ===');
(function () {
  var e = createVectorEngine();
  DCL.use(e, 'memory');

  var peekA_before = e.peekAll();
  var b = e.navigate('up');
  assert(b !== null && b.card.id === peekA_before.up.card.id, 'A->B lands on previewed vector card');

  var peekB_before = e.peekAll();
  var backA = e.undo();
  assert(backA !== null && backA.card.id === 0, 'undo returns to A');
  var peekA_after = e.peekAll();
  var sameA = DCL.DIRS.every(function (d) {
    var x = peekA_before[d];
    var y = peekA_after[d];
    return (!x && !y) || (x && y && x.card.id === y.card.id);
  });
  assert(sameA, 'vector undo to A restores exact 8-direction previews');
  assert(peekA_after.up && peekA_after.up.type === 'redo', 'undone vector direction becomes redo');

  // Redo to B and branch along another available direction
  var backB = e.redo();
  assert(backB !== null && backB.card.id === b.card.id, 'redo returns to B');
  var peekB_after = e.peekAll();
  var sameB = DCL.DIRS.every(function (d) {
    var x = peekB_before[d];
    var y = peekB_after[d];
    return (!x && !y) || (x && y && x.card.id === y.card.id);
  });
  assert(sameB, 'vector redo to B restores exact 8-direction previews');
  assert(peekB_after.down && peekB_after.down.type === 'undo', 'opposite direction at B is undo');

  var expectedId = peekB_after.rightUp.card.id;
  var moved = e.navigate('rightUp');
  assert(moved !== null && moved.card.id === expectedId,
    'navigating another direction after vector undo/redo lands on exact previewed card');
})();

console.log('\n' + '='.repeat(50));
console.log('Results: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exit(1);
console.log('All vector navigation tests passed!');
