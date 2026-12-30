const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function makeElement(id = '', extra = {}) {
  const listeners = new Map();
  const classes = new Set();
  const el = {
    id,
    value: '',
    textContent: '',
    hidden: false,
    disabled: false,
    dataset: {},
    style: { setProperty() {} },
    children: [],
    offsetHeight: 60,
    clientWidth: 1200,
    width: 1200,
    height: 1600,
    classList: {
      toggle(c, force) {
        if (force === undefined) classes.has(c) ? classes.delete(c) : classes.add(c);
        else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains(c) { return classes.has(c); }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      const ev = { type, preventDefault() {}, ...event };
      for (const fn of listeners.get(type) || []) fn(ev);
      return ev;
    },
    setAttribute() {},
    setPointerCapture() {},
    hasPointerCapture() { return false; },
    releasePointerCapture() {},
    focus() {},
    setSelectionRange() {},
    contains() { return false; },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: el.width, height: el.height };
    },
    ...extra
  };
  return el;
}

function bootApp() {
  const ctx2d = {
    save() {}, restore() {}, clearRect() {}, beginPath() {}, moveTo() {},
    lineTo() {}, stroke() {}, strokeRect() {}, fillRect() {}, fillText() {},
    setLineDash() {},
    measureText(str) { return { width: str.length * 10 }; }
  };

  const canvas = makeElement('drawingCanvas', {
    width: 1200,
    height: 1600,
    getContext() { return ctx2d; }
  });
  const byId = {
    drawingCanvas: canvas,
    asciiPreview: makeElement('asciiPreview'),
    descriptor: makeElement('descriptor'),
    statusMessage: makeElement('statusMessage'),
    undoButton: makeElement('undoButton'),
    redoButton: makeElement('redoButton'),
    clearButton: makeElement('clearButton'),
    inkColor: makeElement('inkColor', { value: '#252833' }),
    textEditor: makeElement('textEditor'),
    labelEditor: makeElement('labelEditor', { hidden: true }),
    saveLabelButton: makeElement('saveLabelButton'),
    canvasSize: makeElement('canvasSize', { value: 'large' }),
    canvasDimensions: makeElement('canvasDimensions', { hidden: true }),
    canvasWidth: makeElement('canvasWidth', { valueAsNumber: 1200 }),
    canvasHeight: makeElement('canvasHeight', { valueAsNumber: 1600 }),
    canvasNotice: makeElement('canvasNotice', { hidden: true }),
    textSize: makeElement('textSize', { value: 'standard' }),
    textNotice: makeElement('textNotice', { hidden: true }),
    shareButton: makeElement('shareButton', { hidden: true }),
    copyAsciiButton: makeElement('copyAsciiButton'),
    copyButton: makeElement('copyButton'),
    copyMarkdownButton: makeElement('copyMarkdownButton')
  };

  const toolButtons = ['select', 'freehand', 'rect', 'line', 'arrow', 'text', 'eraser'].map(tool =>
    makeElement(`tool-${tool}`, { dataset: { tool } })
  );
  const canvasWorld = makeElement('canvasWorld');
  const workspace = makeElement('workspace', {
    clientWidth: 1000,
    children: [makeElement('col0', { width: 500 })]
  });
  const workspaceDivider = makeElement('workspaceDivider', { width: 10 });

  const document = {
    activeElement: null,
    getElementById(id) { return byId[id] || null; },
    querySelector(sel) {
      if (sel === '.canvas-world') return canvasWorld;
      if (sel === '.workspace') return workspace;
      if (sel === '.workspace-divider') return workspaceDivider;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-tool]') return toolButtons;
      return [];
    },
    addEventListener() {},
    createElement() { return makeElement(); }
  };

  const window = {
    isSecureContext: false,
    matchMedia() { return { matches: false }; }
  };

  class ResizeObserver {
    observe() {}
  }

  const sandbox = {
    window,
    document,
    navigator: {},
    ResizeObserver,
    HTMLInputElement: class {},
    HTMLTextAreaElement: class {},
    console
  };

  const src = fs.readFileSync(path.resolve(__dirname, '..', 'app.js'), 'utf8');
  vm.runInNewContext(src, sandbox, { filename: 'app.js' });

  function selectTool(name) {
    const btn = toolButtons.find(b => b.dataset.tool === name);
    btn.dispatch('click');
  }

  function drag(x1, y1, x2, y2, { pointerId = 1, cancel = false } = {}) {
    canvas.dispatch('pointerdown', { button: 0, isPrimary: true, pointerId, pointerType: 'mouse', clientX: x1, clientY: y1 });
    canvas.dispatch('pointermove', { pointerId, pointerType: 'mouse', clientX: x2, clientY: y2 });
    canvas.dispatch(cancel ? 'pointercancel' : 'pointerup', { pointerId, pointerType: 'mouse', clientX: x2, clientY: y2 });
  }

  return { byId, canvas, selectTool, drag };
}

test('L-shaped arrow renders clean corner glyph instead of a four-way cross', () => {
  const { byId, selectTool, drag } = bootApp();
  selectTool('arrow');
  // Wide right then down -> horizontal-first L-route with top-right corner '┐' and 'v' tip
  drag(108, 108, 612, 360);
  const ascii = byId.asciiPreview.textContent;
  assert.ok(ascii.includes('┐'), `expected clean corner '┐' in:\n${ascii}`);
  assert.ok(!ascii.includes('┼'), `must not render broken '┼' corner in:\n${ascii}`);
  assert.ok(ascii.includes('v'), `expected downward arrowhead 'v' in:\n${ascii}`);
});

test('Horizontal arrow with tiny vertical offset points right (>) instead of down (v)', () => {
  const { byId, selectTool, drag } = bootApp();
  selectTool('rect');
  // Large tall anchor box so 36px vertical nudge collapses to 0 rows in grid coordinates
  drag(72, 72, 1080, 1440);
  selectTool('arrow');
  drag(180, 360, 720, 396);
  const ascii = byId.asciiPreview.textContent;
  assert.ok(ascii.includes('>'), `expected '>' arrowhead on horizontal shaft in:\n${ascii}`);
  assert.ok(!ascii.includes('v'), `must not render mismatched 'v' on horizontal shaft in:\n${ascii}`);
});

test('Text labels with hyphens and pipes are preserved when overlapping a rectangle border', () => {
  const { byId, canvas, selectTool, drag } = bootApp();
  selectTool('rect');
  drag(100, 100, 500, 300);

  selectTool('text');
  canvas.dispatch('pointerdown', { button: 0, isPrimary: true, pointerId: 2, pointerType: 'mouse', clientX: 100, clientY: 100 });
  byId.textEditor.value = 'read-only|ok';
  byId.saveLabelButton.dispatch('click');

  const ascii = byId.asciiPreview.textContent;
  assert.ok(ascii.includes('read-only|ok'), `expected full label including '-' and '|' in:\n${ascii}`);
});

test('pointercancel discards in-progress draft instead of committing a partial shape', () => {
  const { byId, selectTool, drag } = bootApp();
  selectTool('rect');
  drag(100, 100, 400, 300, { cancel: true });
  assert.equal(byId.asciiPreview.textContent, 'Your ASCII drawing will appear here…');
  assert.equal(byId.clearButton.disabled, true);
});

test('Custom canvas dimensions ignore NaN and clamp out-of-range values safely', () => {
  const { byId, canvas } = bootApp();
  byId.canvasWidth.valueAsNumber = Number.NaN;
  byId.canvasHeight.valueAsNumber = 500;
  byId.canvasDimensions.dispatch('submit');
  assert.equal(canvas.width, 1200);

  byId.canvasWidth.valueAsNumber = 50;
  byId.canvasHeight.valueAsNumber = 9999;
  byId.canvasDimensions.dispatch('submit');
  assert.equal(canvas.width, 144);
  assert.equal(canvas.height, 2400);
});
