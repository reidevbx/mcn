/**
 * DCL Demo — UI layer
 *
 * Interactive browser demo supporting both:
 *   - Compass Mode (2D Momentum Compass on 160 visual gradient cards)
 *   - Classic Mode (8-direction exact constraint locking + FIFO unlock)
 */
(function () {
  'use strict';

  var GRID = [
    'leftUp', 'up', 'rightUp',
    'left', '__center__', 'right',
    'leftDown', 'down', 'rightDown'
  ];

  var ARROWS = {
    leftUp: '\u2196', up: '\u2191', rightUp: '\u2197',
    left: '\u2190',                  right: '\u2192',
    leftDown: '\u2199', down: '\u2193', rightDown: '\u2198'
  };

  var body = document.body;
  var lang = body.getAttribute('data-lang') === 'zh' ? 'zh' : 'en';

  var i18n = {
    hint:            body.getAttribute('data-i18n-hint') || 'Click any direction to start',
    fifo:            body.getAttribute('data-i18n-fifo') || 'FIFO unlock:',
    poolEmpty:       body.getAttribute('data-i18n-pool-empty') || 'No constraints locked yet',
    trailEmpty:      body.getAttribute('data-i18n-trail-empty') || 'No trail yet',
    poolLblClassic:  body.getAttribute('data-i18n-pool-label-classic') || 'POOL SIZE',
    poolLblCompass:  body.getAttribute('data-i18n-pool-label-compass') || 'VISITED',
    poolTitClassic:  body.getAttribute('data-i18n-pool-title-classic') || 'Candidate Pool',
    poolTitCompass:  body.getAttribute('data-i18n-pool-title-compass') || 'Local Candidates (Top-M Scored)',
    compassIdle:     body.getAttribute('data-i18n-compass-idle') || 'Momentum (0.00, 0.00)',
    compassPoolEmp:  body.getAttribute('data-i18n-compass-pool-empty') || 'Click any surrounding card to see scored local neighbors',
    lens:            body.getAttribute('data-i18n-lens') || 'Lens',
    undo:            body.getAttribute('data-i18n-undo') || 'UNDO',
    redo:            body.getAttribute('data-i18n-redo') || 'REDO',
    footerClassic:   body.getAttribute('data-i18n-footer-classic') || '100 cards · 8 directions · A–T categories',
    footerCompass:   body.getAttribute('data-i18n-footer-compass') || '160 visual cards · 2D Momentum Compass · zero dead ends'
  };

  var COPY = {
    en: {
      compass: {
        title: 'Direction as Intent,<br><span>Zero Dead Ends</span>',
        tagline: 'Explore multidimensional spaces by moving in 8 directions. Compass mode maps 2 orthonormal PCA axes onto a true 2D plane (diagonals blend both axes), accumulates smooth EMA momentum, and surfs boundaries without ever getting stuck.',
        toggleLabel: 'Auto-undo',
        rules: [
          ['RULE 01', 'All 8 directions form a <strong>true 2D compass</strong> — <code>↗</code> blends <code>↑</code> and <code>→</code>, while off-plane dimensions keep visual vibe coherent.'],
          ['RULE 02', 'Each step updates a bounded <strong>EMA momentum</strong> vector — your path softly leans subsequent moves and fades naturally.'],
          ['RULE 03', 'At dataset extremes, <strong>ridge surfing</strong> glides across nearby top-tier cards with recency cooldown — zero dead ends.'],
          ['RULE 04', 'All 8 surrounding previews are <strong>100% distinct</strong>. Click <strong>Switch Lens</strong> to rotate to another PCA axis pair.']
        ]
      },
      classic: {
        title: 'Direction as Filter,<br><span>Movement as Lock</span>',
        tagline: 'A spatial-movement-driven multidimensional filtering algorithm. Each card holds 8 distinct values drawn from {1…N}, one per direction (here N = 20, shown as A–T). Move in any direction to lock that dimension\'s value.',
        toggleLabel: 'Memory',
        rules: [
          ['RULE 01', 'The first move in any direction <strong>locks</strong> that dimension\'s value. Every subsequent step must satisfy all locked constraints.'],
          ['RULE 02', 'Matching cards form a <strong>candidate pool</strong>. Keep moving to randomly pick from the pool.'],
          ['RULE 03', 'Accumulate up to <strong>8 directional</strong> constraints. More locks = smaller intersection = closer to a specific target.'],
          ['RULE 04', 'When no cards match, <strong>FIFO unlock</strong> releases the oldest constraint first. You never get stuck.']
        ]
      }
    },
    zh: {
      compass: {
        title: '方向即意向<br><span>永不走到死路</span>',
        tagline: '以 8 方向移動驅動的多維探索演算法。Compass 模式將兩條正交 PCA 軸映射到真正的 2D 平面（對角線即兩軸合成），以平滑的 EMA 動量累積軌跡偏好，抵達邊界時自動沿脊滑行。',
        toggleLabel: '反方向回退',
        rules: [
          ['規則 01', '8 個方向構成<strong>真正的 2D 羅盤</strong>——<code>↗</code> 就是 <code>↑</code> 與 <code>→</code> 的合成，其餘維度則保持色調與風格連貫。'],
          ['規則 02', '每一步更新有界的 <strong>EMA 動量</strong>，自然記住走過的方向偏好並平滑淡出，不需要粗暴拆鎖。'],
          ['規則 03', '走到極值邊界時會自動<strong>沿脊滑行</strong>，搭配近期冷卻防鬼打牆，保證<strong>永無死路</strong>。'],
          ['規則 04', '周圍 8 格預覽<strong>保證 100% 不重複</strong>。點擊<strong>切換視角</strong>可旋轉到下一組 PCA 軸繼續探索。']
        ]
      },
      classic: {
        title: '方向即篩選<br><span>移動即鎖定</span>',
        tagline: '一種以空間移動行為驅動的多維篩選演算法。每張卡片在 8 個方向各持有一個從 {1…N} 中選出的相異數值（本 demo N = 20，顯示為 A–T）。你往哪個方向移動，就鎖定那個維度的值。',
        toggleLabel: '記憶',
        rules: [
          ['規則 01', '第一次往某方向移動時，該方向的數值被<strong>鎖定</strong>。之後每步都必須符合所有已鎖定條件。'],
          ['規則 02', '符合條件的卡片形成一個<strong>候選池</strong>，持續移動就從池中隨機選取。'],
          ['規則 03', '累積最多 <strong>8 個方向</strong>的條件。鎖定越多，交集越小，越接近特定目標。'],
          ['規則 04', '當條件無交集時，<strong>FIFO 解鎖</strong>——最早鎖定的條件優先釋放，永遠不會卡死。']
        ]
      }
    }
  };

  // --- Display helpers ---
  function categoryLabel(val) {
    var i = val - 1;
    return i < 26 ? String.fromCharCode(65 + i) : 'A' + (i - 25);
  }

  function cardLabel(card) {
    return String(card.id + 1);
  }

  function formatSigned(n) {
    var s = n.toFixed(2);
    return n >= 0 ? '+' + s : s;
  }

  function momentumArrow(mx, my) {
    var mag = Math.sqrt(mx * mx + my * my);
    if (mag < 0.08) return '\u00B7';
    var angle = Math.atan2(my, mx); // -PI..PI, 0 = right, PI/2 = up
    var octant = Math.round(angle / (Math.PI / 4));
    var map = {
      0: '\u2192', 1: '\u2197', 2: '\u2191', 3: '\u2196',
      4: '\u2190', '-4': '\u2190', '-3': '\u2199', '-2': '\u2193', '-1': '\u2198'
    };
    return map[octant] || '\u00B7';
  }

  // --- Synthetic visual gradient cards for Compass mode (160 cards, 4D vector) ---
  function buildVisualCards(count) {
    var s = 20260716;
    function nextRand() {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 0x100000000;
    }
    var cards = [];
    for (var i = 0; i < count; i++) {
      // 4 continuous visual dimensions in [0..1]
      var warmth     = nextRand(); // 0 = cool indigo/cyan -> 1 = warm coral/amber
      var lightness  = nextRand(); // 0 = deep midnight -> 1 = airy pastel
      var saturation = nextRand(); // 0 = muted slate -> 1 = vivid neon
      var contrast   = nextRand(); // 0 = soft monochrome -> 1 = split complementary

      // Map warmth smoothly from cool blue (225°) through teal/violet to warm coral/gold (25°)
      var hue1 = Math.round((230 - warmth * 210 + 360) % 360);
      var hueShift = Math.round(14 + contrast * 78);
      var hue2 = (hue1 + hueShift) % 360;
      var sat1 = Math.round(22 + saturation * 68);
      var sat2 = Math.round(Math.min(95, sat1 + 10));
      var lig1 = Math.round(18 + lightness * 56);
      var lig2 = Math.round(Math.max(12, Math.min(82, lig1 + (contrast - 0.45) * 28)));
      var deg  = Math.round(115 + contrast * 60);

      var color1 = 'hsl(' + hue1 + ', ' + sat1 + '%, ' + lig1 + '%)';
      var color2 = 'hsl(' + hue2 + ', ' + sat2 + '%, ' + lig2 + '%)';

      cards.push({
        id: i,
        vector: [warmth, lightness, saturation, contrast],
        gradient: 'linear-gradient(' + deg + 'deg, ' + color1 + ', ' + color2 + ')',
        swatch: color1,
        meta: 'W' + Math.round(warmth * 9) + ' L' + Math.round(lightness * 9) + ' S' + Math.round(saturation * 9)
      });
    }
    return cards;
  }

  // --- Shared state ---
  var currentMode = 'compass';
  var visualCards = buildVisualCards(160);
  var engine = null;
  var memoryEnabled = false;
  var compassAutoUndo = false;
  var TRAIL_MAX = 12;
  var trail = [];
  var visited = {};
  var lastCandidates = [];

  var toastTimer = null;
  function showToast(msg) {
    var el = document.getElementById('fifo-toast');
    if (!el) return;
    el.textContent = i18n.fifo + ' ' + msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2800);
  }

  function flashUnlocked(dirs) {
    dirs.forEach(function (d) {
      var btn = document.getElementById('db-' + d);
      if (!btn) return;
      btn.classList.add('unlocked-flash');
      setTimeout(function () { btn.classList.remove('unlocked-flash'); }, 500);
    });
  }

  function initEngine(mode) {
    currentMode = mode;
    trail = [];
    visited = {};
    lastCandidates = [];

    if (mode === 'compass') {
      engine = DCL.create({
        cards: visualCards,
        navigation: {
          mode: 'compass',
          vectorize: function (c) { return c.vector; },
          normalization: 'center',
          momentum: 0.45,
          cohesion: 1.0,
          temperature: 0.35
        }
      });
      DCL.use(engine, 'memory', { autoUndo: compassAutoUndo });
      memoryEnabled = true;
    } else {
      engine = DCL.create({ cardCount: 100, categories: 20 });
      memoryEnabled = false;
    }

    visited[engine.getState().cur.id] = true;
    syncModeChrome();
    updateMemoryBtns();
    render();
  }

  function syncModeChrome() {
    var copy = COPY[lang][currentMode];
    var titleEl = document.getElementById('hero-title');
    var tagEl = document.getElementById('hero-tagline');
    var rulesEl = document.getElementById('rules-grid');
    if (titleEl) titleEl.innerHTML = copy.title;
    if (tagEl) tagEl.textContent = copy.tagline;
    if (rulesEl) {
      rulesEl.innerHTML = copy.rules.map(function (r) {
        return '<div class="rule"><div class="rule-num">' + r[0] + '</div><div class="rule-text">' + r[1] + '</div></div>';
      }).join('');
    }

    var tabCompass = document.getElementById('tab-compass');
    var tabClassic = document.getElementById('tab-classic');
    if (tabCompass) tabCompass.className = 'mode-tab' + (currentMode === 'compass' ? ' active' : '');
    if (tabClassic) tabClassic.className = 'mode-tab' + (currentMode === 'classic' ? ' active' : '');

    var poolLabel = document.getElementById('pool-label');
    var poolTitle = document.getElementById('pool-title');
    var footerMeta = document.getElementById('footer-meta');
    if (poolLabel) poolLabel.textContent = currentMode === 'compass' ? i18n.poolLblCompass : i18n.poolLblClassic;
    if (poolTitle) poolTitle.textContent = currentMode === 'compass' ? i18n.poolTitCompass : i18n.poolTitClassic;
    if (footerMeta) footerMeta.textContent = currentMode === 'compass' ? i18n.footerCompass : i18n.footerClassic;

    var lensBtn = document.getElementById('lens-btn');
    var memToggle = document.getElementById('memory-toggle');
    var memLabel = document.getElementById('memory-toggle-label');
    var undoBtn = document.getElementById('undo-btn');
    var redoBtn = document.getElementById('redo-btn');
    var toast = document.getElementById('fifo-toast');

    if (toast) toast.classList.remove('show');
    if (memLabel) memLabel.textContent = copy.toggleLabel;
    if (currentMode === 'compass') {
      if (lensBtn) lensBtn.style.display = '';
      if (memToggle) memToggle.checked = compassAutoUndo;
      if (undoBtn) undoBtn.style.display = '';
      if (redoBtn) redoBtn.style.display = '';
    } else {
      if (lensBtn) lensBtn.style.display = 'none';
      if (memToggle) memToggle.checked = memoryEnabled;
      if (undoBtn) undoBtn.style.display = memoryEnabled ? '' : 'none';
      if (redoBtn) redoBtn.style.display = memoryEnabled ? '' : 'none';
    }
  }

  // --- Navigate ---
  function navigate(dir) {
    var prev = engine.getState().cur;
    visited[prev.id] = true;
    var result = engine.navigate(dir);
    if (!result) return;

    visited[result.card.id] = true;
    lastCandidates = result.candidates || [];

    if (result.undone) {
      if (trail.length) trail.pop();
    } else if (!result.redone) {
      trail.push(cardLabel(prev));
      if (trail.length > TRAIL_MAX) trail.shift();
    }

    if (currentMode === 'classic' && result.released && result.released.length) {
      var msg = result.released.map(function (r) {
        return ARROWS[r.dir] + '=' + categoryLabel(r.val);
      }).join(', ');
      showToast(msg);
      flashUnlocked(result.released.map(function (r) { return r.dir; }));
    }

    render();
    updateMemoryBtns();
  }

  // --- Render ---
  function render() {
    var s = engine.getState();
    var cur = s.cur;

    if (currentMode === 'compass') {
      renderCompassStatus(s);
      renderCompassNavigator(cur);
      renderCompassPool(lastCandidates, cur);
    } else {
      renderClassicLockBar(s.lockOrder, s.lockMap);
      renderPoolCount(s.allMatches.length);
      renderClassicNavigator(cur, s.lockMap, s.lockOrder, s.allMatches);
      renderClassicPool(s.lockOrder, s.allMatches, cur);
    }
    renderHistory(trail, cur);
  }

  function renderPoolCount(text) {
    document.getElementById('pool-count').textContent = text;
  }

  // --- Compass rendering ---
  function renderCompassStatus(s) {
    var bar = document.getElementById('locks-bar');
    bar.innerHTML = '';

    var m = s.momentum || [0, 0];
    var mag = Math.sqrt(m[0] * m[0] + m[1] * m[1]);

    var lensPill = document.createElement('button');
    lensPill.className = 'lens-pill';
    lensPill.textContent = i18n.lens + ' ' + (s.lensIndex + 1) + '/' + s.lensCount;
    lensPill.onclick = function () { window.cycleLens(); };
    bar.appendChild(lensPill);

    if (mag < 0.01) {
      var hint = document.createElement('span');
      hint.className = 'status-hint';
      hint.textContent = i18n.compassIdle;
      bar.appendChild(hint);
    } else {
      var mPill = document.createElement('span');
      mPill.className = 'momentum-pill';
      mPill.textContent = momentumArrow(m[0], m[1]) + ' m=(' + formatSigned(m[0]) + ', ' + formatSigned(m[1]) + ')';
      bar.appendChild(mPill);
    }

    renderPoolCount(Object.keys(visited).length + '/' + visualCards.length);
  }

  function renderCompassNavigator(cur) {
    var nav = document.getElementById('navigator');
    nav.innerHTML = '';
    var peeks = engine.peekAll();

    GRID.forEach(function (key) {
      if (key === '__center__') {
        var el = document.createElement('div');
        el.id = 'current-card';
        el.className = 'compass-card';
        el.style.background = cur.gradient;
        el.innerHTML =
          '<div class="tile-top"><span class="tile-tag">NOW</span><span class="tile-meta">' + cur.meta + '</span></div>' +
          '<div class="card-id">#' + cardLabel(cur) + '</div>' +
          '<div class="card-sub">' + cur.swatch + '</div>';
        nav.appendChild(el);
      } else {
        var p = peeks[key];
        var btn = document.createElement('button');
        var cls = 'dir-btn compass-tile';
        if (p && p.type === 'undo') cls += ' peek-undo';
        else if (p && p.type === 'redo') cls += ' peek-redo';
        btn.className = cls;
        btn.id = 'db-' + key;

        if (p && p.card) {
          btn.style.background = p.card.gradient;
          var badge = p.type === 'undo' ? i18n.undo : (p.type === 'redo' ? i18n.redo : '');
          btn.innerHTML =
            '<div class="tile-top">' +
              '<span class="tile-arrow">' + ARROWS[key] + '</span>' +
              (badge ? '<span class="tile-tag">' + badge + '</span>' : '') +
            '</div>' +
            '<div class="tile-bottom">' +
              '<span class="tile-id">#' + cardLabel(p.card) + '</span>' +
              '<span class="tile-meta">' + p.card.meta + '</span>' +
            '</div>';
        } else {
          btn.innerHTML = '<span class="dir-arrow">' + ARROWS[key] + '</span>';
        }
        btn.onclick = function () { navigate(key); };
        nav.appendChild(btn);
      }
    });
  }

  function renderCompassPool(candidates, cur) {
    var el = document.getElementById('pool-cards');
    if (!candidates.length) {
      el.innerHTML = '<span class="pool-empty">' + i18n.compassPoolEmp + '</span>';
      return;
    }
    el.innerHTML = candidates.slice(0, 16).map(function (c) {
      var cls = 'pool-card pool-swatch';
      if (c.id === cur.id) cls += ' current';
      else if (visited[c.id]) cls += ' visited';
      return '<span class="' + cls + '"><span class="swatch-dot" style="background:' + c.gradient + '"></span>#' + cardLabel(c) + '</span>';
    }).join('');
  }

  // --- Classic rendering ---
  function renderClassicLockBar(lockOrder, lockMap) {
    var bar = document.getElementById('locks-bar');
    bar.innerHTML = '';
    if (!lockOrder.length) {
      bar.innerHTML = '<span class="status-hint">' + i18n.hint + '</span>';
      return;
    }
    lockOrder.forEach(function (d) {
      var tag = document.createElement('span');
      tag.className = 'lock-tag';
      tag.textContent = ARROWS[d] + ' = ' + categoryLabel(lockMap[d]);
      bar.appendChild(tag);
    });
  }

  function renderClassicNavigator(cur, lockMap, lockOrder, allMatches) {
    var nav = document.getElementById('navigator');
    nav.innerHTML = '';

    GRID.forEach(function (key) {
      if (key === '__center__') {
        var el = document.createElement('div');
        el.id = 'current-card';
        var maxDots = Math.min(allMatches.length, 8);
        var pos = 0;
        if (lockOrder.length) {
          for (var p = 0; p < allMatches.length; p++) {
            if (allMatches[p].id === cur.id) { pos = p; break; }
          }
        }
        var dotHtml = '';
        if (maxDots > 1) {
          var dots = [];
          for (var i = 0; i < maxDots; i++) {
            dots.push('<div class="cycle-dot' + (i === pos % maxDots ? ' active' : '') + '"></div>');
          }
          dotHtml = '<div class="cycle-indicator">' + dots.join('') + '</div>';
        }
        el.innerHTML = '<div class="card-id">#' + cardLabel(cur) + '</div>' + dotHtml;
        nav.appendChild(el);
      } else {
        var btn = document.createElement('button');
        var cls = 'dir-btn' + (key in lockMap ? ' locked' : '');
        var peekType = null;
        if (memoryEnabled && engine.peek) {
          var p = engine.peek(key);
          if (p) peekType = p.type;
        }
        if (peekType === 'undo') cls += ' peek-undo';
        else if (peekType === 'redo') cls += ' peek-redo';
        btn.className = cls;
        btn.id = 'db-' + key;

        if (peekType === 'undo') {
          btn.innerHTML = '<span class="dir-arrow">\u21A9</span>';
        } else if (peekType === 'redo') {
          btn.innerHTML = '<span class="dir-arrow">\u21AA</span>';
        } else {
          btn.innerHTML =
            '<span class="dir-arrow">' + ARROWS[key] + '</span>' +
            '<span class="dir-val">' + categoryLabel(cur.attrs[key]) + '</span>';
        }
        btn.onclick = function () { navigate(key); };
        nav.appendChild(btn);
      }
    });
  }

  function renderClassicPool(lockOrder, allMatches, cur) {
    var el = document.getElementById('pool-cards');
    if (!lockOrder.length) {
      el.innerHTML = '<span class="pool-empty">' + i18n.poolEmpty + '</span>';
      return;
    }
    var html = allMatches.slice(0, 24).map(function (c) {
      var cls = 'pool-card';
      if (c.id === cur.id) cls += ' current';
      else if (visited[c.id]) cls += ' visited';
      return '<span class="' + cls + '">' + cardLabel(c) + '</span>';
    }).join('');
    if (allMatches.length > 24) {
      html += '<span class="pool-card">+' + (allMatches.length - 24) + '</span>';
    }
    el.innerHTML = html;
  }

  function renderHistory(trailLabels, cur) {
    var el = document.getElementById('history-inner');
    var display = trailLabels.concat([cardLabel(cur)]);
    if (display.length <= 1) {
      el.innerHTML = '<span class="hist-empty">' + i18n.trailEmpty + '</span>';
      return;
    }
    el.innerHTML = display.map(function (label, i) {
      return (i > 0 ? '<span class="hist-sep">\u203A</span>' : '') +
        '<span class="hist-item' + (i === display.length - 1 ? ' current' : '') + '">#' + label + '</span>';
    }).join('');
  }

  // --- Controls ---
  function updateMemoryBtns() {
    var undoBtn = document.getElementById('undo-btn');
    var redoBtn = document.getElementById('redo-btn');
    if (undoBtn) undoBtn.disabled = !memoryEnabled || !engine.canUndo();
    if (redoBtn) redoBtn.disabled = !memoryEnabled || !engine.canRedo();
  }

  window.switchMode = function (mode) {
    if (mode !== 'compass' && mode !== 'classic') return;
    if (mode === currentMode) return;
    initEngine(mode);
  };

  window.cycleLens = function () {
    if (currentMode !== 'compass' || !engine.setLens) return;
    var s = engine.getState();
    engine.setLens((s.lensIndex + 1) % s.lensCount);
    lastCandidates = [];
    render();
    updateMemoryBtns();
  };

  window.toggleMemory = function (on) {
    if (currentMode === 'compass') {
      compassAutoUndo = !!on;
      initEngine('compass');
      return;
    }
    if (on && !memoryEnabled) {
      DCL.use(engine, 'memory');
      memoryEnabled = true;
      engine.reset();
      trail = [];
      visited = {};
      visited[engine.getState().cur.id] = true;
    } else if (!on && memoryEnabled) {
      initEngine('classic');
      return;
    }
    var undoBtn = document.getElementById('undo-btn');
    var redoBtn = document.getElementById('redo-btn');
    if (undoBtn) undoBtn.style.display = on ? '' : 'none';
    if (redoBtn) redoBtn.style.display = on ? '' : 'none';
    updateMemoryBtns();
    render();
  };

  window.undoDCL = function () {
    if (!memoryEnabled || !engine.undo) return;
    var result = engine.undo();
    if (!result) return;
    if (trail.length) trail.pop();
    lastCandidates = [];
    render();
    updateMemoryBtns();
  };

  window.redoDCL = function () {
    if (!memoryEnabled || !engine.redo) return;
    var prev = engine.getState().cur;
    var result = engine.redo();
    if (!result) return;
    trail.push(cardLabel(prev));
    if (trail.length > TRAIL_MAX) trail.shift();
    lastCandidates = [];
    render();
    updateMemoryBtns();
  };

  window.resetDCL = function () {
    engine.reset();
    trail = [];
    visited = {};
    visited[engine.getState().cur.id] = true;
    lastCandidates = [];
    render();
    updateMemoryBtns();
  };

  window.clearHistory = function () {
    trail = [];
    render();
  };

  // Keyboard navigation (arrows + q/e/z/c diagonals)
  var KEY_DIR = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    q: 'leftUp', e: 'rightUp', z: 'leftDown', c: 'rightDown'
  };
  document.addEventListener('keydown', function (ev) {
    if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA')) return;
    var dir = KEY_DIR[ev.key];
    if (dir) {
      ev.preventDefault();
      navigate(dir);
    }
  });

  // --- Boot ---
  initEngine('compass');
})();
