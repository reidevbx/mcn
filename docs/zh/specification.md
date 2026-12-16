# MCN 演算法規格書（v1.0.0）

**動量羅盤導航（Momentum Compass Navigation）**

---

## 演算法沿革

[DCL](https://github.com/reidevbx/dcl)（Directional Constraint Locking，方向約束鎖定）會隨移動鎖定各維度的條件，以條件的交集縮小候選範圍。MCN（Momentum Compass Navigation，動量羅盤導航）源自 DCL 在實際資料上的驗證與迭代。MCN 把向量投影到二維平面，以移動方向和累積動量為候選項目評分。由於核心數學機制與導航模型都已改變，兩套演算法各自獨立發展。

## 1. 概述

MCN 是一種零依賴、永無死路的 **8 方向空間導航演算法**，專為探索多維向量空間而設計（例如靈感照片的 CLIP／SigLIP Embedding，或寶可夢卡牌等混合結構化屬性資料）。

演算法將資料向量投影到一組由 2 條正交軸構成的 **2D 導航鏡頭（Lens）**，以 8 個真正的 2D 羅盤方向驅動移動，透過**有界 EMA 動量**累積軌跡偏好，並以**無因次目標打分**同時平衡前進方向與其餘維度的風格連貫性。

---

## 2. 數學定義

給定卡片集合 $C$（$|C| = n \ge 2$），每張卡 $i$ 經 `vectorize(card)` 與正規化後對應向量 $v_i \in \mathbb{R}^D$（$D \ge 2$）。

### 2.1 正規化（Normalization）

- `'center'`（預設）：$v_i = x_i - \mu$，只置中不縮放，完整保留使用者設計的特徵權重與 L2 正規化 Embedding 幾何。
- `'zscore'`：$v_{i,j} = (x_{i,j} - \mu_j) / \sigma_j$（若 $\sigma_j \le \epsilon$ 則維持 $1$），適合未縮放的異質數值欄位。
- `'none'`：保留原始向量。

### 2.2 2D 鏡頭與 PCA

一組鏡頭由兩條標準正交單位向量 $(e_1, e_2)$ 構成（滿足 $\|e_1\| = \|e_2\| = 1,\ e_1 \cdot e_2 = 0$）。每張卡在目前鏡頭的 2D 座標為：

$$p_i = (v_i \cdot e_1,\ v_i \cdot e_2) \in \mathbb{R}^2$$

未指定 `axes` 或 `lenses` 時，初始化以確定性冪迭代自動萃取最多 $\min(2\lfloor D/2\rfloor, 6)$ 條主成分軸並兩兩配對成鏡頭（`PC1×PC2`、`PC3×PC4`、`PC5×PC6`）：
- 當 $D \le 64$ 且 $D < n$：建構對稱共變異數矩陣 $C = \frac{1}{n}X^T X$ 進行冪迭代。
- 當 $D > 64$：採用無矩陣 $O(nD)$ 冪迭代 $w = \frac{1}{n}X^T(Xv)$，避免高維 Embedding 佔用 $O(D^2)$ 記憶體與時間。

### 2.3 8 方向單位向量與 EMA 動量

8 個方向直接對應單位圓上的 45° 單位向量 $\vec{d} \in \mathbb{R}^2$：
- 正交方向：`right = (1, 0)`、`left = (-1, 0)`、`up = (0, 1)`、`down = (0, -1)`
- 對角方向：`rightUp = (1/√2, 1/√2)`、`leftUp = (-1/√2, 1/√2)`、`rightDown = (1/√2, -1/√2)`、`leftDown = (-1/√2, -1/√2)`

引擎維護當前卡片 $c$、2D 動量向量 $m \in \mathbb{R}^2$（初值 $(0, 0)$，恆滿足 $\|m\| \le 1$）、目前鏡頭索引 `lensIndex` 與最近造訪佇列 `recent`（長度上限 $R$）。按下方向 $\vec{d}$ 時：

$$\hat{u} = \text{normalize}(\vec{d} + \lambda \cdot m), \qquad m_{\text{next}} = \gamma \cdot m + (1 - \gamma) \cdot \vec{d}$$

其中 $\lambda \in [0, 1)$（預設 `0.45`）為慣性權重，$\gamma \in [0, 1)$（預設 `0.6`）為衰減因子。由於 $\|m\| \le 1$ 且 $\lambda < 1$，舊動量永遠無法反轉使用者的明確反向點擊。

### 2.4 無因次目標落點打分與抽樣

對每個符合 `filterMap` 的候選卡 $j \neq c$，將位移 $v_j - v_c$ 分解為：
- 平面內位移：$\Delta_\parallel(j) = p_j - p_c$
- 平面外正交位移平方（畢氏定理）：$\|\Delta_\perp(j)\|^2 = \max\big(0,\ \|v_j - v_c\|^2 - \|\Delta_\parallel(j)\|^2\big)$

取離 $c$ 最近的 $K$ 張卡計算非零位移中位尺度 $(s_\parallel, s_\perp)$，定義無因次代價函數：

$$\text{cost}(j) = \left\|\frac{\Delta_\parallel(j)}{s_\parallel} - \hat{u}\right\|^2 + \beta \left\|\frac{\Delta_\perp(j)}{s_\perp}\right\|^2 + \text{recencyCost}(j)$$

其中若 $s_\perp \le \epsilon$（例如純 2D 資料集），第二項自動為 $0$；近期造訪佇列中的卡加上衰減懲罰 $\text{recencyCost}(j) = (-\tau \ln \eta)\cdot\left(1 - \frac{\text{age}}{R + 1}\right)$。

最後從 `cost` 最低的前 $M$ 張卡依 Softmax 抽樣：

$$P(j) \propto \exp\left(-\frac{\text{cost}(j) - \min \text{cost}}{\tau}\right)$$

---

## 3. 核心性質

| 性質 | 保證 |
|---|---|
| **零死路（Ridge Surfing）** | 只要符合 `filterMap` 的卡片數 $\ge 2$，`navigate(dir)` 恆不回傳 `null`；在極值邊界自動於頂端同級卡之間滑行。 |
| **真實 2D 幾何** | 對角線即兩條主軸的 45° 合成向量，3×3 網格形成連貫的 2D 探索平面。 |
| **尺度無關性** | 經 $(s_\parallel, s_\perp)$ 無因次化，同一組預設參數同時適用 4D～512D+ 向量。 |
| **8 格預覽不重複** | 掛載 `memory` 插件時，`peekAll()` 在可用卡數 $\ge 9$ 時保證 8 格完全不重複且與 `navigate(dir)` 100% 一致。 |
| **回退預覽保留** | `memory` 插件隨 `undo()`／`redo()` 一併保存與還原該節點的 `peekCache`／`peekAllCache` 快照並同步 `dirHint`，回退後畫面不重洗、再滑不換卡。 |

---

## 4. API 規格

### `MCN.create(opts)`

| 選項 | 型別 | 預設 | 說明 |
|---|---|---|---|
| `cards` | `Array<{ id, vector?, ... }>` | 必填 | 至少 2 張卡，每張卡需有唯一 `id` |
| `vectorize` | `(card) => number[]` | `c => c.vector` | 回傳長度 $\ge 2$ 的有限數字陣列 |
| `startIndex` | `number` | 隨機 | 起始卡片索引 |
| `normalization` | `'center' \| 'zscore' \| 'none'` | `'center'` | 向量正規化方式 |
| `axes` / `lenses` | `[e1, e2]` / `[e1, e2][]` | 自動 PCA | 自訂 2D 導航軸（自動 Gram-Schmidt 正交化） |
| `momentum` | `number` `[0, 1)` | `0.45` | 軌跡慣性強度 $\lambda$ |
| `decay` | `number` `[0, 1)` | `0.6` | EMA 衰減係數 $\gamma$ |
| `cohesion` | `number` `>= 0` | `1.0` | 平面外相似度權重 $\beta$ |
| `temperature` | `number` `> 0` | `0.35` | Softmax 隨機度 $\tau$ |
| `recentSize` | `number` `>= 0` | `8` | 近期防重複冷卻視窗 $R$ |
| `recentPenalty` | `number` `(0, 1]` | `0.05` | 近期卡抽中權重衰減係數 $\eta$ |
| `localK` | `number` `>= 1` | `24` | 估計局部尺度的近鄰數（未指定時隨篩選卡數自適應） |
| `topM` | `number` `>= 1` | `16` | 抽樣候選池上限 $M$ |
| `strategy` | `'weighted' \| 'uniform'` | `'weighted'` | 候選池抽樣策略 |
| `filters` | `string[]` | `[]` | 啟用 `setFilter` / `clearFilter` 的欄位名 |
| `search` | `string[]` | `[]` | 啟用 `jumpTo` 的欄位名 |

*(上述導航選項亦可巢狀傳入 `opts.navigation` 中以相容舊呼叫格式。)*

### 引擎方法與 `memory` 插件

- `engine.navigate(dir)` → `{ card, candidates, allMatches, momentum, lensIndex }`（含 `memory` 插件時另有 `undone`, `redone`）
- `engine.getState()` → `{ cur, momentum, lensIndex, lensCount, filterMap?, allMatches }`
- `engine.setLens(indexOrPair)` → 切換 2D 鏡頭、重設動量並更新預覽快取
- `engine.getVectorData(cardOrId?)` → `{ vector, coordinates: [x, y], lensIndex, lensCount }`（省略參數預設 `state.cur`）
- `engine.setFilter(key, val)` / `engine.clearFilter(key?)` / `engine.jumpTo(query)` / `engine.reset()`
- `MCN.use(engine, 'memory', { autoUndo?: boolean })` → 新增 `undo()`, `redo()`, `canUndo()`, `canRedo()`, `peek(dir)`, `peekAll()`（最多 50 步歷史；`autoUndo` 預設 `true`）

---

## 5. 複雜度與實測

- **初始化**：$O(nD^2)$（$D \le 64$）或 $O(nD \cdot \text{iters})$（$D > 64$）
- **單次滑動（`peekAll()` + `navigate()`）**：距離框架每步只算一次 $O(nD)$，8 方向共用且採固定長度 `topM` 緩衝免全量排序。
- **實測（20,479 張真實寶可夢卡牌、36 維向量）**：初始化 `35 ms`，單次 `peekAll() + navigate()` 平均 **`8.2 ms`**，連續 40 步同方向 **0 死路**、8 格預覽 **100% 不重複**。
