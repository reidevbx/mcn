# MCN — Momentum Compass Navigation

[繁體中文版](README.zh.md)

A zero-dependency, zero-dead-end **8-direction spatial navigation engine** for exploring multidimensional vector spaces — built for inspiration photo walls (CLIP/SigLIP embeddings) and structured card collections (e.g. Pokémon TCG).

Instead of clicking sidebar filters or getting trapped at hard axis boundaries, you drift in **8 true 2D compass directions**. Your movement trajectory accumulates as bounded EMA momentum while off-plane dimensions keep visual vibe and attributes coherent.

```
     ↖  ↑  ↗
      \ | /
   ←  ─ ● ─  →
      / | \
     ↙  ↓  ↘
```

## Algorithm history

[DCL](https://github.com/reidevbx/dcl) (Directional Constraint Locking) narrows the candidate pool by intersecting constraints locked during movement. MCN (Momentum Compass Navigation) grew out of testing and refining DCL on real datasets. MCN projects vectors onto a two-dimensional plane and scores candidates using direction and accumulated momentum. The change in mathematics and navigation model led to two independently maintained algorithms.

`@reichill/dcl@1.0.0` already uses the compass engine. To keep that behavior, install `@reichill/mcn` and rename the import and calls from `DCL` to `MCN`. For constraint locking, install `@reichill/dcl@0.10.0`.

## Highlights

- **True 2D Compass**: Projects vectors onto 2 orthonormal PCA (or custom) axes so diagonals (`↗`, `↖`, `↘`, `↙`) are real 45° blends of the cardinal axes.
- **Zero Dead Ends (Ridge Surfing)**: Soft dimensionless target scoring + recency cooldown smoothly glides across top-tier cards at dataset extremes — never returns `null` when ≥ 2 cards match active filters.
- **Bounded EMA Momentum**: Your path gently leans subsequent moves (`m ← γm + (1-γ)d`, `‖m‖ ≤ 1`) and fades smoothly over time without ever fighting an opposite-direction click.
- **Scale-Free Across 4D to 512D+**: Normalizes in-plane and orthogonal displacements by local neighborhood medians, and defaults to `normalization: 'center'` to preserve custom feature weights and embedding geometry.
- **Distinct 8-Slot Previews + Undo/Redo**: Built-in `memory` plugin guarantees 8 distinct surrounding cards in `peekAll()`, preserves exact previews across `undo()`/`redo()`, and lands 100% on the previewed card.
- **Fast on Large Collections**: Hybrid PCA + shared per-card local frame + integer-indexed top-M selection runs at **~8 ms per swipe on 20,479 real Pokémon TCG cards**.
- **Zero Dependencies & TypeScript Ready**: Pure UMD bundle (`public/mcn.js`) + bundled TypeScript types (`public/mcn.d.ts`).

## Live Demo

Interactive demo: **[reidevbx.github.io/mcn](https://reidevbx.github.io/mcn)** ([繁體中文](https://reidevbx.github.io/mcn/zh/))

## Install

```bash
npm install @reichill/mcn
```

```js
// CommonJS / ESM / Browser global (<script src="https://unpkg.com/@reichill/mcn">)
import MCN from '@reichill/mcn';

const base = MCN.create({
  cards,                          // [{ id, vector: [...], name, type, ... }]
  vectorize: card => card.vector, // optional if cards already have .vector (length >= 2)
  normalization: 'center',        // 'center' (default) | 'zscore' | 'none'
  momentum: 0.45,                 // [0, 1) trajectory inertia
  cohesion: 1.0,                  // >= 0   off-plane similarity weight
  temperature: 0.35,              // > 0    softmax stochasticity
  filters: ['type'],              // optional exact-match filters
  search: ['name']                // optional case-insensitive exact search
});

// Optional memory plugin: undo/redo + distinct 8-slot peekAll()
const engine = MCN.use(base, 'memory'); // pass { autoUndo: false } to explore freely on opposite dir

const previews = engine.peekAll();          // 8 distinct surrounding cards
const step = engine.navigate('rightUp');    // lands on previews.rightUp.card
engine.undo();                              // restores cur, momentum, lens, recent & previews
engine.setLens(1);                          // rotate to next PCA axis pair (e.g. PC3 x PC4)
engine.setFilter('type', 'Electric');       // restart within filtered subset
engine.jumpTo({ name: 'Pikachu' });         // exact jump & restart
```

## Documentation

| Document | EN | 中文 |
|----------|----|------|
| Algorithm Specification | [specification.md](docs/en/specification.md) | [specification.md](docs/zh/specification.md) |
| Version History | [CHANGELOG.md](CHANGELOG.md) | [CHANGELOG.md](CHANGELOG.md) |

## Run Locally & Test

```bash
npm test
npx serve public
# or: python3 -m http.server -d public 8000
```

## Deployment

GitHub Actions runs the tests and deploys `public/` to GitHub Pages on pushes to `main`.

## License

[MIT](LICENSE)
