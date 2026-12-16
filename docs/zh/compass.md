# DCL Compass Mode — 2D 動量羅盤導航（Momentum Compass）

> 專為**靈感照片（高維 Embedding）**與**寶可夢卡牌（混合結構向量）**設計的零死路 8 方向空間導航演算法。
> 保留 DCL 的「移動即累積偏好」精神，但以連續幾何與軟性打分取代硬門檻鎖與 FIFO 拆鎖。

---

## 1. 為什麼需要 Compass 模式？

相較於 `mode: 'vector'`（4 條正交 PCA 軸 + 硬半空間門檻鎖 + FIFO 釋放），`compass` 模式解決了實務瀏覽卡牌與照片時的五個核心痛點：

| 問題 | 舊版 `vector` 模式 | 新版 `compass` 模式 |
|---|---|---|
| 走到極值撞牆 | 嚴格 `delta > 0`，到達邊界回傳 `null`（死路） | **沿邊界滑行（Ridge Surfing）**：只要符合篩選的卡 $\ge 2$ 張，**永不回傳 `null`** |
| 2D 羅盤幾何矛盾 | 4 條正交軸硬塞 8 方向，`↗` 與 `↑`/`→` 無關 | **真正 2D 羅盤**：2 條正交軸 $(e_1, e_2)$，`↗` 即 `↑ + →` 的 45° 合成方向 |
| 舊鎖被連坐拆光 | 硬半空間交集過窄時，FIFO 先刪最舊但無辜的鎖 | **2D EMA 動量** $m \leftarrow \gamma m + (1-\gamma)\vec{d}$：平滑累積與自然衰減，永遠有界 $\|m\| \le 1$ |
| 特徵權重被 Z-score 洗掉 | 強制每維 Z-score，稀疏 one-hot 被放大 | 預設 `normalization: 'center'`（只置中不縮放），完整保留自訂特徵權重與 Embedding 幾何 |
| 3×3 預覽效能與重複卡 | `peekAll()` 重複全量排序 8～32 次，可能出現重複卡 | 共用單次距離框架 + 整數索引 top-M，**20,479 張真實寶可夢卡單次滑動 ~8ms**，8 格 100% 不重複 |

---

## 2. 演算法核心（3 個公式）

給定卡片向量 $v_i \in \mathbb{R}^D$（$D \ge 2$）與目前啟用的 2D 導航鏡頭（Lens）一組標準正交軸 $(e_1, e_2)$：

1. **方向與動量融合**：按下方向 $\vec{d} \in \mathbb{R}^2$（單位向量）時，
   $$\hat{u} = \text{normalize}(\vec{d} + \lambda \cdot m), \qquad m_{\text{next}} = \gamma \cdot m + (1 - \gamma) \cdot \vec{d}$$
   由於 $\|m\| \le 1$ 且 $0 \le \lambda < 1$，累積慣性會溫和引導方向，但**永遠不會覆蓋使用者的反向操作**。

2. **無因次目標落點打分**：將每張候選卡 $j \neq c$ 的位移 $v_j - v_c$ 拆為平面內 $\Delta_\parallel(j)$ 與平面外 $\Delta_\perp(j)$（利用畢氏定理 $\|\Delta_\perp\|^2 = \|v_j - v_c\|^2 - \|\Delta_\parallel\|^2$ 零額外投影成本），以局部近鄰中位尺度 $(s_\parallel, s_\perp)$ 無因次化：
   $$\text{cost}(j) = \left\|\frac{\Delta_\parallel(j)}{s_\parallel} - \hat{u}\right\|^2 + \beta \left\|\frac{\Delta_\perp(j)}{s_\perp}\right\|^2 + \text{recencyPenalty}(j)$$
   不論資料是 10 維卡牌向量還是 512 維 CLIP 圖片向量，尺度完全一致。

3. **加權隨機挑選（保留 Serendipity）**：從 `cost` 最低的前 $M$ 張卡中依 Softmax 抽樣：
   $$P(j) \propto \exp\left(-\frac{\text{cost}(j) - \min \text{cost}}{\tau}\right)$$
   最近走過的 $R$ 張卡會加上衰減懲罰，避免在邊界來回鬼打牆，同時在超小資料集（甚至 2 張卡）下也不會造成空集。

---

## 3. 快速上手與完整設定

```js
const DCL = require('@reichill/dcl');

const engine = DCL.create({
  cards,                    // 每張卡需有唯一 id；至少 2 張
  startIndex: 0,            // 可選，預設隨機
  navigation: {
    mode: 'compass',
    vectorize: card => card.vector, // 長度 >= 2 的有限數字陣列

    // --- 以下皆為可選，預設值已對卡牌與照片最佳化 ---
    normalization: 'center', // 'center'（預設，保留權重）| 'zscore' | 'none'
    // axes: [e1, e2],       // 可選：手動指定 2 條語意軸
    // lenses: [[e1, e2], [e3, e4]], // 可選：多組可切換的 2D 視角
    momentum: 0.45,          // [0, 1) 軌跡慣性強度
    decay: 0.6,              // [0, 1) 動量衰減（EMA）
    cohesion: 1.0,           // >= 0   其餘維度風格／屬性連貫性權重
    temperature: 0.35,       // > 0    隨機驚喜度（也接受 selection.temperature）
    recentSize: 8,           // >= 0   防重複冷卻視窗大小
    recentPenalty: 0.05,     // (0, 1] 近期卡抽中權重衰減
    localK: 24,              // >= 1   估計局部步長尺度的近鄰數
    topM: 16,                // >= 1   每步抽樣候選池大小
    selection: { strategy: 'weighted' } // 'weighted' | 'uniform'
  },
  filters: ['type', 'supertype'], // 可選：類別過濾（三桶架構）
  search: ['name']                // 可選：精準跳轉（不區分大小寫）
});

// 掛載記憶插件（undo / redo / peekAll）
// 預設 autoUndo: true（往反方向移動自動 undo）；若希望反方向總是自由探索，可傳 { autoUndo: false }
DCL.use(engine, 'memory');
```

### 主要方法

| 方法 | 說明 |
|---|---|
| `engine.navigate(dir)` | 往 8 方向之一移動，回傳 `{ card, candidates, allMatches, released: [], lockMap: {}, lockOrder: [], momentum: [mx, my], lensIndex }`（含 `memory` 插件時另有 `undone`/`redone`）。只有在 filter 篩到剩 $\le 1$ 張卡時才會回傳 `null`。 |
| `engine.peek(dir)` / `engine.peekAll()` | 非破壞性預覽（需 `memory` 插件）。`peekAll()` 保證周圍 8 格在卡量 $\ge 9$ 時 **100% 不重複**，且緊接著呼叫 `navigate(dir)` 必定落到預覽的那張卡。 |
| `engine.setLens(indexOrPair)` | 切換 2D 導航鏡頭（例如 `engine.setLens(1)` 切到 PC3×PC4，或傳入自訂 `[e1, e2]`）。停留在原卡、重設動量並自動更新 peek 快取。 |
| `engine.getVectorData(cardOrId?)` | 讀取卡片正規化向量與目前鏡頭的 2D 座標 `{ vector, coordinates: [x, y], lensIndex, lensCount }`。省略參數時預設回傳當前卡 `state.cur`。 |
| `engine.setFilter(key, val)` / `clearFilter(key?)` | 類別篩選；成功時清空動量與歷史、在篩選結果內重新起點；無匹配卡時回傳 `null` 且不改變狀態。 |
| `engine.jumpTo(query)` | 精準搜尋跳轉（字串不區分大小寫）；清空篩選、動量與歷史，以目標卡為新起點。 |

---

## 4. 給 `dcl-demo`（寶可夢卡牌／靈感照片）的串接指南

若要從 `dcl-demo/src/lib/dcl.ts` 的 `createVectorEngine` 切換到 `compass` 模式：

1. **只需改 `navigation.mode`**（現有 `navigate` / `peekAll` / `jumpTo` / `undo` / `redo` / `getVectorData` 介面完全相容）：
   ```ts
   const raw = DCL.create({
     cards: opts.cards,
     startIndex: opts.startIndex ?? 0,
     navigation: {
       mode: 'compass',
       vectorize: (card: VectorCard) => card.vector,
       normalization: 'center', // 保留 vector-spec.mjs 的 0..1 與自訂權重！
       momentum: opts.momentum ?? 0.45,
       cohesion: opts.cohesion ?? 1.0,
       temperature: opts.temperature ?? 0.35,
     },
     filters: opts.filters,
     search: opts.search ?? ['name'],
   });
   DCL.use(raw, 'memory'); // 若不希望反方向自動觸發 undo，改為 DCL.use(raw, 'memory', { autoUndo: false })
   ```
2. **特徵向量設計建議**：
   - **寶可夢卡牌**：因為預設是 `'center'`（不再強制 Z-score），你可以放心地把連續戰力參數（`0..1`）和**低權重的類別特徵**（例如屬性 one-hot 乘 `0.25~0.35`）放在同一個向量裡，不需要擔心稀有類別被放大壓過 HP／傷害。若向量本身未縮放（原始 HP `30..340` 混進化階 `0..2`），再手動開 `normalization: 'zscore'`。
   - **靈感照片（CLIP / SigLIP Embedding）**：Embedding 本身已做 L2 正規化，直接用預設 `normalization: 'center'` 即可。高維（$D > 64$）PCA 會自動切換為 $O(nD)$ 無矩陣冪迭代，不會建立 $D \times D$ 共變異數矩陣。
3. **3×3 網格防呆**：
   - 在 `useGridEngine` 中，只要 `cards.length >= 2`（且未篩選到只剩 1 張卡），`peekAll()` 8 格保證全部非 `null` 且卡片不重複，不再出現空格或滑動後卡住的狀況。
   - 若想在 UI 上讓使用者換一組探索維度，只要加一顆按鈕輪切 `engine.setLens((state.lensIndex + 1) % state.lensCount)`，就能在 PC1×PC2、PC3×PC4、PC5×PC6 之間無縫切換。

---

## 5. 實測數據（20,479 張真實寶可夢卡牌）

以 `dcl-demo/worker-pokemon/cards.json`（20,479 張卡、36 維向量），從 `Pikachu` 出發連續按 40 次 `up`：

| 指標 | `mode: 'vector'` | `mode: 'compass'` |
|---|---|---|
| 初始化時間（含 PCA） | 116 ms | **35 ms** |
| 每次滑動（`peekAll()` + `navigate()`） | 55.9 ms | **8.2 ms** |
| 死路次數（40 步） | 18 / 40 | **0 / 40** |
| 預覽空格（`null` 格） | 18 / 320 | **0 / 320** |
| 8 格預覽不重複度 | 不保證 | **8 / 8（100%）** |
| 40 步走訪的不同卡片數 | 撞牆停滯 | **37 / 41** |
