# MCN Algorithm Specification (v1.0.0)

**Momentum Compass Navigation**

---

## Algorithm history

[DCL](https://github.com/reidevbx/dcl) (Directional Constraint Locking) narrows the candidate pool by intersecting constraints locked during movement. MCN (Momentum Compass Navigation) grew out of testing and refining DCL on real datasets. MCN projects vectors onto a two-dimensional plane and scores candidates using direction and accumulated momentum. The change in mathematics and navigation model led to two independently maintained algorithms.

## 1. Overview

MCN is a zero-dependency, zero-dead-end **8-direction spatial navigation engine** for exploring multidimensional vector spaces — such as photo inspiration walls (CLIP/SigLIP embeddings) and structured card collections (e.g. Pokémon TCG).

Each item vector is projected onto a 2D navigation **Lens** spanned by two orthonormal axes $(e_1, e_2)$. The 8 directions correspond to true 45° unit vectors in that plane. User movement accumulates into a bounded **EMA momentum** vector while a **dimensionless target cost** balances directional progress against off-plane similarity.

---

## 2. Formal Definition

Given a collection $C$ ($|C| = n \ge 2$), each card $i$ is mapped via `vectorize(card)` and normalized into $v_i \in \mathbb{R}^D$ ($D \ge 2$).

### 2.1 Normalization

- `'center'` (default): $v_i = x_i - \mu$, mean-centering only — preserves custom feature weights and L2-normalized embedding geometry.
- `'zscore'`: $v_{i,j} = (x_{i,j} - \mu_j) / \sigma_j$ (falls back to scale $1$ when $\sigma_j \le \epsilon$).
- `'none'`: raw vectors untouched.

### 2.2 2D Lens & Hybrid PCA

A lens consists of two orthonormal unit vectors $(e_1, e_2)$, giving 2D coordinates:

$$p_i = (v_i \cdot e_1,\ v_i \cdot e_2) \in \mathbb{R}^2$$

When neither `axes` nor `lenses` is supplied, deterministic power iteration extracts up to $\min(2\lfloor D/2\rfloor, 6)$ principal axes paired into switchable lenses (`PC1×PC2`, `PC3×PC4`, `PC5×PC6`):
- For $D \le 64$ and $D < n$: symmetric covariance $C = \frac{1}{n} X^T X$.
- For $D > 64$: matrix-free $O(nD)$ power iteration $w = \frac{1}{n} X^T (X v)$ (fast and memory-light on 512D+ embeddings).

### 2.3 8-Direction Compass & Bounded EMA Momentum

The 8 canonical directions map to 45° unit vectors $\vec{d} \in \mathbb{R}^2$ (`right = (1,0)`, `up = (0,1)`, `rightUp = (1/√2, 1/√2)`, etc.).

Engine state tracks current card $c$, 2D momentum $m \in \mathbb{R}^2$ (initially $(0, 0)$, bounded by $\|m\| \le 1$), active `lensIndex`, and a recent-visited ring buffer `recent` of size $R$. On moving in direction $\vec{d}$:

$$\hat{u} = \text{normalize}(\vec{d} + \lambda \cdot m), \qquad m_{\text{next}} = \gamma \cdot m + (1 - \gamma) \cdot \vec{d}$$

With $\lambda \in [0, 1)$ (default `0.45`) and $\gamma \in [0, 1)$ (default `0.6`), accumulated momentum smoothly leans subsequent moves while never overriding an explicit opposite-direction click.

### 2.4 Dimensionless Target Cost & Softmax Sampling

For every filter-matching candidate $j \neq c$:
- In-plane displacement: $\Delta_\parallel(j) = p_j - p_c$
- Orthogonal displacement squared (via Pythagoras): $\|\Delta_\perp(j)\|^2 = \max\big(0,\ \|v_j - v_c\|^2 - \|\Delta_\parallel(j)\|^2\big)$

Using local median scales $(s_\parallel, s_\perp)$ computed over the $K$ nearest neighbors of $c$:

$$\text{cost}(j) = \left\|\frac{\Delta_\parallel(j)}{s_\parallel} - \hat{u}\right\|^2 + \beta \left\|\frac{\Delta_\perp(j)}{s_\perp}\right\|^2 + \text{recencyCost}(j)$$

where the orthogonal term vanishes cleanly when $s_\perp \le \epsilon$ (pure 2D datasets), and recently visited cards incur a decaying soft penalty $(-\tau \ln \eta) \cdot \left(1 - \frac{\text{age}}{R + 1}\right)$.

The next card is sampled from the lowest-cost top $M$ candidates via softmax:

$$P(j) \propto \exp\left(-\frac{\text{cost}(j) - \min \text{cost}}{\tau}\right)$$

---

## 3. Core Guarantees

| Property | Guarantee |
|---|---|
| **Zero Dead Ends (Ridge Surfing)** | Whenever ≥ 2 cards match active filters, `navigate(dir)` never returns `null`; at extremes it glides across nearby top-tier cards. |
| **True 2D Geometry** | Diagonals blend cardinal axes at 45°, producing coherent 2D spatial neighborhoods. |
| **Scale Invariance** | Dimensionless normalization by $(s_\parallel, s_\perp)$ lets one set of defaults work across 4D–512D+ datasets. |
| **Distinct 8-Slot Previews** | With the `memory` plugin, `peekAll()` guarantees 8 distinct cards (when ≥ 9 cards match filters) and 100% `peek → navigate` target consistency. |
| **Undo/Redo Preview Preservation** | `memory` snapshots and restores both full state and isolated `peekCache`/`peekAllCache` across `undo()`/`redo()`, syncing `dirHint` types without reshuffling surrounding tiles. |

---

## 4. API Summary

### `MCN.create(opts)`

| Option | Type | Default | Description |
|---|---|---|---|
| `cards` | `Array<{ id, vector?, ... }>` | required | At least 2 cards with unique `id`s |
| `vectorize` | `(card) => number[]` | `c => c.vector` | Returns finite numeric array of length ≥ 2 |
| `startIndex` | `number` | random | Initial card index |
| `normalization` | `'center' \| 'zscore' \| 'none'` | `'center'` | Vector normalization strategy |
| `axes` / `lenses` | `[e1, e2]` / `[e1, e2][]` | auto PCA | Custom 2D axis pair(s), Gram-Schmidt orthonormalized |
| `momentum` | `number` `[0, 1)` | `0.45` | Trajectory inertia weight $\lambda$ |
| `decay` | `number` `[0, 1)` | `0.6` | EMA decay factor $\gamma$ |
| `cohesion` | `number` `>= 0` | `1.0` | Off-plane similarity weight $\beta$ |
| `temperature` | `number` `> 0` | `0.35` | Softmax stochasticity $\tau$ |
| `recentSize` | `number` `>= 0` | `8` | Recency cooldown window $R$ |
| `recentPenalty` | `number` `(0, 1]` | `0.05` | Freshness multiplier $\eta$ for recent cards |
| `localK` | `number` `>= 1` | `24` | Local neighborhood size for scale estimation |
| `topM` | `number` `>= 1` | `16` | Candidate pool size $M$ |
| `strategy` | `'weighted' \| 'uniform'` | `'weighted'` | Sampling strategy |
| `filters` | `string[]` | `[]` | Exact-match filter fields (`setFilter`/`clearFilter`) |
| `search` | `string[]` | `[]` | Exact search fields (`jumpTo`, case-insensitive for strings) |

*(Navigation options may also be passed nested under `opts.navigation`.)*

### Engine & `memory` Plugin Methods

- `engine.navigate(dir)` → `{ card, candidates, allMatches, momentum, lensIndex }` (plus `undone`, `redone` with `memory`)
- `engine.getState()` → `{ cur, momentum, lensIndex, lensCount, filterMap?, allMatches }`
- `engine.setLens(indexOrPair)` → switches 2D lens, resets momentum, invalidates peek cache
- `engine.getVectorData(cardOrId?)` → `{ vector, coordinates: [x, y], lensIndex, lensCount }` (defaults to `state.cur`)
- `engine.setFilter(key, val)` / `engine.clearFilter(key?)` / `engine.jumpTo(query)` / `engine.reset()`
- `MCN.use(engine, 'memory', { autoUndo?: boolean })` → adds `undo()`, `redo()`, `canUndo()`, `canRedo()`, `peek(dir)`, `peekAll()` (max 50 steps; `autoUndo` defaults to `true`)

---

## 5. Complexity & Benchmark

- **Initialization**: $O(nD^2)$ ($D \le 64$) or $O(nD \cdot \text{iters})$ ($D > 64$).
- **Per swipe (`peekAll()` + `navigate()`)**: single shared $O(nD)$ distance frame across all 8 directions + fixed-size `topM` buffer (no full $O(n \log n)$ sort).
- **Benchmark (20,479 real Pokémon TCG cards, 36D vectors)**: `35 ms` init, **`8.2 ms`** average `peekAll() + navigate()`, **0 / 40** dead ends on 40 consecutive `up` moves, **8 / 8** distinct preview slots.
