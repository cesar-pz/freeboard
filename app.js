/* Freeboard — a minimal classroom whiteboard.
   Coordinates are stored relative to the board origin (0,0 = center of the
   board), so drawings stay centered when the window is resized and the PNG
   export is always centered on the origin. */

(function () {
  'use strict';

  var stage  = document.getElementById('stage');
  var canvas = document.getElementById('board');
  var ctx    = canvas.getContext('2d');

  var FONT = "'Comfortaa', ui-rounded, system-ui, sans-serif";
  var LINE_HEIGHT = 1.35;
  var TEXT_SIZE = { 2: 16, 4: 24, 8: 36, 16: 56 };
  var EXPORT_SCALE = 2;
  // Notepad export layout (world px, before EXPORT_SCALE)
  var NOTE = { size: 16, line: 1.5, pad: 40, head: 13, gap: 16, muted: '#8a8a86' };

  var W = 0, H = 0, DPR = 1;
  var MAX_PAGES = 12;

  // Each page is its own board with an independent undo/redo history. Tools,
  // colour, width and the origin toggle are shared across every page.
  function makePage() {
    return { objects: [], history: [], future: [] };
  }

  var state = {
    tool: 'pen',
    color: '#111111',
    width: 4,
    pages: [makePage()],
    current: 0,
    showOrigin: true,
    originAutoHidden: false,
    draft: null,
    editor: null
  };

  function page() { return state.pages[state.current]; }

  /* ------------------------------------------------------------------ *
   * Canvas sizing
   * ------------------------------------------------------------------ */

  function resize() {
    var w = Math.round(stage.clientWidth);
    var h = Math.round(stage.clientHeight);
    // A hidden or backgrounded tab reports a 0x0 viewport; keep the last known
    // size so stored coordinates stay meaningful.
    if (!w || !h) return;
    DPR = Math.max(1, window.devicePixelRatio || 1);
    W = w;
    H = h;
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    render();
  }

  function toWorld(e) {
    var r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left - W / 2, y: e.clientY - r.top - H / 2 };
  }

  /* ------------------------------------------------------------------ *
   * Rendering
   * ------------------------------------------------------------------ */

  function drawObject(c, o) {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = o.color;
    c.fillStyle = o.color;
    c.lineWidth = o.width;

    if (o.type === 'path') {
      if (o.points.length === 1) {
        c.beginPath();
        c.arc(o.points[0].x, o.points[0].y, o.width / 2, 0, Math.PI * 2);
        c.fill();
        return;
      }
      c.beginPath();
      c.moveTo(o.points[0].x, o.points[0].y);
      for (var i = 1; i < o.points.length; i++) c.lineTo(o.points[i].x, o.points[i].y);
      if (o.fill) { c.fillStyle = o.fill; c.fill(); }
      c.stroke();
    } else if (o.type === 'line') {
      c.beginPath();
      c.moveTo(o.x1, o.y1);
      c.lineTo(o.x2, o.y2);
      c.stroke();
    } else if (o.type === 'rect') {
      c.beginPath();
      c.rect(o.x, o.y, o.w, o.h);
      if (o.fill) { c.fillStyle = o.fill; c.fill(); }
      c.stroke();
    } else if (o.type === 'circle') {
      if (o.r <= 0) return;
      c.beginPath();
      c.arc(o.cx, o.cy, o.r, 0, Math.PI * 2);
      if (o.fill) { c.fillStyle = o.fill; c.fill(); }
      c.stroke();
    } else if (o.type === 'text') {
      c.font = o.size + 'px ' + FONT;
      c.textBaseline = 'top';
      var lines = o.text.split('\n');
      // half-leading, so canvas text lands exactly where the editor showed it
      var lead = o.size * (LINE_HEIGHT - 1) / 2;
      for (var j = 0; j < lines.length; j++) {
        c.fillText(lines[j], o.x, o.y + lead + j * o.size * LINE_HEIGHT);
      }
    }
  }

  function drawOrigin(c) {
    var span = 28;
    c.save();
    c.lineWidth = 1;
    c.strokeStyle = '#ededea';
    c.beginPath();
    c.moveTo(-W / 2, 0); c.lineTo(W / 2, 0);
    c.moveTo(0, -H / 2); c.lineTo(0, H / 2);
    c.stroke();
    c.lineWidth = 1.25;
    c.strokeStyle = '#a9a9a3';
    var gap = 9;
    c.beginPath();
    c.moveTo(-span, 0); c.lineTo(-gap, 0);
    c.moveTo(gap, 0);   c.lineTo(span, 0);
    c.moveTo(0, -span); c.lineTo(0, -gap);
    c.moveTo(0, gap);   c.lineTo(0, span);
    c.stroke();
    c.beginPath();
    c.arc(0, 0, 4.5, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  function drawScene(c, opts) {
    var objs = (opts.page || page()).objects;
    c.save();
    c.fillStyle = '#ffffff';
    c.fillRect(-W / 2, -H / 2, W, H);
    if (opts.origin) drawOrigin(c);
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o._erasing) continue;
      drawObject(c, o);
    }
    if (opts.draft && state.draft) drawObject(c, state.draft);
    c.restore();
  }

  function render() {
    ctx.setTransform(DPR, 0, 0, DPR, Math.round(W / 2) * DPR, Math.round(H / 2) * DPR);
    ctx.clearRect(-W / 2, -H / 2, W, H);
    drawScene(ctx, { origin: state.showOrigin, draft: true });
  }

  /* ------------------------------------------------------------------ *
   * History
   * ------------------------------------------------------------------ */

  function commit(entry) {
    page().history.push(entry);
    page().future.length = 0;
    syncHistoryButtons();
  }

  function addObject(o) {
    var index = page().objects.length;
    page().objects.push(o);
    commit({ type: 'add', index: index, items: [o] });
    autoHideOrigin();
  }

  function removeObjects(list) {
    // list: array of objects currently in the scene
    if (!list.length) return;
    var removed = [];
    for (var i = 0; i < list.length; i++) {
      var idx = page().objects.indexOf(list[i]);
      if (idx !== -1) removed.push({ index: idx, obj: list[i] });
    }
    if (!removed.length) return;
    removed.sort(function (a, b) { return b.index - a.index; });
    for (var j = 0; j < removed.length; j++) page().objects.splice(removed[j].index, 1);
    removed.sort(function (a, b) { return a.index - b.index; });
    commit({ type: 'remove', items: removed });
  }

  function undo() {
    var e = page().history.pop();
    if (!e) return;
    if (e.type === 'add') {
      page().objects.splice(e.index, e.items.length);
    } else if (e.type === 'fill') {
      e.obj.fill = e.prev;
    } else {
      for (var i = 0; i < e.items.length; i++) {
        page().objects.splice(e.items[i].index, 0, e.items[i].obj);
      }
    }
    page().future.push(e);
    syncHistoryButtons();
    render();
  }

  function redo() {
    var e = page().future.pop();
    if (!e) return;
    if (e.type === 'add') {
      var args = [e.index, 0].concat(e.items);
      Array.prototype.splice.apply(page().objects, args);
    } else if (e.type === 'fill') {
      e.obj.fill = e.next;
    } else {
      for (var i = e.items.length - 1; i >= 0; i--) {
        page().objects.splice(e.items[i].index, 1);
      }
    }
    page().history.push(e);
    syncHistoryButtons();
    render();
  }

  function syncHistoryButtons() {
    undoBtn.disabled = page().history.length === 0;
    redoBtn.disabled = page().future.length === 0;
  }

  function autoHideOrigin() {
    if (state.showOrigin && !state.originAutoHidden) {
      state.originAutoHidden = true;
      setOrigin(false);
    }
  }

  /* ------------------------------------------------------------------ *
   * Hit testing (eraser)
   * ------------------------------------------------------------------ */

  function distToSegment(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    var len2 = dx * dx + dy * dy;
    var t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    var qx = x1 + t * dx, qy = y1 + t * dy;
    return Math.hypot(px - qx, py - qy);
  }

  function hits(o, p) {
    var tol = Math.max(8, o.width / 2 + 6);
    if (o.type === 'path') {
      var pts = o.points;
      if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= tol;
      for (var i = 1; i < pts.length; i++) {
        if (distToSegment(p.x, p.y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= tol) return true;
      }
      return false;
    }
    if (o.type === 'line') return distToSegment(p.x, p.y, o.x1, o.y1, o.x2, o.y2) <= tol;
    if (o.type === 'rect') {
      var x1 = Math.min(o.x, o.x + o.w), x2 = Math.max(o.x, o.x + o.w);
      var y1 = Math.min(o.y, o.y + o.h), y2 = Math.max(o.y, o.y + o.h);
      var edges = [[x1, y1, x2, y1], [x2, y1, x2, y2], [x2, y2, x1, y2], [x1, y2, x1, y1]];
      for (var e = 0; e < 4; e++) {
        if (distToSegment(p.x, p.y, edges[e][0], edges[e][1], edges[e][2], edges[e][3]) <= tol) return true;
      }
      return false;
    }
    if (o.type === 'circle') return Math.abs(Math.hypot(p.x - o.cx, p.y - o.cy) - o.r) <= tol;
    if (o.type === 'text') {
      return p.x >= o.x - 4 && p.x <= o.x + o.w + 4 && p.y >= o.y - 4 && p.y <= o.y + o.h + 4;
    }
    return false;
  }

  function topHit(p) {
    for (var i = page().objects.length - 1; i >= 0; i--) {
      var o = page().objects[i];
      if (!o._erasing && hits(o, p)) return o;
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Fill (interior hit testing)
   * ------------------------------------------------------------------ */

  function pointInPolygon(p, pts) {
    var inside = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var yi = pts[i].y, yj = pts[j].y;
      if ((yi > p.y) !== (yj > p.y)) {
        var x = (pts[j].x - pts[i].x) * (p.y - yi) / (yj - yi) + pts[i].x;
        if (p.x < x) inside = !inside;
      }
    }
    return inside;
  }

  // Only closed shapes have an interior to fill: rectangles, circles, and pen
  // paths of three or more points (treated as an implicitly closed polygon).
  function inside(o, p) {
    if (o.type === 'rect') {
      var x1 = Math.min(o.x, o.x + o.w), x2 = Math.max(o.x, o.x + o.w);
      var y1 = Math.min(o.y, o.y + o.h), y2 = Math.max(o.y, o.y + o.h);
      return p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2;
    }
    if (o.type === 'circle') return Math.hypot(p.x - o.cx, p.y - o.cy) <= o.r;
    if (o.type === 'path' && o.points.length >= 3) return pointInPolygon(p, o.points);
    return false;
  }

  function fillAt(p) {
    var target = null;
    for (var i = page().objects.length - 1; i >= 0; i--) {
      var o = page().objects[i];
      if (!o._erasing && inside(o, p)) { target = o; break; }
    }
    if (!target || target.fill === state.color) return;
    commit({ type: 'fill', obj: target, prev: target.fill, next: state.color });
    target.fill = state.color;
    render();
  }

  /* ------------------------------------------------------------------ *
   * Pointer interaction
   * ------------------------------------------------------------------ */

  var drag = null;

  function makeShape(tool, a, b, shift) {
    var base = { color: state.color, width: state.width };
    var dx = b.x - a.x, dy = b.y - a.y;

    if (tool === 'line') {
      var end = { x: b.x, y: b.y };
      if (shift) {
        var ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        var len = Math.hypot(dx, dy);
        end = { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
      }
      return Object.assign(base, { type: 'line', x1: a.x, y1: a.y, x2: end.x, y2: end.y });
    }
    if (tool === 'rect' || tool === 'square') {
      var w = dx, h = dy;
      if (tool === 'square' || shift) {
        var side = Math.max(Math.abs(dx), Math.abs(dy));
        w = (dx < 0 ? -side : side);
        h = (dy < 0 ? -side : side);
      }
      return Object.assign(base, { type: 'rect', x: a.x, y: a.y, w: w, h: h });
    }
    // circle: click the centre, drag outwards
    return Object.assign(base, { type: 'circle', cx: a.x, cy: a.y, r: Math.hypot(dx, dy) });
  }

  canvas.addEventListener('pointerdown', function (e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (state.editor) { commitEditor(); return; }
    closePanel();

    var p = toWorld(e);

    if (state.tool === 'text') {
      openEditor(p);
      return;
    }

    if (state.tool === 'fill') {
      fillAt(p);
      return;
    }

    canvas.setPointerCapture(e.pointerId);

    if (state.tool === 'eraser') {
      drag = { tool: 'eraser', erased: [] };
      eraseAt(p);
      render();
      return;
    }

    if (state.tool === 'pen') {
      state.draft = { type: 'path', color: state.color, width: state.width, points: [p] };
      drag = { tool: 'pen' };
    } else {
      drag = { tool: state.tool, start: p };
      state.draft = makeShape(state.tool, p, p, e.shiftKey);
    }
    render();
  });

  canvas.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var p = toWorld(e);

    if (drag.tool === 'eraser') {
      eraseAt(p);
    } else if (drag.tool === 'pen') {
      var pts = state.draft.points;
      var last = pts[pts.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) < 0.8) return;
      pts.push(p);
    } else {
      state.draft = makeShape(drag.tool, drag.start, p, e.shiftKey);
    }
    render();
  });

  function eraseAt(p) {
    var o = topHit(p);
    if (o) {
      o._erasing = true;
      drag.erased.push(o);
    }
  }

  function endDrag() {
    if (!drag) return;
    var d = drag;
    drag = null;

    if (d.tool === 'eraser') {
      for (var i = 0; i < d.erased.length; i++) delete d.erased[i]._erasing;
      removeObjects(d.erased);
      render();
      return;
    }

    var o = state.draft;
    state.draft = null;
    if (o) {
      var meaningful =
        (o.type === 'path') ||
        (o.type === 'line' && Math.hypot(o.x2 - o.x1, o.y2 - o.y1) > 2) ||
        (o.type === 'rect' && Math.abs(o.w) > 2 && Math.abs(o.h) > 2) ||
        (o.type === 'circle' && o.r > 2);
      if (meaningful) addObject(o);
    }
    render();
  }

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  /* ------------------------------------------------------------------ *
   * Text boxes
   * ------------------------------------------------------------------ */

  function measureText(text, size) {
    var m = document.createElement('canvas').getContext('2d');
    m.font = size + 'px ' + FONT;
    var lines = text.split('\n');
    var w = 0;
    for (var i = 0; i < lines.length; i++) w = Math.max(w, m.measureText(lines[i]).width);
    return { w: w, h: lines.length * size * LINE_HEIGHT };
  }

  function openEditor(p) {
    var size = TEXT_SIZE[state.width] || 24;
    var ta = document.createElement('textarea');
    ta.className = 'text-input';
    ta.rows = 1;
    ta.placeholder = 'Type…';
    ta.spellcheck = false;
    ta.style.left = (W / 2 + p.x) + 'px';
    ta.style.top = (H / 2 + p.y) + 'px';
    ta.style.fontSize = size + 'px';
    ta.style.color = state.color;
    stage.appendChild(ta);

    state.editor = { el: ta, x: p.x, y: p.y, size: size, color: state.color };

    function autosize() {
      var m = measureText(ta.value || ta.placeholder, size);
      ta.style.width = Math.ceil(m.w + size * 0.6) + 'px';
      ta.style.height = Math.ceil(m.h) + 'px';
    }
    autosize();
    ta.addEventListener('input', autosize);
    ta.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); commitEditor(); }
      if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); commitEditor(); }
      ev.stopPropagation();
    });
    ta.addEventListener('blur', commitEditor);
    setTimeout(function () { ta.focus(); }, 0);
  }

  function commitEditor() {
    var ed = state.editor;
    if (!ed) return;
    state.editor = null;
    var text = ed.el.value.replace(/\s+$/, '');
    ed.el.removeEventListener('blur', commitEditor);
    ed.el.remove();
    if (text) {
      var m = measureText(text, ed.size);
      addObject({
        type: 'text', color: ed.color, width: state.width,
        x: ed.x, y: ed.y, size: ed.size, text: text, w: m.w, h: m.h
      });
    }
    render();
  }

  /* ------------------------------------------------------------------ *
   * Toolbar
   * ------------------------------------------------------------------ */

  var toolbar   = document.getElementById('toolbar');
  var undoBtn   = document.getElementById('undoBtn');
  var redoBtn   = document.getElementById('redoBtn');
  var originBtn = document.getElementById('originBtn');
  var clearBtn  = document.getElementById('clearBtn');
  var saveBtn   = document.getElementById('saveBtn');
  var customSwatch = document.getElementById('customSwatch');
  var rgbPanel  = document.getElementById('rgbPanel');

  function setActive(selector, el) {
    var nodes = toolbar.querySelectorAll(selector);
    for (var i = 0; i < nodes.length; i++) nodes[i].classList.toggle('is-on', nodes[i] === el);
  }

  function setTool(tool) {
    if (state.editor) commitEditor();
    state.tool = tool;
    setActive('.tool', toolbar.querySelector('.tool[data-tool="' + tool + '"]'));
    canvas.className = 't-' + tool;
  }

  function setColor(color, sourceEl) {
    state.color = color;
    setActive('.swatch', sourceEl || null);
    customSwatch.style.setProperty('--c', color);
    syncRgbInputs(color);
  }

  function setWidth(w, el) {
    state.width = w;
    setActive('.dot', el);
  }

  function setOrigin(on) {
    state.showOrigin = on;
    originBtn.classList.toggle('is-on', on);
    originBtn.setAttribute('aria-pressed', String(on));
    render();
  }

  toolbar.addEventListener('click', function (e) {
    var btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.tool) setTool(btn.dataset.tool);
    else if (btn.dataset.width) setWidth(Number(btn.dataset.width), btn);
    else if (btn.dataset.color) { setColor(btn.dataset.color, btn); closePanel(); }
  });

  customSwatch.addEventListener('click', function () {
    var open = rgbPanel.hasAttribute('hidden');
    if (open) {
      rgbPanel.removeAttribute('hidden');
      customSwatch.setAttribute('aria-expanded', 'true');
      setActive('.swatch', customSwatch);
      state.color = hexInput.value;
    } else {
      closePanel();
    }
  });

  function closePanel() {
    rgbPanel.setAttribute('hidden', '');
    customSwatch.setAttribute('aria-expanded', 'false');
  }

  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  originBtn.addEventListener('click', function () {
    state.originAutoHidden = true;
    setOrigin(!state.showOrigin);
  });

  clearBtn.addEventListener('click', function () {
    if (!page().objects.length) return;
    if (!window.confirm('Clear the whole board?')) return;
    removeObjects(page().objects.slice());
    render();
  });

  saveBtn.addEventListener('click', download);

  /* ------------------------------------------------------------------ *
   * Pages
   * ------------------------------------------------------------------ */

  var pageTabs = document.getElementById('pageTabs');
  var addBtn   = document.getElementById('addPageBtn');
  var delBtn   = document.getElementById('delPageBtn');

  function renderPages() {
    pageTabs.innerHTML = '';
    for (var i = 0; i < state.pages.length; i++) {
      var t = document.createElement('button');
      t.className = 'pagetab' + (i === state.current ? ' is-on' : '');
      t.textContent = String(i + 1);
      t.dataset.page = i;
      t.title = 'Page ' + (i + 1);
      t.setAttribute('aria-label', 'Page ' + (i + 1));
      pageTabs.appendChild(t);
    }
    addBtn.disabled = state.pages.length >= MAX_PAGES;
    delBtn.disabled = state.pages.length <= 1;
  }

  function leaveCurrentPage() {
    if (state.editor) commitEditor();
    if (drag) endDrag();
    state.draft = null;
  }

  function switchPage(i) {
    if (i < 0 || i >= state.pages.length || i === state.current) return;
    leaveCurrentPage();
    state.current = i;
    renderPages();
    syncHistoryButtons();
    render();
  }

  function addPage() {
    if (state.pages.length >= MAX_PAGES) return;
    leaveCurrentPage();
    state.pages.push(makePage());
    state.current = state.pages.length - 1;
    renderPages();
    syncHistoryButtons();
    render();
  }

  function deletePage() {
    if (state.pages.length <= 1) return;
    if (page().objects.length &&
        !window.confirm('Delete page ' + (state.current + 1) + '?')) return;
    leaveCurrentPage();
    state.pages.splice(state.current, 1);
    if (state.current >= state.pages.length) state.current = state.pages.length - 1;
    renderPages();
    syncHistoryButtons();
    render();
  }

  pageTabs.addEventListener('click', function (e) {
    var t = e.target.closest('.pagetab');
    if (t) switchPage(Number(t.dataset.page));
  });
  addBtn.addEventListener('click', addPage);
  delBtn.addEventListener('click', deletePage);

  /* ------------------------------------------------------------------ *
   * Notepad
   * ------------------------------------------------------------------ */

  var notesBtn = document.getElementById('notesBtn');
  var notepad  = document.getElementById('notepad');
  var noteText = document.getElementById('noteText');

  function setNotes(open) {
    notepad.hidden = !open;
    notesBtn.classList.toggle('is-on', open);
    notesBtn.setAttribute('aria-pressed', String(open));
    if (open) noteText.focus();
  }

  notesBtn.addEventListener('click', function () { setNotes(notepad.hidden); });
  document.getElementById('noteClose').addEventListener('click', function () { setNotes(false); });

  /* ------------------------------------------------------------------ *
   * RGB picker
   * ------------------------------------------------------------------ */

  var sr = document.getElementById('sr'), sg = document.getElementById('sg'), sb = document.getElementById('sb');
  var nr = document.getElementById('nr'), ng = document.getElementById('ng'), nb = document.getElementById('nb');
  var hexInput = document.getElementById('hex');
  var rgbPreview = document.getElementById('rgbPreview');

  function clamp255(v) { v = parseInt(v, 10); return isNaN(v) ? 0 : Math.max(0, Math.min(255, v)); }
  function toHex(r, g, b) {
    return '#' + [r, g, b].map(function (v) { return v.toString(16).padStart(2, '0'); }).join('');
  }
  function fromHex(h) {
    var m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function applyRgb(r, g, b, skipHex) {
    sr.value = nr.value = r;
    sg.value = ng.value = g;
    sb.value = nb.value = b;
    var hex = toHex(r, g, b);
    if (!skipHex) hexInput.value = hex;
    rgbPreview.style.background = hex;
    customSwatch.style.setProperty('--c', hex);
    state.color = hex;
    setActive('.swatch', customSwatch);
  }

  function syncRgbInputs(hex) {
    var rgb = fromHex(hex);
    if (!rgb) return;
    sr.value = nr.value = rgb[0];
    sg.value = ng.value = rgb[1];
    sb.value = nb.value = rgb[2];
    hexInput.value = hex;
    rgbPreview.style.background = hex;
  }

  function readRgb() { return [clamp255(nr.value), clamp255(ng.value), clamp255(nb.value)]; }

  function bindPair(slider, number) {
    slider.addEventListener('input', function () {
      number.value = slider.value;
      var c = readRgb();
      applyRgb(c[0], c[1], c[2]);
    });
    number.addEventListener('input', function () {
      slider.value = clamp255(number.value);
      var c = readRgb();
      applyRgb(c[0], c[1], c[2]);
    });
  }
  bindPair(sr, nr); bindPair(sg, ng); bindPair(sb, nb);

  hexInput.addEventListener('input', function () {
    var rgb = fromHex(hexInput.value);
    if (rgb) applyRgb(rgb[0], rgb[1], rgb[2], true);
  });
  hexInput.addEventListener('blur', function () { hexInput.value = toHex.apply(null, readRgb()); });

  /* ------------------------------------------------------------------ *
   * Export
   * ------------------------------------------------------------------ */

  // Word-wrap plain text to a pixel width, preserving explicit line breaks and
  // hard-breaking any single word too long to fit.
  function wrapText(m, text, maxW) {
    var out = [];
    var paras = text.split('\n');
    for (var p = 0; p < paras.length; p++) {
      var words = paras[p].split(' ');
      var line = '';
      for (var i = 0; i < words.length; i++) {
        var word = words[i];
        var candidate = line === '' ? word : line + ' ' + word;
        if (m.measureText(candidate).width <= maxW) { line = candidate; continue; }
        if (line !== '') { out.push(line); line = ''; }
        if (m.measureText(word).width <= maxW) {
          line = word;
        } else {
          var chunk = '';
          for (var ch = 0; ch < word.length; ch++) {
            if (chunk !== '' && m.measureText(chunk + word[ch]).width > maxW) {
              out.push(chunk); chunk = word[ch];
            } else { chunk += word[ch]; }
          }
          line = chunk;
        }
      }
      out.push(line);
    }
    return out;
  }

  // Stitch every page into one tall PNG: each page keeps the window's aspect
  // ratio and is stacked top-to-bottom, so the export is centred exactly as a
  // single board was and every page shares identical dimensions. If the notepad
  // holds text, it is rendered as a final section appended beneath the pages.
  function renderExport() {
    var n = state.pages.length;
    var pw = Math.round(W * EXPORT_SCALE);
    var ph = Math.round(H * EXPORT_SCALE);

    var note = (noteText.value || '').replace(/\s+$/, '');
    var noteLines = null, noteBodyTop = 0, noteWorldH = 0, noteDeviceH = 0;
    if (note) {
      var m = document.createElement('canvas').getContext('2d');
      m.font = NOTE.size + 'px ' + FONT;
      noteLines = wrapText(m, note, W - NOTE.pad * 2);
      noteBodyTop = NOTE.pad + NOTE.head + NOTE.gap;
      noteWorldH = noteBodyTop + noteLines.length * NOTE.size * NOTE.line + NOTE.pad;
      noteDeviceH = Math.round(noteWorldH * EXPORT_SCALE);
    }

    var out = document.createElement('canvas');
    out.width = pw;
    out.height = ph * n + noteDeviceH;
    var c = out.getContext('2d');

    for (var i = 0; i < n; i++) {
      c.setTransform(EXPORT_SCALE, 0, 0, EXPORT_SCALE, pw / 2, ph * i + ph / 2);
      drawScene(c, { origin: false, draft: false, page: state.pages[i] });
    }

    if (note) {
      c.setTransform(EXPORT_SCALE, 0, 0, EXPORT_SCALE, 0, ph * n);
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, W, noteWorldH);
      c.textBaseline = 'top';
      c.fillStyle = NOTE.muted;
      c.font = '500 ' + NOTE.head + 'px ' + FONT;
      c.fillText('Notes', NOTE.pad, NOTE.pad);
      c.fillStyle = '#111111';
      c.font = NOTE.size + 'px ' + FONT;
      for (var k = 0; k < noteLines.length; k++) {
        c.fillText(noteLines[k], NOTE.pad, noteBodyTop + k * NOTE.size * NOTE.line);
      }
    }

    // hairline between every stitched section (pages, and the note if present)
    var seams = n - 1 + (note ? 1 : 0);
    if (seams > 0) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.strokeStyle = '#e8e8e6';
      c.lineWidth = 1;
      for (var s = 1; s <= seams; s++) {
        var y = Math.round(ph * s) + 0.5;
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(pw, y);
        c.stroke();
      }
    }
    return out;
  }

  function timestamp() {
    var d = new Date();
    function p2(n) { return String(n).padStart(2, '0'); }
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) +
           '-' + p2(d.getHours()) + p2(d.getMinutes());
  }

  function download() {
    if (state.editor) commitEditor();
    renderExport().toBlob(function (blob) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'whiteboard-' + timestamp() + '.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }, 'image/png');
  }

  /* ------------------------------------------------------------------ *
   * Keyboard
   * ------------------------------------------------------------------ */

  var KEYS = { p: 'pen', l: 'line', r: 'rect', s: 'square', c: 'circle', t: 'text', e: 'eraser', f: 'fill' };

  window.addEventListener('keydown', function (e) {
    if (state.editor) return;
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;

    var mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); download(); return; }
    if (mod) return;

    if (e.key === '[') { switchPage(state.current - 1); return; }
    if (e.key === ']') { switchPage(state.current + 1); return; }

    var k = e.key.toLowerCase();
    if (KEYS[k]) { setTool(KEYS[k]); return; }
    if (k === 'o') { state.originAutoHidden = true; setOrigin(!state.showOrigin); }
    if (k === 'n') { setNotes(notepad.hidden); return; }
    if (k === 'escape') closePanel();
  });

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);
  document.addEventListener('visibilitychange', resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  setTool('pen');
  setColor('#111111', toolbar.querySelector('.swatch[data-color="#111111"]'));
  renderPages();
  resize();

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(render);
  }
})();
