# DCL — 2D 動量羅盤空間導航引擎

零依賴、永無死路的 **8 方向空間導航演算法**，專為探索多維向量空間而設計——適合**靈感照片牆（CLIP / SigLIP Embedding）**與**結構化卡牌瀏覽（例如寶可夢 TCG 卡牌）**。

不需要面對複雜的篩選面板，也不會在極值邊界撞牆卡死。你只要在畫布上往 **8 個真正的 2D 方向**移動，演算法會以有界 EMA 動量自然累積軌跡偏好，並透過其餘維度保持視覺風格與屬性連貫性。

```
     ↖  ↑  ↗
      \ | /
   ←  ─ ● ─  →
      / | \
     ↙  ↓  ↘
```

## 核心特色

- **真正的 2D 羅盤**：以兩條正交 PCA（或自訂）軸構成導航平面，對角線（`↗`、`↖`、`↘`、`↙`）真的是兩條主軸的 45° 合成方向。
- **零死路沿脊滑行（Ridge Surfing）**：無因次軟落點打分 + 近期防重複冷卻，在資料集邊界平滑游走於頂端卡片，只要符合篩選的卡 ≥ 2 張就**永不回傳 `null`**。
- **有界 EMA 動量**：移動軌跡柔和累積慣性（`m ← γm + (1-γ)d`，`‖m‖ ≤ 1`）並自然衰減，且永遠不會覆蓋使用者的反向操作。
- **跨維度免調參（4D～512D+）**：平面內外位移皆以局部近鄰中位尺度無因次化；預設 `normalization: 'center'` 完整保留自訂特徵權重與 Embedding 幾何。
- **8 格不重複預覽 + 完整 Undo/Redo**：內建 `memory` 插件保證 `peekAll()` 8 格 100% 不重複，且在 `undo()`／`redo()` 時完整保留原節點的 8 格預覽快取，確保滑過去絕不換卡。
- **大型資料集流暢運行**：混合式 PCA + 共用單次距離框架 + 整數索引 top-M，在 **20,479 張真實寶可夢卡牌**上單次滑動僅 **~8 ms**。
- **零依賴 & 內建 TypeScript 型別**：純 UMD 模組（`public/dcl.js`）+ 型別定義檔（`public/dcl.d.ts`）。

## 線上 Demo

互動式 Demo：**[reidevbx.github.io/dcl/zh/](https://reidevbx.github.io/dcl/zh/)**（[English](https://reidevbx.github.io/dcl)）

## 安裝使用

```bash
npm install @reichill/dcl
```

```js
// CommonJS / ESM / 瀏覽器全域（<script src="https://unpkg.com/@reichill/dcl">）
import DCL from '@reichill/dcl';

const engine = DCL.create({
  cards,                          // [{ id, vector: [...], name, type, ... }]
  vectorize: card => card.vector, // 若卡片已有 .vector 屬性可省略（長度 >= 2）
  normalization: 'center',        // 'center'（預設）| 'zscore' | 'none'
  momentum: 0.45,                 // [0, 1) 軌跡慣性強度
  cohesion: 1.0,                  // >= 0   其餘維度風格／屬性連貫性權重
  temperature: 0.35,              // > 0    Softmax 隨機驚喜度
  filters: ['type'],              // 可選：類別精確過濾
  search: ['name']                // 可選：精準跳轉（字串不區分大小寫）
});

// 可選：啟用記憶插件（undo / redo / 8 格不重複預覽）
DCL.use(engine, 'memory'); // 可傳 { autoUndo: false } 讓反方向永遠自由探索

const previews = engine.peekAll();          // 8 張互不重複的周圍預覽卡
const step = engine.navigate('rightUp');    // 必定落到 previews.rightUp.card
engine.setLens(1);                          // 切換到下一組 PCA 軸（例如 PC3×PC4）
engine.setFilter('type', 'Electric');       // 在篩選集合內重新開始
engine.jumpTo({ name: 'Pikachu' });         // 精準跳轉並重新開始
engine.undo();                              // 完整還原卡片、動量、視角、冷卻紀錄與 8 格預覽
```

## 文件

| 文件 | 說明 |
|------|------|
| [演算法規格書（中文）](docs/zh/specification.md) | 形式化定義、API、複雜度與實測數據 |
| [Algorithm Specification (EN)](docs/en/specification.md) | Formal definition, API, complexity, and benchmarks |
| [版本變更紀錄](CHANGELOG.md) | 完整版本演進紀錄 |

## 本地運行與測試

```bash
npm test
npx serve public
# 或：python3 -m http.server -d public 8000
```

## 授權

[MIT](LICENSE)
