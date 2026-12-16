/**
 * Verification script for memory plugin undo/redo + core algorithm integrity.
 * Run with: node test-memory.js
 */
var DCL = require('./public/dcl.js');

var passed = 0;
var failed = 0;

function assert(cond, msg) {
  if (cond) { passed++; console.log('  ✅ ' + msg); }
  else { failed++; console.log('  ❌ ' + msg); }
}

// ============================================================
// Test 1: Core algorithm unchanged (no memory plugin)
// ============================================================
console.log('\n=== Test 1: Core algorithm integrity (no plugin) ===');
(function () {
  // startIndex pins the deterministic start; selection is still random by design.
  var e = DCL.create({ cardCount: 40, seed: 2025, startIndex: 0 });
  var s0 = e.getState();
  assert(s0.cur.id === 0, 'starts at card 0 (startIndex pinned)');
  assert(Object.keys(s0.lockMap).length === 0, 'no initial locks');

  // Navigate right → locks right dimension
  var r1 = e.navigate('right');
  assert(r1 !== null, 'navigate right succeeds');
  assert('right' in r1.lockMap, 'right is locked after navigate right');
  assert(r1.lockOrder.length === 1, 'one lock after first move');
  assert(r1.lockOrder[0] === 'right', 'lockOrder[0] is right');

  // Navigate up → may trigger FIFO if right+up has empty pool
  var r2 = e.navigate('up');
  assert(r2 !== null, 'navigate up succeeds');
  assert(r2.lockOrder.length >= 1, 'at least one lock after second move');
  assert('up' in r2.lockMap, 'up is locked');

  // Re-navigating an already-locked direction must NOT add a new lock.
  // (It may shrink lockOrder if FIFO unlock fires, but can never grow it.)
  var before = r2.lockOrder.length;
  var lockedDir = r2.lockOrder[r2.lockOrder.length - 1];
  var r3 = e.navigate(lockedDir);
  assert(r3 !== null, 'navigate already-locked dir succeeds');
  assert(lockedDir in r2.lockMap, 'precondition: re-navigated dir was already locked');
  assert(r3.lockOrder.length <= before, 'already-locked dir adds no new lock');

  // Reset: clears locks and selects a (random) valid start card.
  e.reset();
  var sr = e.getState();
  assert(sr.cur.id >= 0 && sr.cur.id < 40, 'reset selects a valid start card');
  assert(Object.keys(sr.lockMap).length === 0, 'reset clears locks');
})();

// ============================================================
// Test 2: FIFO unlock still works
// ============================================================
console.log('\n=== Test 2: FIFO unlock integrity ===');
(function () {
  var e = DCL.create({ cardCount: 8, seed: 42 });
  // Lock many directions to force FIFO
  var dirs = ['right', 'up', 'left', 'down', 'rightUp', 'leftDown', 'leftUp', 'rightDown'];
  var lastResult;
  for (var i = 0; i < dirs.length; i++) {
    lastResult = e.navigate(dirs[i]);
  }
  // After locking all 8 directions on 8 cards, FIFO should have triggered
  assert(lastResult !== null, 'navigation completes even with many locks');
  assert(lastResult.lockOrder.length <= 8, 'lockOrder does not exceed 8');
})();

// ============================================================
// Test 3: Memory plugin — basic undo
// ============================================================
console.log('\n=== Test 3: Memory plugin basic undo ===');
(function () {
  var e = DCL.create({ cardCount: 40, seed: 2025 });
  DCL.use(e, 'memory');

  var cardA = e.getState().cur;
  var r1 = e.navigate('right');
  var cardB = r1.card;
  assert(cardB.id !== cardA.id, 'moved to a different card');

  // Undo
  var u = e.undo();
  assert(u !== null, 'undo succeeds');
  assert(u.card.id === cardA.id, 'undo returns to card A');
  assert(u.undone === true, 'undone flag is true');

  // Lock state should be restored (no locks, since we undid the only move)
  var s = e.getState();
  assert(Object.keys(s.lockMap).length === 0, 'undo restores lock state (empty)');
  assert(s.lockOrder.length === 0, 'undo restores lockOrder (empty)');
})();

// ============================================================
// Test 4: Opposite direction → auto undo
// ============================================================
console.log('\n=== Test 4: Opposite direction auto-undo ===');
(function () {
  var e = DCL.create({ cardCount: 40, seed: 2025 });
  DCL.use(e, 'memory');

  var cardA = e.getState().cur;
  e.navigate('right');    // A → B

  // Navigate left (opposite of right) → should auto-undo back to A
  var r = e.navigate('left');
  assert(r !== null, 'opposite direction navigate succeeds');
  assert(r.undone === true, 'opposite direction triggers undo');
  assert(r.card.id === cardA.id, 'back to card A via opposite direction');

  // Locks should be restored
  var s = e.getState();
  assert(Object.keys(s.lockMap).length === 0, 'locks restored after auto-undo');
})();

// ============================================================
// Test 5: Redo mechanism
// ============================================================
console.log('\n=== Test 5: Redo mechanism ===');
(function () {
  var e = DCL.create({ cardCount: 40, seed: 2025 });
  DCL.use(e, 'memory');

  var r1 = e.navigate('right');   // A → B
  var cardB = r1.card;
  var lockAfterB = e.getState().lockMap;

  e.navigate('left');             // opposite → undo back to A
  assert(e.canRedo(), 'canRedo is true after undo');

  // Navigate right again → should redo back to B
  var r3 = e.navigate('right');
  assert(r3 !== null, 'redo navigate succeeds');
  assert(r3.redone === true, 'redone flag is true');
  assert(r3.card.id === cardB.id, 'redo returns to card B');

  // Lock state should match what it was at B
  var s = e.getState();
  assert(s.lockMap.right === lockAfterB.right, 'redo restores lock value');
})();

// ============================================================
// Test 6: New direction clears redo stack
// ============================================================
console.log('\n=== Test 6: New direction clears redo ===');
(function () {
  var e = DCL.create({ cardCount: 40, seed: 2025 });
  DCL.use(e, 'memory');

  e.navigate('right');   // A → B
  e.navigate('left');    // undo → A
  assert(e.canRedo(), 'canRedo before new direction');

  e.navigate('up');      // new direction → clears redo
  assert(!e.canRedo(), 'canRedo is false after new direction');
})();

// ============================================================
// Test 7: peek() — undo/redo awareness
// ============================================================
console.log('\n=== Test 7: peek() undo/redo awareness ===');
(function () {
  var e = DCL.create({ cardCount: 40, seed: 2025 });
  DCL.use(e, 'memory');

  var cardA = e.getState().cur;
  var r1 = e.navigate('right');
  var cardB = r1.card;

  // Peek left (opposite) should show undo to card A
  var peekLeft = e.peek('left');
  assert(peekLeft !== null, 'peek left returns result');
  assert(peekLeft.type === 'undo', 'peek left type is undo');
  assert(peekLeft.card.id === cardA.id, 'peek left shows card A');

  // Peek up should be a normal navigate
  var peekUp = e.peek('up');
  assert(peekUp !== null, 'peek up returns result');
  assert(peekUp.type === 'navigate', 'peek up type is navigate');

  // After undo, peek right should show redo to card B
  e.navigate('left');  // auto-undo to A
  var peekRight = e.peek('right');
  assert(peekRight !== null, 'peek right after undo returns result');
  assert(peekRight.type === 'redo', 'peek right type is redo');
  assert(peekRight.card.id === cardB.id, 'peek right shows card B');
})();

// ============================================================
// Test 8: peekAll()
// ============================================================
console.log('\n=== Test 8: peekAll() ===');
(function () {
  var e = DCL.create({ cardCount: 40, seed: 2025 });
  DCL.use(e, 'memory');

  e.navigate('right');
  var all = e.peekAll();
  assert(typeof all === 'object', 'peekAll returns object');
  assert(DCL.DIRS.every(function (d) { return d in all; }), 'peekAll has all 8 directions');
  assert(all.left.type === 'undo', 'peekAll left is undo');
})();

// ============================================================
// Test 9: peek() does NOT mutate state
// ============================================================
console.log('\n=== Test 9: peek() is non-mutating ===');
(function () {
  var e = DCL.create({ cardCount: 40, seed: 2025 });
  DCL.use(e, 'memory');

  e.navigate('right');
  var before = e.getState();
  e.peek('up');
  e.peek('down');
  e.peekAll();
  var after = e.getState();

  assert(before.cur.id === after.cur.id, 'cur unchanged after peek');
  assert(JSON.stringify(before.lockMap) === JSON.stringify(after.lockMap), 'lockMap unchanged after peek');
  assert(JSON.stringify(before.lockOrder) === JSON.stringify(after.lockOrder), 'lockOrder unchanged after peek');
})();

// ============================================================
// Test 10: Multi-step undo/redo chain
// ============================================================
console.log('\n=== Test 10: Multi-step undo/redo chain ===');
(function () {
  var e = DCL.create({ cardCount: 40, seed: 2025 });
  DCL.use(e, 'memory');

  var cardA = e.getState().cur;
  var r1 = e.navigate('right');
  var cardB = r1.card;
  var r2 = e.navigate('up');
  var cardC = r2.card;

  // Undo twice
  e.undo();
  assert(e.getState().cur.id === cardB.id, 'first undo → card B');
  e.undo();
  assert(e.getState().cur.id === cardA.id, 'second undo → card A');

  // Redo twice
  e.redo();
  assert(e.getState().cur.id === cardB.id, 'first redo → card B');
  e.redo();
  assert(e.getState().cur.id === cardC.id, 'second redo → card C');
})();

// ============================================================
// Test 11: Card objects are frozen (immutable)
// ============================================================
console.log('\n=== Test 11: Card objects are frozen ===');
(function () {
  var e = DCL.create({ cardCount: 10, seed: 99 });
  var card = e.cards[0];
  assert(Object.isFrozen(card), 'card object is frozen');
  assert(Object.isFrozen(card.attrs), 'card.attrs is frozen');
  try { card.attrs.up = 999; } catch (err) { /* expected in strict mode */ }
  assert(card.attrs.up !== 999, 'mutation of attrs.up has no effect');
})();

// ============================================================
// Test 12: _setState not on public API
// ============================================================
console.log('\n=== Test 12: _setState not on public API ===');
(function () {
  var e = DCL.create({ cardCount: 10, seed: 99, startIndex: 0 });
  assert(typeof e._setState === 'undefined', '_setState is not exposed on engine');
  // Plugin should still work via internal channel
  DCL.use(e, 'memory');
  e.navigate('right');
  var u = e.undo();
  assert(u !== null, 'undo still works without public _setState');
  assert(u.card.id === 0, 'undo restores correctly via private channel');
})();

// ============================================================
// Test 13: cardCount < 2 throws error
// ============================================================
console.log('\n=== Test 13: cardCount < 2 throws error ===');
(function () {
  var threw = false;
  try { DCL.create({ cardCount: 1 }); } catch (err) { threw = true; }
  assert(threw, 'cardCount=1 throws error');
})();

// ============================================================
// Test 14: categories < 8 throws error
// ============================================================
console.log('\n=== Test 14: categories < 8 throws error ===');
(function () {
  var threw = false;
  try { DCL.create({ cardCount: 10, categories: 3 }); } catch (err) { threw = true; }
  assert(threw, 'categories=3 throws error');
})();

// ============================================================
// Test 15: dirStack stays in sync after maxSize overflow
// ============================================================
console.log('\n=== Test 15: dirStack/undoStack sync after overflow ===');
(function () {
  var e = DCL.create({ cardCount: 40, seed: 2025 });
  DCL.use(e, 'memory');

  // Navigate 60 times (exceeds UNDO_MAX=50)
  var dirs = ['right', 'up', 'right', 'up', 'right', 'up'];
  for (var i = 0; i < 60; i++) {
    e.navigate(dirs[i % dirs.length]);
  }

  // Should be able to undo 50 times without issue
  var undoCount = 0;
  while (e.canUndo()) {
    var r = e.undo();
    if (!r) break;
    undoCount++;
  }
  assert(undoCount === 50, 'can undo exactly 50 times (maxSize)');
  assert(!e.canUndo(), 'canUndo is false after full undo');

  // After full undo, redo should work
  if (e.canRedo()) {
    var redo = e.redo();
    assert(redo !== null, 'redo works after full undo from overflow');
    assert(redo.redone === true, 'redo flag is true');
  }
})();

// ============================================================
// Test 16: navigate() rejects invalid directions
// ============================================================
console.log('\n=== Test 16: navigate() rejects invalid directions ===');
(function () {
  var e = DCL.create({ cardCount: 40, seed: 2025, startIndex: 0 });
  e.navigate('right');
  var before = e.getState();

  var threw = false;
  try { e.navigate('foo'); } catch (err) { threw = true; }
  assert(threw, 'navigate("foo") throws');

  threw = false;
  try { e.navigate('__proto__'); } catch (err) { threw = true; }
  assert(threw, 'navigate("__proto__") throws');

  var after = e.getState();
  assert(after.cur.id === before.cur.id, 'current card unchanged after rejected direction');
  assert(after.lockOrder.indexOf('foo') === -1, 'lockOrder not polluted by junk direction');
  assert(!('foo' in after.lockMap), 'lockMap not polluted by junk direction');

  var okAll = true;
  for (var i = 0; i < DCL.DIRS.length; i++) {
    if (!e.navigate(DCL.DIRS[i])) { okAll = false; break; }
  }
  assert(okAll, 'all 8 canonical directions still navigate');

  // Same contract through the memory plugin wrapper
  var em = DCL.create({ cardCount: 40, seed: 2025 });
  DCL.use(em, 'memory');
  em.navigate('right');
  threw = false;
  try { em.navigate('nope'); } catch (err) { threw = true; }
  assert(threw, 'wrapped navigate (memory plugin) also throws');
  assert(em.canUndo() && em.undo() !== null, 'memory plugin still works after rejected direction');
})();

// ============================================================
// Test 17: seed validation and default-seed variety
// ============================================================
console.log('\n=== Test 17: seed validation ===');
(function () {
  var threw = false;
  try { DCL.create({ cardCount: 5, seed: 'abc' }); } catch (err) { threw = true; }
  assert(threw, 'create({seed:"abc"}) throws');

  threw = false;
  try { DCL.generateCards(5, 'abc'); } catch (err) { threw = true; }
  assert(threw, 'generateCards(5, "abc") throws');

  threw = false;
  try { DCL.create({ cardCount: 5, seed: NaN }); } catch (err) { threw = true; }
  assert(threw, 'create({seed:NaN}) throws');

  var e0 = DCL.create({ cardCount: 5, seed: 0, startIndex: 0 });
  assert(e0.cards.length === 5, 'seed 0 is a valid seed');

  // Without a seed, cards must still vary (regression: every card came out identical)
  var cards = DCL.generateCards(20);
  var perms = {};
  for (var i = 0; i < cards.length; i++) {
    perms[DCL.DIRS.map(function (d) { return cards[i].attrs[d]; }).join(',')] = true;
  }
  assert(Object.keys(perms).length > 1, 'generateCards without seed produces varied cards');
})();

// ============================================================
// Test 18: adjacent cards are decorrelated (seed mixing)
// ============================================================
console.log('\n=== Test 18: adjacent-card decorrelation ===');
(function () {
  // Regression: linear per-card seeds fed straight into the LCG gave adjacent
  // same-value rates of 0%..34% per direction (expected: 1/N). Fixed seeds
  // keep these assertions deterministic.
  function adjacentRate(cards, dir) {
    var m = 0;
    for (var i = 0; i + 1 < cards.length; i++) {
      if (cards[i].attrs[dir] === cards[i + 1].attrs[dir]) m++;
    }
    return m / (cards.length - 1);
  }

  var c8 = DCL.generateCards(20000, 2025);
  var ok8 = DCL.DIRS.every(function (d) {
    return Math.abs(adjacentRate(c8, d) - 1 / 8) < 0.02;
  });
  assert(ok8, 'N=8: adjacent same-value rate within 12.5% ± 2% for every direction');

  var c20 = DCL.generateCards(20000, 2025, 20);
  var ok20 = DCL.DIRS.every(function (d) {
    return Math.abs(adjacentRate(c20, d) - 1 / 20) < 0.02;
  });
  assert(ok20, 'N=20: adjacent same-value rate within 5% ± 2% for every direction');
})();

// ============================================================
// Test 19: Peek cache preservation across undo/redo (classic mode)
// ============================================================
console.log('\n=== Test 19: Peek cache preservation across undo/redo ===');
(function () {
  var e = DCL.create({ cardCount: 120, seed: 2025, startIndex: 0 });
  DCL.use(e, 'memory');

  // At A: snapshot peekAll before moving right to B
  var peekA_before = e.peekAll();
  var resB = e.navigate('right');
  assert(resB.card.id === peekA_before.right.card.id, 'A->B lands on previewed card');

  // At B: snapshot peekAll, then undo back to A (via opposite dir 'left')
  var peekB_before = e.peekAll();
  var backA = e.navigate('left');
  assert(backA.undone === true && backA.card.id === 0, 'opposite direction triggers undo back to A');

  var peekA_afterUndo = e.peekAll();
  var allAIdentical = DCL.DIRS.every(function (d) {
    return peekA_afterUndo[d].card.id === peekA_before[d].card.id;
  });
  assert(allAIdentical, 'after undo to A, all 8 peekAll cards match pre-leave A exactly');
  assert(peekA_afterUndo.right.type === 'redo', 'undone direction type is updated to redo');
  assert(peekA_afterUndo.up.type === 'navigate', 'other direction stays navigate');

  // Redo back to B (via 'right') and verify B's 8 previews are preserved
  var backB = e.navigate('right');
  assert(backB.redone === true && backB.card.id === resB.card.id, 'redo returns to B');
  var peekB_afterRedo = e.peekAll();
  var allBIdentical = DCL.DIRS.every(function (d) {
    return peekB_afterRedo[d].card.id === peekB_before[d].card.id;
  });
  assert(allBIdentical, 'after redo to B, all 8 peekAll cards match pre-undo B exactly');
  assert(peekB_afterRedo.left.type === 'undo', 'after redo to B, opposite direction is undo');

  // Multi-step A -> B -> C -> undo -> undo -> redo -> branch to new direction
  var resC = e.navigate('up');
  assert(resC.card.id === peekB_afterRedo.up.card.id, 'B->C after redo lands on exact previewed card');
  e.peekAll();
  e.undo(); // back to B
  var peekB_mid = e.peekAll();
  assert(peekB_mid.up.type === 'redo' && peekB_mid.left.type === 'undo',
    'mid-chain undo to B syncs both undo and redo dirHints');
  e.undo(); // back to A
  e.redo(); // back to B (with C still on redoStack)
  var peekB_re = e.peekAll();
  assert(peekB_re.up.type === 'redo' && peekB_re.up.card.id === resC.card.id,
    'redo to B preserves deeper redo hint for C');
  var branchTarget = peekB_re.down.card.id;
  var branchRes = e.navigate('down');
  assert(branchRes.card.id === branchTarget,
    'branching to another direction after undo/redo lands 100% on peekAll card');

  // Verify unpeeked node restores cleanly as null and rebuilds on next peekAll
  var e2 = DCL.create({ cardCount: 100, seed: 77, startIndex: 0 });
  DCL.use(e2, 'memory');
  e2.navigate('right'); // A was never peeked before leaving
  e2.undo();            // back to A with saved peek === null
  var rebuilt = e2.peekAll();
  assert(rebuilt.right.type === 'redo' && rebuilt.up.type === 'navigate',
    'unpeeked node rebuilds peekAll cleanly after undo');
})();

// ============================================================
// Summary
// ============================================================
console.log('\n' + '='.repeat(50));
console.log('Results: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) {
  process.exit(1);
} else {
  console.log('All tests passed! Core algorithm integrity verified.');
}
