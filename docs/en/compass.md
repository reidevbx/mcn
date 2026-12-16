# DCL Compass Mode — 2D Momentum Compass Navigation

> A zero-dead-end, 8-direction spatial navigation algorithm built for **inspiration photo walls (high-dimensional embeddings)** and **card collections (mixed structured vectors, e.g. Pokémon TCG)**.
> It preserves DCL's core spirit — *"your path accumulates your preference"* — while replacing hard half-space locks and FIFO drops with continuous 2D geometry and soft scoring.

---

## 1. Why Compass Mode?

Compared to `mode: 'vector'` (4 orthogonal PCA axes + hard half-space threshold locks + FIFO unlocking), `compass` mode solves five practical issues encountered in real-world card and photo browsing:

| Issue | Legacy `vector` mode | New `compass` mode |
|---|---|---|
| Dead ends at extremes | Strict `delta > 0` returns `null` at axis boundaries | **Ridge Surfing**: smoothly glides along top-tier cards at boundaries — **never returns `null`** as long as $\ge 2$ cards match active filters |
| 2D compass mismatch | 4 orthogonal axes mapped to 8 directions (`rightUp` unrelated to `up` & `right`) | **True 2D compass**: 2 orthonormal axes $(e_1, e_2)$ where `rightUp` is literally the 45° blend of `up + right` |
| Collateral lock loss | Tight half-space intersections trigger FIFO, wiping older unrelated locks | **2D EMA momentum** $m \leftarrow \gamma m + (1-\gamma)\vec{d}$: smooth accumulation and natural exponential decay, bounded by $\|m\| \le 1$ |
| Z-score weight distortion | Forced per-dimension Z-score amplifies sparse one-hots | Defaults to `normalization: 'center'` (mean-centering only), preserving custom feature weights and embedding geometry |
| Preview latency & duplicates | `peekAll()` re-sorts all cards 8–32× per swipe and can repeat cards | Shared single-pass local frame + integer-indexed top-M selection: **~8 ms per swipe on 20,479 cards**, 8/8 distinct preview slots |

---

## 2. Core Equations (3 Steps)

Given card vectors $v_i \in \mathbb{R}^D$ ($D \ge 2$) and an active 2D navigation **Lens** consisting of two orthonormal axes $(e_1, e_2)$:

1. **Direction + Momentum Blend**: when moving in unit 2D direction $\vec{d} \in \mathbb{R}^2$,
   $$\hat{u} = \text{normalize}(\vec{d} + \lambda \cdot m), \qquad m_{\text{next}} = \gamma \cdot m + (1 - \gamma) \cdot \vec{d}$$
   Because $\|m\| \le 1$ and $0 \le \lambda < 1$, accumulated inertia gently leans subsequent moves without ever overriding an explicit opposite-direction click.

2. **Dimensionless Target Cost**: split each candidate displacement $v_j - v_c$ ($j \neq c$) into in-plane $\Delta_\parallel(j)$ and orthogonal $\Delta_\perp(j)$ (computed via Pythagoras $\|\Delta_\perp\|^2 = \|v_j - v_c\|^2 - \|\Delta_\parallel\|^2$ with no extra projection), normalized by the local neighborhood median scales $(s_\parallel, s_\perp)$:
   $$\text{cost}(j) = \left\|\frac{\Delta_\parallel(j)}{s_\parallel} - \hat{u}\right\|^2 + \beta \left\|\frac{\Delta_\perp(j)}{s_\perp}\right\|^2 + \text{recencyPenalty}(j)$$
   Because both terms are dimensionless, the same defaults work seamlessly on 10D card vectors and 512D CLIP image embeddings.

3. **Weighted Random Sampling (Serendipity)**: sample from the lowest-cost top $M$ candidates via softmax:
   $$P(j) \propto \exp\left(-\frac{\text{cost}(j) - \min \text{cost}}{\tau}\right)$$
   Recently visited cards (last $R$ steps) receive a decaying soft penalty so boundary surfing explores fresh cards without ping-ponging — yet tiny datasets (even 2 cards) still never dead-end.

---

## 3. Quick Start & Configuration

```js
const DCL = require('@reichill/dcl');

const engine = DCL.create({
  cards,                    // >= 2 objects with unique ids
  startIndex: 0,            // optional; defaults to random
  navigation: {
    mode: 'compass',
    vectorize: card => card.vector, // finite numeric array, length >= 2

    // --- Optional knobs (dimensionless defaults work across cards & embeddings) ---
    normalization: 'center', // 'center' (default, preserves weights) | 'zscore' | 'none'
    // axes: [e1, e2],       // optional custom 2D axis pair
    // lenses: [[e1, e2], [e3, e4]], // optional multiple switchable lenses
    momentum: 0.45,          // [0, 1) trajectory inertia weight
    decay: 0.6,              // [0, 1) EMA decay factor
    cohesion: 1.0,           // >= 0   off-plane similarity weight
    temperature: 0.35,       // > 0    softmax stochasticity
    recentSize: 8,           // >= 0   recency cooldown buffer size
    recentPenalty: 0.05,     // (0, 1] freshness multiplier for recent cards
    localK: 24,              // >= 1   local neighborhood size for scale estimation
    topM: 16,                // >= 1   candidate pool size for weighted sampling
    selection: { strategy: 'weighted' } // 'weighted' | 'uniform'
  },
  filters: ['type', 'supertype'], // optional exact-match filters
  search: ['name']                // optional case-insensitive exact search
});

// Memory plugin (undo / redo / distinct peekAll)
// Pass { autoUndo: false } if opposite directions should always explore freely.
DCL.use(engine, 'memory');
```

### Key Methods

| Method | Description |
|---|---|
| `engine.navigate(dir)` | Moves in one of the 8 directions; returns `{ card, candidates, allMatches, released: [], lockMap: {}, lockOrder: [], momentum: [mx, my], lensIndex }` (plus `undone`/`redone` with `memory`). Returns `null` only if active filters leave $\le 1$ card. |
| `engine.peek(dir)` / `engine.peekAll()` | Non-mutating previews (requires `memory` plugin). Guarantees **8 distinct cards** whenever $\ge 9$ cards match filters, and `navigate(dir)` lands on the exact previewed card. |
| `engine.setLens(indexOrPair)` | Switches the active 2D navigation plane (e.g. `engine.setLens(1)` for PC3×PC4, or a custom `[e1, e2]` pair). Stays on `cur`, resets momentum, and invalidates peek cache. |
| `engine.getVectorData(cardOrId?)` | Returns `{ vector, coordinates: [x, y], lensIndex, lensCount }`. Defaults to `state.cur` when called without arguments. |
| `engine.setFilter(key, val)` / `clearFilter(key?)` | Exact-match categorical filtering. Resets momentum & history on success; returns `null` atomically if no card matches. |
| `engine.jumpTo(query)` | Exact jump (case-insensitive for strings). Clears filters, momentum, and history, starting fresh from the target card. |

---

## 4. Benchmark (20,479 Real Pokémon TCG Cards)

40 consecutive `up` moves starting from `Pikachu` on 20,479 real Pokémon TCG cards (36-dim vectors):

| Metric | `mode: 'vector'` | `mode: 'compass'` |
|---|---|---|
| Initialization (incl. PCA) | 116 ms | **35 ms** |
| Per swipe (`peekAll()` + `navigate()`) | 55.9 ms | **8.2 ms** |
| Dead ends (40 steps) | 18 / 40 | **0 / 40** |
| Empty preview slots (`null`) | 18 / 320 | **0 / 320** |
| Distinct preview slots | Not guaranteed | **8 / 8 (100%)** |
| Unique cards visited (40 steps) | Stalled at wall | **37 / 41** |
