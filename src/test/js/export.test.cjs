const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const {
  exportBoard,
  buildExportCanvas,
  getBoardBackgroundColor,
  drawWrappedText
} = require('../../main/resources/static/modules/init.js');
const UIControls = require('../../main/resources/static/modules/ui.js');

function createMockContext() {
  const ops = [];
  const ctx = {
    ops,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    save() {
      ops.push({ type: 'save', alpha: this.globalAlpha });
    },
    restore() {
      ops.push({ type: 'restore' });
    },
    beginPath() {
      ops.push({ type: 'beginPath' });
    },
    closePath() {
      ops.push({ type: 'closePath' });
    },
    roundRect(x, y, w, h, r) {
      ops.push({ type: 'roundRect', x, y, w, h, r });
    },
    fillRect(x, y, w, h) {
      ops.push({ type: 'fillRect', x, y, w, h, fillStyle: this.fillStyle });
    },
    fill() {
      ops.push({ type: 'fill', fillStyle: this.fillStyle, alpha: this.globalAlpha });
    },
    stroke() {
      ops.push({ type: 'stroke', strokeStyle: this.strokeStyle, lineWidth: this.lineWidth });
    },
    clip() {
      ops.push({ type: 'clip' });
    },
    setLineDash(dash) {
      ops.push({ type: 'setLineDash', dash });
    },
    drawImage(img, x, y, w, h) {
      ops.push({ type: 'drawImage', img, x, y, w, h, alpha: this.globalAlpha });
    },
    fillText(text, x, y) {
      ops.push({
        type: 'fillText',
        text,
        x,
        y,
        font: this.font,
        fillStyle: this.fillStyle,
        alpha: this.globalAlpha
      });
    },
    measureText(text) {
      // Predictable width: 8px per character for deterministic wrapping tests
      return { width: String(text).length * 8 };
    }
  };
  return ctx;
}

function makeClassList(classes = []) {
  const set = new Set(classes);
  return {
    contains: (name) => set.has(name)
  };
}

let stylesMap;
let domById;
let createdCanvases;
let createdLinks;
let notifications;

beforeEach(() => {
  stylesMap = new Map();
  domById = {};
  createdCanvases = [];
  createdLinks = [];
  notifications = [];

  global.AppState = {
    boardData: { name: 'Sprint Board' }
  };

  global.UIControls = {
    showNotification(msg) {
      notifications.push(msg);
    }
  };

  global.window = {
    getComputedStyle(el) {
      return stylesMap.get(el) || {};
    }
  };

  const body = { id: 'body' };
  stylesMap.set(body, { backgroundColor: 'rgb(255, 255, 255)' });

  global.document = {
    body,
    getElementById(id) {
      return domById[id] || null;
    },
    createElement(tag) {
      if (tag === 'canvas') {
        const ctx = createMockContext();
        const canvas = {
          width: 0,
          height: 0,
          getContext: () => ctx,
          toDataURL: (type) => `data:${type};base64,COMPOSITE_OK`,
          _ctx: ctx
        };
        createdCanvases.push(canvas);
        return canvas;
      }
      if (tag === 'a') {
        const link = {
          href: '',
          download: '',
          clicked: false,
          click() {
            this.clicked = true;
          }
        };
        createdLinks.push(link);
        return link;
      }
      return {};
    }
  };
});

test('getBoardBackgroundColor returns opaque board color in light and dark mode', () => {
  const drawingCanvas = { id: 'drawingCanvas' };
  const mainCanvas = { id: 'mainCanvas' };

  // Light mode: opaque white on drawingCanvas
  stylesMap.set(drawingCanvas, { backgroundColor: 'rgb(255, 255, 255)' });
  assert.equal(getBoardBackgroundColor(drawingCanvas, mainCanvas), 'rgb(255, 255, 255)');

  // Dark mode fallback: transparent drawingCanvas falls back to mainCanvas dark background
  stylesMap.set(drawingCanvas, { backgroundColor: 'rgba(0, 0, 0, 0)' });
  stylesMap.set(mainCanvas, { backgroundColor: 'rgb(16, 21, 27)' });
  assert.equal(getBoardBackgroundColor(drawingCanvas, mainCanvas), 'rgb(16, 21, 27)');

  // All transparent falls back to white
  stylesMap.set(mainCanvas, { backgroundColor: 'transparent' });
  stylesMap.set(global.document.body, { backgroundColor: 'rgba(0, 0, 0, 0)' });
  assert.equal(getBoardBackgroundColor(drawingCanvas, mainCanvas), '#ffffff');
});

test('drawWrappedText wraps long text and preserves explicit newlines', () => {
  const ctx = createMockContext();
  // 8px/char -> maxWidth 80 fits 10 chars per line
  drawWrappedText(ctx, 'hello world again\nsecond line', 10, 20, 80, 16, 100);

  const lines = ctx.ops.filter((op) => op.type === 'fillText').map((op) => ({
    text: op.text,
    x: op.x,
    y: op.y
  }));

  assert.deepEqual(lines, [
    { text: 'hello', x: 10, y: 20 },
    { text: 'world', x: 10, y: 36 },
    { text: 'again', x: 10, y: 52 },
    { text: 'second', x: 10, y: 68 },
    { text: 'line', x: 10, y: 84 }
  ]);
});

test('buildExportCanvas composites background, drawing canvas, and elements in z-index order', () => {
  const drawingCanvas = {
    width: 1200,
    height: 800,
    toDataURL: () => {
      throw new Error('Should not export raw drawingCanvas directly');
    }
  };
  const mainCanvas = { id: 'mainCanvas' };
  stylesMap.set(drawingCanvas, { backgroundColor: 'rgb(255, 255, 255)' });

  // Sticky note comes FIRST in DOM, but has HIGHER z-index (25) -> must draw AFTER text item (z-index 12)
  const stickyTitle = { value: 'Sprint Goal', offsetLeft: 8, offsetTop: 8, offsetWidth: 164, offsetHeight: 20 };
  const stickyContent = { value: 'Ship export fix', offsetLeft: 8, offsetTop: 34, offsetWidth: 164, offsetHeight: 60 };
  stylesMap.set(stickyTitle, { fontWeight: '700', fontSize: '13px', fontFamily: 'sans-serif', color: '#713f12' });
  stylesMap.set(stickyContent, { fontWeight: '400', fontSize: '13px', fontFamily: 'sans-serif', color: '#422006' });

  const stickyNote = {
    classList: makeClassList(['canvas-element', 'sticky-note']),
    offsetLeft: 100,
    offsetTop: 120,
    offsetWidth: 180,
    offsetHeight: 140,
    querySelector: (sel) => (sel === '.sticky-title' ? stickyTitle : sel === '.sticky-content' ? stickyContent : null)
  };
  stylesMap.set(stickyNote, {
    zIndex: '25',
    opacity: '0.9',
    backgroundColor: '#fef9c3',
    borderTopWidth: '1px',
    borderTopStyle: 'solid',
    borderTopColor: '#eab308',
    borderRadius: '8px',
    paddingLeft: '8px',
    paddingRight: '8px',
    paddingTop: '8px',
    paddingBottom: '8px'
  });

  const textInput = { value: 'Roadmap', offsetLeft: 0, offsetTop: 0, offsetWidth: 120 };
  stylesMap.set(textInput, {
    fontStyle: 'normal',
    fontWeight: '600',
    fontSize: '18px',
    fontFamily: 'Inter, sans-serif',
    color: 'rgb(220, 38, 38)'
  });

  const textElement = {
    classList: makeClassList(['canvas-element', 'text-element']),
    offsetLeft: 300,
    offsetTop: 50,
    offsetWidth: 120,
    offsetHeight: 30,
    querySelector: () => textInput
  };
  stylesMap.set(textElement, {
    zIndex: '12',
    opacity: '1',
    backgroundColor: 'rgba(0, 0, 0, 0)'
  });

  const loadedImg = { complete: true, naturalWidth: 200, offsetLeft: 0, offsetTop: 0, offsetWidth: 200, offsetHeight: 150 };
  stylesMap.set(loadedImg, { borderRadius: '8px' });
  const imageElement = {
    classList: makeClassList(['canvas-element', 'image-element']),
    offsetLeft: 500,
    offsetTop: 200,
    offsetWidth: 200,
    offsetHeight: 150,
    querySelector: (sel) => (sel === 'img' ? loadedImg : null)
  };
  stylesMap.set(imageElement, { zIndex: '18', opacity: '1', backgroundColor: 'transparent' });

  const container = {
    querySelectorAll: () => [stickyNote, textElement, imageElement]
  };

  domById.drawingCanvas = drawingCanvas;
  domById.mainCanvas = mainCanvas;
  domById.canvasElements = container;

  const result = buildExportCanvas();
  assert.equal(result.width, 1200);
  assert.equal(result.height, 800);

  const ops = result._ctx.ops;

  // 1. First op is opaque background fillRect
  assert.equal(ops[0].type, 'fillRect');
  assert.equal(ops[0].fillStyle, 'rgb(255, 255, 255)');
  assert.equal(ops[0].w, 1200);
  assert.equal(ops[0].h, 800);

  // 2. Second op draws #drawingCanvas (freehand strokes + shapes)
  assert.equal(ops[1].type, 'drawImage');
  assert.equal(ops[1].img, drawingCanvas);

  // 3. Verify stacking order: text (z=12) -> image (z=18) -> sticky note (z=25)
  const textIdx = ops.findIndex((op) => op.type === 'fillText' && op.text === 'Roadmap');
  const imgIdx = ops.findIndex((op) => op.type === 'drawImage' && op.img === loadedImg);
  const stickyTitleIdx = ops.findIndex((op) => op.type === 'fillText' && op.text === 'Sprint Goal');
  const stickyBodyIdx = ops.findIndex((op) => op.type === 'fillText' && op.text === 'Ship export fix');

  assert.ok(textIdx > 1, 'text element should be rendered');
  assert.ok(imgIdx > textIdx, 'image element (z=18) should render after text element (z=12)');
  assert.ok(stickyTitleIdx > imgIdx, 'sticky note (z=25) should render after image element (z=18)');
  assert.ok(stickyBodyIdx > stickyTitleIdx, 'sticky body should render after sticky title');

  // Verify font & color preserved on text item
  assert.equal(ops[textIdx].fillStyle, 'rgb(220, 38, 38)');
  assert.equal(ops[textIdx].font, 'normal 600 18px Inter, sans-serif');
  assert.equal(ops[textIdx].x, 300);
  assert.equal(ops[textIdx].y, 50);
});

test('exportBoard and toolbar download-image both download the composite PNG', () => {
  const drawingCanvas = { width: 800, height: 600 };
  stylesMap.set(drawingCanvas, { backgroundColor: 'rgb(255, 255, 255)' });
  domById.drawingCanvas = drawingCanvas;
  domById.canvasElements = { querySelectorAll: () => [] };

  exportBoard();
  assert.equal(createdLinks.length, 1);
  assert.equal(createdLinks[0].clicked, true);
  assert.equal(createdLinks[0].href, 'data:image/png;base64,COMPOSITE_OK');
  assert.match(createdLinks[0].download, /^Sprint Board-\d+\.png$/);
  assert.deepEqual(notifications, ['Board exported successfully!']);

  // Toolbar download-image action delegates to global exportBoard
  global.exportBoard = exportBoard;
  UIControls.handleToolbarAction('download-image');
  assert.equal(createdLinks.length, 2);
  assert.equal(createdLinks[1].clicked, true);
});
