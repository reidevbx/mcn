/**
 * MCN Demo — Interactive 2D Momentum Compass UI (v1.0)
 *
 * Pure static UI over mcn.js using 160 synthetic 4D visual gradient cards.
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
  var i18n = {
    trailEmpty:     body.getAttribute('data-i18n-trail-empty') || 'No trail yet',
    compassIdle:    body.getAttribute('data-i18n-compass-idle') || 'Momentum (0.00, 0.00)',
    compassPoolEmp: body.getAttribute('data-i18n-compass-pool-empty') || 'Click any surrounding card to see scored local neighbors',
    lens:           body.getAttribute('data-i18n-lens') || 'Lens',
    undo:           body.getAttribute('data-i18n-undo') || 'UNDO',
    redo:           body.getAttribute('data-i18n-redo') || 'REDO'
  };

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
    var angle = Math.atan2(my, mx);
    var octant = Math.round(angle / (Math.PI / 4));
    var map = {
      0: '\u2192', 1: '\u2197', 2: '\u2191', 3: '\u2196',
      4: '\u2190', '-4': '\u2190', '-3': '\u2199', '-2': '\u2193', '-1': '\u2198'
    };
    return map[octant] || '\u00B7';
  }

  // Deterministic 160 visual gradient cards (4D vector: warmth, lightness, saturation, contrast)
  function buildVisualCards(count) {
    var s = 20260716;
    function nextRand() {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 0x100000000;
    }
    var cards = [];
    for (var i = 0; i < count; i++) {
      var warmth     = nextRand();
      var lightness  = nextRand();
      var saturation = nextRand();
      var contrast   = nextRand();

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
        hslLabel: hue1 + '° ' + sat1 + '% ' + lig1 + '%',
        meta: 'W' + Math.round(warmth * 9) + ' L' + Math.round(lightness * 9) + ' S' + Math.round(saturation * 9)
      });
    }
    return cards;
  }

  var visualCards = buildVisualCards(160);
  var engine = null;
  var autoUndo = false;
  var TRAIL_MAX = 12;
  var trail = [];
  var visited = {};
  var lastCandidates = [];

  function initEngine() {
    trail = [];
    visited = {};
    lastCandidates = [];
    engine = MCN.create({
      cards: visualCards,
      normalization: 'center',
      momentum: 0.45,
      cohesion: 1.0,
      temperature: 0.35
    });
    MCN.use(engine, 'memory', { autoUndo: autoUndo });
    visited[engine.getState().cur.id] = true;
    updateMemoryBtns();
    render();
  }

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

    render();
    updateMemoryBtns();
  }

  function render() {
    var s = engine.getState();
    renderStatus(s);
    renderNavigator(s.cur);
    renderPool(lastCandidates, s.cur);
    renderHistory(trail, s.cur);
  }

  function renderStatus(s) {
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

    document.getElementById('pool-count').textContent = Object.keys(visited).length + '/' + visualCards.length;
  }

  function renderNavigator(cur) {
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
          '<div class="card-sub" title="' + cur.swatch + '">' +
            '<span class="swatch-full">' + cur.swatch + '</span>' +
            '<span class="swatch-compact">' + cur.hslLabel + '</span>' +
          '</div>';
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

  function renderPool(candidates, cur) {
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

  function updateMemoryBtns() {
    var undoBtn = document.getElementById('undo-btn');
    var redoBtn = document.getElementById('redo-btn');
    if (undoBtn) undoBtn.disabled = !engine.canUndo();
    if (redoBtn) redoBtn.disabled = !engine.canRedo();
  }

  window.cycleLens = function () {
    var s = engine.getState();
    engine.setLens((s.lensIndex + 1) % s.lensCount);
    lastCandidates = [];
    render();
    updateMemoryBtns();
  };

  window.toggleAutoUndo = function (on) {
    autoUndo = !!on;
    initEngine();
  };

  window.undoMCN = function () {
    var result = engine.undo();
    if (!result) return;
    if (trail.length) trail.pop();
    lastCandidates = [];
    render();
    updateMemoryBtns();
  };

  window.redoMCN = function () {
    var prev = engine.getState().cur;
    var result = engine.redo();
    if (!result) return;
    trail.push(cardLabel(prev));
    if (trail.length > TRAIL_MAX) trail.shift();
    lastCandidates = [];
    render();
    updateMemoryBtns();
  };

  window.resetMCN = function () {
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

  initEngine();
})();
