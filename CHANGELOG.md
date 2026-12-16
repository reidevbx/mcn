# MCN 版本變更紀錄

## [1.0.0] — 首次獨立發布

[MCN](https://github.com/reidevbx/mcn) 源自 [DCL](https://github.com/reidevbx/dcl) 在實際資料上的驗證與迭代。分流前的提交 `f8a3334` 引入動量羅盤，`5d9f788` 修正預覽快取，`8bc9ca8` 將動量羅盤設為唯一引擎，並以 `@reichill/dcl@1.0.0` 發布。

- 套件更名為 `@reichill/mcn`，瀏覽器全域名稱改為 `MCN`。支援 CommonJS、ESM 預設與具名匯入。
- `MCN.create(opts)` 支援自訂向量、視角、動量、凝聚力、篩選與搜尋。省略 `vectorize` 時讀取 `card.vector`。
- 內建 TypeScript 型別定義檔 `public/mcn.d.ts`（`package.json` 新增 `types` 欄位）。
- 完整 2D 動量羅盤導航引擎：2 條正交 PCA（或自訂）軸映射真正 2D 羅盤、有界 EMA 動量、無因次局部尺度目標打分、正交維度凝聚力、沿脊滑行（零死路）、近期防重複冷卻、混合式 PCA（低維對稱共變異數、高維 $O(nD)$ 無矩陣冪迭代）、`setLens()` 視角切換與 `peekAll()` 8 格 100% 不重複預覽。
- `memory` 插件支援選配 `{ autoUndo: false }`，並在 `undo()`／`redo()` 時完整保存與還原該節點的狀態（`cur`、`momentum`、`lensIndex`、`recent`）與 `peekCache`／`peekAllCache` 預覽快照。
- `getVectorData(cardOrId?)` 省略參數時預設回傳當前卡 `state.cur`。
- 升級中英文互動 Demo（`public/`）為純 2D 動量羅盤視覺漸層卡片體驗。
- 整合為單一完整測試套件 `test.js`（81 項測試）。
