# 版本變更紀錄

本文件依據 Git 完整提交歷史、`package.json` 版本變更、Git tag，以及中英文規格文件中的版本紀錄重建。

格式參考 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.1.0/)，版本號遵循 [Semantic Versioning](https://semver.org/lang/zh-TW/)。

> 版本狀態說明：Git 歷史中只有 `v0.8.1` 與 `v0.9.0` 具有 tag。其他版本由 `package.json` 與文件提交重建；
> 日期採用對應提交日期，不代表 npm 實際發布時間。

## [1.0.0] — 2026-12-16

### 破壞性變更（Breaking Changes）

- **收斂為單一核心演算法**：移除舊版 `classic`（離散等值鎖 + FIFO）與過渡版 `vector`（4 軸硬門檻鎖 + FIFO）模式，將 **2D 動量羅盤（Momentum Compass）** 正式升格為唯一預設演算法。
- 移除舊版公開匯出 `DCL.generateCards`、`DCL.getPool`、`DCL.getAllMatch`，公開 API 精簡為 `{ DIRS, create, register, use }`。
- `DCL.create(opts)` 支援直接在頂層傳入 `vectorize`、`normalization`、`axes`、`lenses`、`momentum`、`decay`、`cohesion`、`temperature`、`recentSize`、`recentPenalty`、`localK`、`topM`、`strategy`（亦向下相容 `navigation: { mode: 'compass', ... }` 包裝）；省略 `vectorize` 時預設讀取 `card.vector`。
- 回傳物件移除已不再使用的 `lockMap`、`lockOrder`、`released` 欄位，聚焦於 `card`、`candidates`、`allMatches`、`momentum`、`lensIndex`。

### 新增

- 內建 TypeScript 型別定義檔 `public/dcl.d.ts`（`package.json` 新增 `types` 欄位）。
- 完整 2D 動量羅盤導航引擎：2 條正交 PCA（或自訂）軸映射真正 2D 羅盤、有界 EMA 動量、無因次局部尺度目標打分、正交維度凝聚力、沿脊滑行（零死路）、近期防重複冷卻、混合式 PCA（低維對稱共變異數、高維 $O(nD)$ 無矩陣冪迭代）、`setLens()` 視角切換與 `peekAll()` 8 格 100% 不重複預覽。
- `memory` 插件支援選配 `{ autoUndo: false }`，並在 `undo()`／`redo()` 時完整保存與還原該節點的狀態（`cur`、`momentum`、`lensIndex`、`recent`）與 `peekCache`／`peekAllCache` 預覽快照。
- `getVectorData(cardOrId?)` 省略參數時預設回傳當前卡 `state.cur`。
- 升級中英文互動 Demo（`public/`）為純 2D 動量羅盤視覺漸層卡片體驗。
- 整合為單一完整測試套件 `test.js`（81 項測試）。

## [0.9.0] — 2026-07-06

### 新增

- 新增 splitmix32-style seed mixing，降低相鄰卡片使用線性 seed 時產生的排列相關性。
- 新增 seed 型別與有限數值驗證，明確支援 `seed: 0`。
- 新增無 seed 卡片多樣性及相鄰卡片去相關測試。

### 修正

- LCG 改用 `Math.imul` 的 32-bit 整數路徑，避免大 seed 的浮點精度損失。
- `navigate()` 現會拒絕未知方向，避免垃圾 key 或 `__proto__` 污染狀態。
- 強化錯誤導航後的狀態不變性與 memory plugin 回復能力。

### 發布

- 套件版本更新為 `0.9.0`。
- 建立 Git tag `v0.9.0`。

## [0.8.1] — 2026-06-24

### 修正

- 修正狀態快照與 lazy `allMatches` 的一致性。
- 防止倒排索引桶與呼叫端共享可變陣列造成污染。
- 強化外部 cards 驗證：至少兩張卡、唯一 ID、完整且相異的八方向數值。
- 將 `_setState` 移出公開 engine API，改由插件私有通道還原狀態。
- memory plugin 安裝改為冪等，避免重複包裝方法。
- 修正 undo stack 超過上限後 `dirStack` 不同步的問題。
- 修正 redo 在多層 undo 後的方向判斷。
- 修正 LCG 大數 seed 的精度問題。

### 測試

- memory 測試固定起點與必要前置條件，避免隨機起點造成不穩定結果。

### 文件與介面

- 規格文件同步實際 memory 語意：undo/redo 還原完整狀態快照，而非只還原卡片。
- 修正 demo 顯示文案，使卡片數與分類數符合執行時設定。
- README 新增 npm 安裝、CommonJS、ESM 與瀏覽器使用範例。
- 修正套件 repository URL 格式。

### 發布

- 套件版本由 `0.8.0` 更新為 `0.8.1`。
- 建立 Git tag `v0.8.1`。

## [0.8.0] — 2026-03-30

### 新增

- `peek()`／`peekAll()` 新增冪等快取：同一狀態重複預覽會得到相同目標。
- 方向按鈕可顯示 undo／redo 提示箭頭。

### 修正

- 修正 peek 後實際 navigate 可能前往不同卡片的問題。
- 修正 undo/redo 後未正確清除 peek cache 的問題。
- 改善任意深度下的 redo 方向提示。

### 發布

- 套件版本由 `0.7.1` 更新為 `0.8.0`；Git 歷史中沒有對應 tag。

## [0.7.1] — 2026-03-30

### 新增

- `navigate(dir, targetId)` 支援指定預覽所選中的目標卡，建立 peek→navigate 一致性的基礎。

### 修正

- `allMatches` 改為 lazy getter，並以快照 lockMap 計算，避免後續導航改變舊結果。
- 修正 peek／navigate 的落點一致性。

### 發布

- 套件版本由 `0.7.0` 更新為 `0.7.1`；Git 歷史中沒有對應 tag。

## [0.7.0] — 2026-03-30

### 變更

- 候選池選取由確定性循環改為隨機選取，強化 serendipity。
- 預設起始卡改為隨機，並保留 `startIndex` 作為可控起點。
- 預設 seed 改用 `Date.now()`。

### 發布

- 套件版本由 `0.6.0` 更新為 `0.7.0`；Git 歷史中沒有對應 tag。

## [0.6.0] — 2026-03-28

### 新增

- 新增八方向倒排索引，加速多鎖條件交集查詢。
- 新增圖像預載與 lazy loading 支援。
- 擴充 memory 測試，涵蓋核心完整性與 FIFO 行為。

### 文件

- README 補齊 undo／redo 方法與記憶插件使用方式。

### 發布

- 套件版本由 `0.5.0` 更新為 `0.6.0`；Git 歷史中沒有對應 tag。

## [0.5.0] — 2026-03-27

### 新增

- 新增可設定的值域 `categories`，方向屬性由固定 `{1..8}` 擴展為從 `{1..N}` 取八個相異值。
- 支援 `N > 8` 的部分排列 `P(N, 8)`。

### 變更

- README、概念文件、規格、demo 與驗證規則同步新的可設定值域。

### 發布

- 套件版本由 `0.4.0` 更新為 `0.5.0`；Git 歷史中沒有對應 tag。

## [0.4.0] — 2026-03-26

### 新增

- 新增插件註冊與安裝架構 `DCL.register()`／`DCL.use()`。
- 新增內建 memory plugin，提供 `undo()`、`redo()`、`canUndo()`、`canRedo()`。
- 新增對向方向自動回溯、完整狀態快照與最多 50 步歷史。
- 新增 `reset()`、`getState()` 與完整 memory 測試套件。
- demo 新增 undo／redo 控制、走訪卡片與路徑顯示。

### 變更

- 導航結果改為包含 card、candidates、allMatches、released、lockMap 與 lockOrder 的物件。
- demo 預設卡片數擴充為 100，並改善類別與卡片標籤。

### 發布

- 套件版本由 `0.3.0` 更新為 `0.4.0`；Git 歷史中沒有對應 tag。

## [0.3.0] — 2026-03-26

### 新增

- 套件更名為 `@reichill/dcl`，補上 main、files、homepage、author 與探索相關 keywords。
- 概念文件新增有序維度與同方向漸進細化的未來方向。
- 規格修正下降階乘機率模型，記錄確定性候選排序與模糊匹配權衡。

### 變更

- 公開 API 的導航返回格式開始由單一卡片擴展為結構化結果。
- 改善中英文方向圖示與文件可讀性。

### 發布

- 套件版本由 `0.2.0` 更新為 `0.3.0`；Git 歷史中沒有對應 tag。

## [0.2.0] — 2026-03-25

### 新增

- 首次加入可執行的 DCL 核心演算法、靜態 demo UI、README、MIT License 與 package metadata。
- 建立八方向約束鎖、候選池交集、FIFO 解鎖與卡片生成 prototype。
- 新增中英文概念文件、演算法規格與繁體中文 demo。
- 新增 GitHub Pages 部署 workflow。

### 移除

- 移除早期 Vercel 設定，部署方式改為 GitHub Pages。

## [0.1] — 2026-03-25（文件里程碑）

### 新增

- 建立 DCL 的最初概念、基本規則與方向鎖定模型。

> `0.1` 只存在於規格文件的版本歷史；repository 首次提交時 `package.json` 已是 `0.2.0`。

---

## Git 提交對照

此表涵蓋目前 Git `--all` 歷史中的所有提交。合併提交與不同分支上的重複 release commit 仍保留，
方便日後查核版本來源。

| 版本歸屬 | 日期 | Commit | 摘要 |
|---|---|---|---|
| 0.2.0 | 2026-03-25 | `4e08b90` | 初始核心、規格與 demo UI |
| 0.2.0 | 2026-03-25 | `fe50ca6` | 中英文概念／規格、繁中 demo 與 Pages workflow |
| 0.3.0 | 2026-03-25 | `3e47ee9` | 改善方向圖示 |
| 0.3.0 | 2026-03-25 | `eddd439` | 概念文件加入有序維度與漸進細化方向 |
| 0.3.0 | 2026-03-25 | `ab6903f` | 規格修正機率模型與模糊匹配分析 |
| 0.4.0 | 2026-03-26 | `044bbe0` | 初版記憶功能與 undo UI |
| 0.4.0 | 2026-03-26 | `d354086` | 插件系統與 memory plugin 文件 |
| 0.3.0 | 2026-03-26 | `81c8c45` | 套件更名與結構化 API 返回格式 |
| 0.4.0 | 2026-03-26 | `200ccda` | 完整 undo/redo、規格與測試 |
| 0.4.0 | 2026-03-26 | `7beabd0` | demo 標籤與 100 張卡片 |
| 0.4.0 | 2026-03-26 | `f7a630b` | 完整狀態 undo/redo 與 visited UI |
| 0.4.0 | 2026-03-26 | `c39cf91` | reset 清空記憶歷史 |
| 0.5.0 | 2026-03-27 | `f8b8cb0` | 可設定值域 categories |
| 0.6.0 | 2026-03-28 | `b7a0334` | README 同步 undo/redo 介面 |
| 0.6.0 | 2026-03-28 | `9922b46` | 倒排索引、圖像預載與測試 |
| 0.7.0 | 2026-03-30 | `6031f99` | 分支提交：候選池改為隨機選取 |
| 0.7.0 | 2026-03-30 | `f5b5194` | 合併 PR #1 |
| 0.7.0 | 2026-03-30 | `2848c34` | 文件與核心同步隨機選取、隨機起點 |
| 0.7.0 | 2026-03-30 | `594d6c0` | 版本更新為 0.7.0 |
| 0.7.1 | 2026-03-30 | `90fbc75` | navigate target ID 支援 |
| 0.7.1 | 2026-03-30 | `1b7a5d6` | peek/navigate 一致性與 lazy allMatches；版本更新 |
| 0.8.0 | 2026-03-30 | `28f9884` | peek 與 undo/redo 提示改善 |
| 0.8.0 | 2026-03-30 | `8491e9e` | peek 冪等快取、redo 修正與版本更新 |
| 0.8.1 | 2026-06-24 | `2391b28` | 狀態、索引、LCG 與插件強化 |
| 0.8.1 | 2026-06-24 | `f8f6f37` | memory 測試去除隨機不穩定性 |
| 0.8.1 | 2026-06-24 | `9183765` | 規格同步完整狀態快照語意 |
| 0.8.1 | 2026-06-24 | `6590dd1` | 修正 demo 執行時文案 |
| 0.8.1 | 2026-06-24 | `d058012` | 分支上的 0.8.1 版本更新 |
| 0.8.1 | 2026-06-24 | `9924a36` | 0.8.1 release commit 與 tag |
| 0.8.1 | 2026-06-24 | `6baffdf` | 0.8.1 package repository metadata 修正 |
| 0.8.1 | 2026-06-24 | `fc88a7b` | README 安裝與使用範例 |
| 0.9.0 | 2026-07-06 | `a6c4f22` | seed mixing、驗證與方向錯誤處理 |
| 0.9.0 | 2026-07-06 | `df1cf33` | 0.9.0 release commit 與 tag |
| Unreleased | 2026-07-06 | `1d9db85` | Pages workflow 新增手動觸發 |

[Unreleased]: https://github.com/reidevbx/dcl/compare/v0.9.0...HEAD
[0.9.0]: https://github.com/reidevbx/dcl/compare/v0.8.1...v0.9.0
[0.8.1]: https://github.com/reidevbx/dcl/releases/tag/v0.8.1
