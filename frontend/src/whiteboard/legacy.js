/* Legacy CollaboDraw whiteboard modules (ported unchanged, DOM-driven) */

/* ---- state.js ---- */
/**
 * state.js - Global application state management
 * Centralized state management for the whiteboard application
 */

const AppState = {
  // Drawing tool state
  currentTool: 'select',
  currentColor: '#000000',
  isDrawing: false,
  
  // Selection state
  selectedElements: [],
  clipboard: [],
  
  // History state
  undoStack: [],
  redoStack: [],
  historyRestoring: false,
  
  // View state
  zoomLevel: 1,
  panX: 0,
  panY: 0,
  traybarVisible: false,
  
  // Timer state
  timerRunning: false,
  timerSeconds: 0,
  timerInterval: null,
  
  // Board state
  boardData: {
    name: 'Untitled Board',
    elements: [],
    settings: {}
  },
  
  // Board access/concurrency state
  lastModified: null, // last_modified timestamp seen from the server, used for save-conflict detection
  role: null,         // 'owner' | 'editor' | 'viewer' | null
  canWrite: true,      // server-reported write permission; gates autosave and drawing UI

  // Realtime collaboration state
  users: [],
  remoteCursors: {},
  wsBoardId: null,
  _lastParticipants: new Set(),
  wsSubscriptions: {
    participants: null,
    cursors: null,
    versions: null,
    elements: null
  },
  
  // DOM references
  mainCanvas: null,
  canvas: null,
  ctx: null,
  
  // Configuration
  CONFIG: {
    AUTO_SAVE_INTERVAL: 30000,
    MAX_UNDO_HISTORY: 50,
    CANVAS_WIDTH: 2000,
    CANVAS_HEIGHT: 1500,
    ZOOM_MIN: 0.1,
    ZOOM_MAX: 3,
    ZOOM_STEP: 1.2
  },
  
  // Utility to get current user
  getCurrentUser() {
    const authenticatedUserId = window.CD && window.CD.currentUserId != null ? window.CD.currentUserId : null;
    const injected = (window.CD && (window.CD.currentUserName || window.CD.currentUserInitials))
      ? {
          userId: authenticatedUserId,
          name: window.CD.currentUserName || 'User',
          initials: (window.CD.currentUserInitials || (window.CD.currentUserName ? window.CD.currentUserName.substring(0,2) : 'U')).toUpperCase(),
        }
      : null;

    const dataEl = document.getElementById('currentUserData');
    const ds = dataEl ? dataEl.dataset : null;
    const injected2 = (!injected && ds && (ds.name || ds.initials))
      ? { userId: authenticatedUserId, name: ds.name || 'User', initials: (ds.initials || (ds.name ? ds.name.substring(0,2) : 'U')).toUpperCase() }
      : null;

    let user = JSON.parse(localStorage.getItem('collabodraw-user') || '{}');
    if (!user.id) {
      user = { id: this.generateId(), userId: authenticatedUserId, name: 'User', initials: 'U', color: '#3b82f6' };
    }

    const chosen = injected || injected2 || user;
    if (authenticatedUserId != null && chosen.userId == null) {
      chosen.userId = authenticatedUserId;
    }
    chosen.initials = (chosen.initials || (chosen.name ? chosen.name.substring(0,2) : 'U')).toUpperCase();
    localStorage.setItem('collabodraw-user', JSON.stringify({ ...user, ...chosen }));
    return { ...user, ...chosen };
  },
  
  // Generate unique ID
  generateId() {
    return 'id-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
  },

  // Stable per-tab id to distinguish collaborators across tabs on same machine/session.
  getClientId() {
    try {
      if (!this._clientId) {
        const existing = sessionStorage.getItem('collabodraw-client-id');
        this._clientId = existing || this.generateId();
        sessionStorage.setItem('collabodraw-client-id', this._clientId);
      }
      return this._clientId;
    } catch (_) {
      if (!this._clientId) {
        this._clientId = this.generateId();
      }
      return this._clientId;
    }
  },
  
  // Get board ID from various sources
  getBoardId() {
    let boardId = window.CD?.boardId;
    if (!boardId) return null;
    
    if (typeof boardId === 'string') {
      boardId = parseInt(boardId.replace(/^board-/, ''), 10);
    } else if (typeof boardId === 'number') {
      boardId = parseInt(boardId, 10);
    }
    
    return isNaN(boardId) ? null : boardId;
  }
};

// Export for use in other modules


/* ---- drawing.js ---- */
/**
 * drawing.js - Drawing tools and canvas manipulation
 * Handles pen, highlighter, eraser, and stroke rendering
 */

const SHAPE_TOOLS = ['line', 'rectangle', 'circle', 'arrow'];

const DrawingTools = {
  /**
   * Draw a geometric shape (used for both the live drag preview and the final render, locally
   * and on remote clients) - as opposed to freehand strokes, which are just a traced point path.
   */
  drawShape(ctx, tool, start, end, color, width) {
    const [x1, y1] = start;
    const [x2, y2] = end;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = 1;
    ctx.beginPath();

    if (tool === 'line') {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    } else if (tool === 'rectangle') {
      ctx.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    } else if (tool === 'circle') {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const rx = Math.max(Math.abs(x2 - x1) / 2, 0.5);
      const ry = Math.max(Math.abs(y2 - y1) / 2, 0.5);
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    } else if (tool === 'arrow') {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(10, width * 4);
      ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    }

    ctx.stroke();
    ctx.closePath();
    ctx.restore();
  },

  /**
   * Start drawing on canvas
   */
  startDrawing(e) {
    const tool = AppState.currentTool;
    if (tool === 'eraser') {
      AppState.isDrawing = true;
      const rect = AppState.canvas.getBoundingClientRect();
      this.eraseAt(e.clientX - rect.left, e.clientY - rect.top);
      return;
    }
    if (!['pen', 'highlighter', ...SHAPE_TOOLS].includes(tool)) return;

    AppState.isDrawing = true;
    const rect = AppState.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (SHAPE_TOOLS.includes(tool)) {
      // Shape tools are a rubber-band drag from a fixed start point to the live cursor
      // position, not a freehand point trail - snapshot the canvas once so each mousemove
      // can restore it and redraw just the current preview, without duplicating past frames.
      window._currentShape = {
        tool,
        start: [x, y],
        color: AppState.currentColor,
        width: 2,
        snapshot: AppState.ctx.getImageData(0, 0, AppState.canvas.width, AppState.canvas.height)
      };
      return;
    }

    window._currentStroke = {
      points: [],
      color: AppState.currentColor,
      tool: AppState.currentTool,
      width: (AppState.currentTool === 'highlighter' ? 8 : 2),
      alpha: (AppState.currentTool === 'highlighter' ? 0.5 : 1)
    };

    if (window._currentStroke) window._currentStroke.points.push([x, y]);

    AppState.ctx.beginPath();
    AppState.ctx.moveTo(x, y);

    AppState.ctx.strokeStyle = AppState.currentColor;
    AppState.ctx.lineWidth = AppState.currentTool === 'highlighter' ? 8 : 2;
    AppState.ctx.lineCap = 'round';
    AppState.ctx.globalAlpha = AppState.currentTool === 'highlighter' ? 0.5 : 1;

    this.renderQueue = [];
    this.lastBroadcast = 0;
    this.lastBroadcastPointCount = 0;
    window._lastRenderedPoint = [x, y];
    if (!this.rendering) {
      this.rendering = true;
      requestAnimationFrame(this.renderLoop.bind(this));
    }
  },

  renderLoop() {
    if (!this.rendering) return;
    if (this.renderQueue && this.renderQueue.length > 0) {
      AppState.ctx.beginPath();
      
      // Ensure we maintain styling in case of overlapping renders
      AppState.ctx.strokeStyle = window._currentStroke ? window._currentStroke.color : AppState.currentColor;
      AppState.ctx.lineWidth = window._currentStroke ? window._currentStroke.width : (AppState.currentTool === 'highlighter' ? 8 : 2);
      AppState.ctx.lineCap = 'round';
      AppState.ctx.globalAlpha = window._currentStroke ? window._currentStroke.alpha : (AppState.currentTool === 'highlighter' ? 0.5 : 1);

      if (window._lastRenderedPoint) {
         AppState.ctx.moveTo(window._lastRenderedPoint[0], window._lastRenderedPoint[1]);
      }
      
      while (this.renderQueue.length > 0) {
        const pt = this.renderQueue.shift();
        AppState.ctx.lineTo(pt[0], pt[1]);
        window._lastRenderedPoint = pt;
      }
      AppState.ctx.stroke();
    }
    if (AppState.isDrawing) {
      requestAnimationFrame(this.renderLoop.bind(this));
    } else {
      this.rendering = false;
      window._lastRenderedPoint = null;
    }
  },

  /**
   * Continue drawing on canvas
   */
  draw(e) {
    if (!AppState.isDrawing) return;

    const rect = AppState.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (AppState.currentTool === 'eraser') {
      this.eraseAt(x, y);
      return;
    }

    if (window._currentShape) {
      // Rubber-band preview: restore the pre-drag snapshot, then draw the shape fresh from
      // the fixed start point to the live cursor position.
      AppState.ctx.putImageData(window._currentShape.snapshot, 0, 0);
      this.drawShape(AppState.ctx, window._currentShape.tool, window._currentShape.start, [x, y],
        window._currentShape.color, window._currentShape.width);
      window._currentShape.end = [x, y];
      return;
    }

    if (window._currentStroke) {
        window._currentStroke.points.push([x, y]);
        if (!this.renderQueue) this.renderQueue = [];
        this.renderQueue.push([x, y]);
    }
    
    // Progressive broadcast at ~50 FPS or when enough new points accumulate.
    const now = Date.now();
    if (!this.lastBroadcast) this.lastBroadcast = parseInt(now);

    const pointDelta = window._currentStroke ? ((window._currentStroke.points || []).length - (this.lastBroadcastPointCount || 0)) : 0;
    if (window._currentStroke && ((now - this.lastBroadcast > 20) || pointDelta >= 4)) {
      this.lastBroadcast = now;
      try {
        if (window.CD && window.CD.boardId && typeof CollaboSocket !== 'undefined') {
          const boardNumeric = String(window.CD.boardId).replace(/^board-/, '');
          const points = window._currentStroke.points || [];
          const startIndex = this.lastBroadcastPointCount > 0 ? Math.max(0, this.lastBroadcastPointCount - 1) : Math.max(0, points.length - 2);
          const partialPoints = points.slice(startIndex);
          if (!partialPoints.length) return;
          CollaboSocket.publishElement(boardNumeric, {
            kind: 'stroke',
            payload: {
              originClientId: AppState.getClientId(),
              points: partialPoints,
              color: window._currentStroke.color,
              width: window._currentStroke.width,
              alpha: window._currentStroke.alpha,
              tool: window._currentStroke.tool,
              partial: true,
              strokeId: window._currentStroke.id || (window._currentStroke.id = AppState.generateId())
            }
          });
          this.lastBroadcastPointCount = points.length;
        }
      } catch(err){ /* silent */ }
    }
  },

  /**
   * Stop drawing and save stroke
   */
  stopDrawing() {
    if (!AppState.isDrawing) return;

    AppState.isDrawing = false;

    if (AppState.currentTool === 'eraser') {
      // Erasing itself already happened continuously in eraseAt() as the mouse moved;
      // only the history/persistence needs to happen once, at the end of the drag.
      History.saveState();
      try { Storage.saveBoardState(); } catch(_){ }
      return;
    }

    if (window._currentShape) {
      const shape = window._currentShape;
      window._currentShape = null;
      // The final preview frame (drawn in draw()) is already the finished shape - just
      // broadcast it, record history, and persist, mirroring the freehand stroke path below.
      try {
        if (window.CD && window.CD.boardId && shape.end && typeof CollaboSocket !== 'undefined') {
          const boardNumeric = String(window.CD.boardId).replace(/^board-/, '');
          CollaboSocket.publishElement(boardNumeric, {
            kind: 'shape',
            payload: {
              shapeTool: shape.tool,
              start: shape.start,
              end: shape.end,
              color: shape.color,
              width: shape.width
            }
          });
        }
      } catch (e) { console.warn('Shape broadcast failed', e); }

      History.saveState();
      try { Storage.saveBoardState(); } catch (_) { }
      return;
    }

    this.rendering = false; // ensure rAF loop exits cleanly
    window._lastRenderedPoint = null;
    AppState.ctx.closePath();

    const canvasImage = AppState.canvas.toDataURL('image/png');
    const canvasElement = {
      id: AppState.generateId(),
      type: 'drawing',
      timestamp: Date.now(),
      image: canvasImage,
      tool: AppState.currentTool,
      user: AppState.getCurrentUser().id
    };
    
    if (!Array.isArray(AppState.boardData.elementsMeta)) {
      AppState.boardData.elementsMeta = [];
    }
    AppState.boardData.elementsMeta.push(canvasElement);
    
    // Broadcast final stroke
    try {
      if (window.CD && window.CD.boardId && window._currentStroke && typeof CollaboSocket !== 'undefined') {
        const boardNumeric = String(window.CD.boardId).replace(/^board-/, '');
        CollaboSocket.publishElement(boardNumeric, {
          kind: 'stroke',
          payload: {
            originClientId: AppState.getClientId(),
            points: window._currentStroke.points,
            color: window._currentStroke.color,
            width: window._currentStroke.width,
            alpha: window._currentStroke.alpha,
            tool: window._currentStroke.tool,
            partial: false,
            strokeId: window._currentStroke.id || (window._currentStroke.id = AppState.generateId())
          }
        });
      }
    } catch(e){ console.warn('Stroke broadcast failed', e); }
    
    window._currentStroke = null;
    
    // Save state
    History.saveState();
    try { Storage.saveBoardState(); } catch(_){ }
  },

  /**
   * Activate eraser tool
   */
  activateEraser() {
    UIControls.selectTool('eraser');
    const mainCanvas = document.getElementById('mainCanvas');
    mainCanvas.classList.add('eraser-mode');
  },

  /**
   * Erase a circular area at the given canvas-local coordinates. Called on every mousedown
   * and mousemove tick while the eraser tool is active and the mouse is down, so erasing
   * tracks the cursor continuously like a real eraser instead of clearing one static circle
   * per click. History/persistence are handled once in stopDrawing(), not here, to avoid
   * pushing dozens of undo-stack entries and server saves during a single drag.
   */
  eraseAt(eraserX, eraserY) {
    const eraserRadius = 20;

    AppState.ctx.clearRect(
      eraserX - eraserRadius,
      eraserY - eraserRadius,
      eraserRadius * 2,
      eraserRadius * 2
    );

    // Throttle the realtime broadcast (not the erasing itself) so a fast drag doesn't flood
    // the socket - matches the ~20ms cadence the pen tool's stroke broadcast already uses.
    const now = Date.now();
    if (!this._lastEraseBroadcast || now - this._lastEraseBroadcast > 20) {
      this._lastEraseBroadcast = now;
      try {
        if (window.CD && window.CD.boardId && typeof CollaboSocket !== 'undefined') {
          const boardNumeric = String(window.CD.boardId).replace(/^board-/, '');
          CollaboSocket.publishElement(boardNumeric, {
            kind: 'erase',
            payload: { x: eraserX, y: eraserY, radius: eraserRadius }
          });
        }
      } catch(e){}
    }
  },

  /**
   * Render remote strokes received from other users
   */
  renderRemoteStroke(payload) {
    if (!payload || !Array.isArray(payload.points)) return;
    
    const sid = payload.strokeId || 'unknown';
    window._remoteStrokePaths = window._remoteStrokePaths || {};
    const pts = payload.points;
    const isPartial = !!payload.partial;

    const drawPath = (pathPoints, fromIndex) => {
      if (!Array.isArray(pathPoints) || pathPoints.length < 2 || fromIndex >= pathPoints.length) return;
      AppState.ctx.save();
      AppState.ctx.lineCap = 'round';
      AppState.ctx.strokeStyle = payload.color || '#000';
      AppState.ctx.globalAlpha = payload.alpha != null ? payload.alpha : 1;
      AppState.ctx.lineWidth = payload.width || 2;
      AppState.ctx.beginPath();
      const start = Math.max(1, fromIndex);
      AppState.ctx.moveTo(pathPoints[start - 1][0], pathPoints[start - 1][1]);
      for (let i = start; i < pathPoints.length; i++) {
        AppState.ctx.lineTo(pathPoints[i][0], pathPoints[i][1]);
      }
      AppState.ctx.stroke();
      AppState.ctx.closePath();
      AppState.ctx.restore();
    };

    const existing = window._remoteStrokePaths[sid] || { renderedCount: 0, finalized: false };
    if (existing.finalized) return;

    if (isPartial) {
      // Partial packets can arrive out of order; only append truly new tail points.
      const startIndex = Math.max(1, Math.min(existing.renderedCount, pts.length - 1));
      drawPath(pts, startIndex);
      existing.renderedCount = Math.max(existing.renderedCount, pts.length);
      existing.lastPoint = pts[pts.length - 1] || existing.lastPoint;
      existing.partial = true;
      window._remoteStrokePaths[sid] = existing;
      return;
    }

    // Final packet must guarantee completeness even if some partial packets were dropped.
    if (pts.length >= 2) {
      if (existing.renderedCount < pts.length) {
        const startIndex = Math.max(1, existing.renderedCount);
        drawPath(pts, startIndex);
      } else if (existing.renderedCount <= 1) {
        drawPath(pts, 1);
      }
    }

    existing.renderedCount = Math.max(existing.renderedCount, pts.length);
    existing.lastPoint = pts[pts.length - 1] || existing.lastPoint;
    existing.partial = false;
    existing.finalized = true;
    window._remoteStrokePaths[sid] = existing;
  },

  /**
   * Render a shape (line/rectangle/circle/arrow) broadcast by another collaborator.
   */
  renderRemoteShape(payload) {
    if (!payload || !Array.isArray(payload.start) || !Array.isArray(payload.end)) return;
    this.drawShape(AppState.ctx, payload.shapeTool, payload.start, payload.end,
      payload.color || '#000', payload.width || 2);
  }
};



/* ---- elements.js ---- */
/**
 * elements.js - Fixed & Refactored Canvas Element Management
 */

const ElementManager = {
  lastZIndex: 10,
  _wiredElements: new WeakSet(),

  // Shared drag state for the single document-level mousemove/mouseup pair below. Previously
  // setupElementInteraction() registered its own mousemove/mouseup listeners on `document` for
  // every element, and they were never removed - a board with N elements accumulated N
  // permanently-live document listeners, and restoreElementInteractions() (called on every
  // undo/redo) re-ran setupElementInteraction for every element again, doubling the count each
  // time. Tracking the one element currently being dragged in module state and registering the
  // move/up handlers once (see initGlobalDragHandlers) fixes both the leak and the compounding.
  _drag: { element: null, startX: 0, startY: 0, startLeft: 0, startTop: 0 },
  _globalHandlersInstalled: false,

  getNextZIndex() {
    this.lastZIndex++;
    return this.lastZIndex;
  },

  initGlobalDragHandlers() {
    if (this._globalHandlersInstalled) return;
    this._globalHandlersInstalled = true;

    // Pointer events (not mouse events) so dragging an element works from touch input too.
    document.addEventListener('pointermove', (e) => {
      const element = this._drag.element;
      if (!element) return;

      const deltaX = e.clientX - this._drag.startX;
      const deltaY = e.clientY - this._drag.startY;

      element.style.left = (this._drag.startLeft + deltaX) + 'px';
      element.style.top = (this._drag.startTop + deltaY) + 'px';
    });

    const endDrag = () => {
      const element = this._drag.element;
      if (!element) return;
      this._drag.element = null;

      element.classList.remove('dragging');
      History.saveState();

      // Sync with Aiven/Socket
      try {
        if (window.CD && window.CD.boardId && typeof CollaboSocket !== 'undefined') {
          const boardNumeric = String(window.CD.boardId).replace(/^board-/, '');
          CollaboSocket.publishElement(boardNumeric, {
            kind: 'move',
            payload: {
              id: element.dataset.id,
              x: parseInt(element.style.left, 10) || 0,
              y: parseInt(element.style.top, 10) || 0,
              zIndex: element.style.zIndex
            }
          });
        }
      } catch (_) { }
    };
    document.addEventListener('pointerup', endDrag);
    // A touch drag can be interrupted (e.g. an OS gesture or notification) without ever
    // firing pointerup - without this the element would stay stuck in "dragging" state.
    document.addEventListener('pointercancel', endDrag);
  },

  /**
   * Setup interaction handlers for canvas elements
   */
  setupElementInteraction(element) {
    this.initGlobalDragHandlers();

    // Listener state belongs to the live node, not its serialized HTML.
    // Restored templates and pasted notes are new nodes and need new listeners.
    if (this._wiredElements.has(element)) return;
    this._wiredElements.add(element);
    delete element.dataset.hasListeners;
    this.lastZIndex = Math.max(this.lastZIndex, Number.parseInt(element.style.zIndex, 10) || 0);

    element.addEventListener('pointerdown', (e) => {
      // UI FIX: If clicking an input or textarea, don't trigger a drag
      const tag = e.target.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;

      e.stopPropagation();

      if (e.ctrlKey || e.metaKey || e.shiftKey) {
        this.toggleElementSelection(element);
        return;
      }

      // Selecting an element (which populates the Properties panel) should always work,
      // even while a drawing tool is active - this whole handler used to bail out unless
      // the Select tool was the current tool, so clicking an existing element to check or
      // edit its color/opacity silently did nothing unless you switched tools first.
      this.selectElement(element);

      // Only dragging (and the z-index bump-to-front that goes with it) is select-tool-only;
      // otherwise picking up a sticky note while mid-drawing would move it unexpectedly.
      if (AppState.currentTool !== 'select') return;

      element.style.zIndex = this.getNextZIndex();

      this._drag.element = element;
      this._drag.startX = e.clientX;
      this._drag.startY = e.clientY;

      // BUG FIX: Use offsetLeft/Top for more stable relative positioning
      this._drag.startLeft = element.offsetLeft;
      this._drag.startTop = element.offsetTop;

      element.classList.add('dragging');
    });

    element.addEventListener('dblclick', (e) => {
      this.editElement(element, e.target);
    });
  },

  /**
   * Create a sticky note element
   */
  createStickyNote(x, y) {
    const stickyId = AppState.generateId();
    const sticky = document.createElement('div');
    sticky.className = 'canvas-element sticky-note';
    sticky.style.left = x + 'px';
    sticky.style.top = y + 'px';
    sticky.style.zIndex = this.getNextZIndex();
    sticky.dataset.id = stickyId;
    
    sticky.innerHTML = `
      <div class="sticky-header">
        <input type="text" class="sticky-title" value="New Note" placeholder="Title" readonly>
      </div>
      <textarea class="sticky-content" placeholder="Add your thoughts..." readonly></textarea>
      <div class="sticky-footer">
        <div class="sticky-dots"><div class="dot"></div></div>
      </div>
      <div class="resize-handle nw"></div>
      <div class="resize-handle ne"></div>
      <div class="resize-handle sw"></div>
      <div class="resize-handle se"></div>
    `;
    
    document.getElementById('canvasElements').appendChild(sticky);
    this.setupElementInteraction(sticky);
    this.selectElement(sticky);
    History.saveState();
    
    // Broadcast Creation
    this._broadcastChange('sticky', { 
        id: stickyId, x, y, title: 'New Note', content: '', zIndex: sticky.style.zIndex 
    });
    
    // Debounced Content Updates
    const titleInput = sticky.querySelector('.sticky-title');
    const contentArea = sticky.querySelector('.sticky-content');
    let _stickyTimer;
    
    const queueUpdate = () => {
      clearTimeout(_stickyTimer);
      _stickyTimer = setTimeout(() => {
        this._broadcastChange('sticky-update', { 
            id: stickyId, title: titleInput.value, content: contentArea.value 
        });
      }, 300);
    };
    
    titleInput.addEventListener('input', queueUpdate);
    contentArea.addEventListener('input', queueUpdate);
    
    return sticky;
  },

  /**
   * Helper for socket broadcasting
   */
  _broadcastChange(kind, payload) {
    try {
      if (this._suppressBroadcast) return;
      if (window.CD && window.CD.boardId && typeof CollaboSocket !== 'undefined') {
        const boardNumeric = String(window.CD.boardId).replace(/^board-/, '');
        CollaboSocket.publishElement(boardNumeric, { kind, payload });
      }
    } catch(e){}
  },

  createTextElement(x, y) {
    const textId = AppState.generateId();
    const textEl = document.createElement('div');
    textEl.className = 'canvas-element text-element';
    textEl.style.left = x + 'px';
    textEl.style.top = y + 'px';
    textEl.style.zIndex = this.getNextZIndex();
    textEl.dataset.id = textId;
    
    const input = document.createElement('input');
    input.type = 'text';
    input.value = 'Text';
    input.className = 'canvas-text-input';
    input.style.color = AppState.currentColor;
    
    textEl.appendChild(input);
    document.getElementById('canvasElements').appendChild(textEl);
    
    input.focus();
    input.select();
    
    this.setupElementInteraction(textEl);
    History.saveState();
    
    this._broadcastChange('text', { id: textId, x, y, value: 'Text', zIndex: textEl.style.zIndex });

    return textEl;
  },

  selectElement(element) {
    this.clearSelection();
    element.classList.add('selected');
    AppState.selectedElements.push(element);
    if (typeof UIControls !== 'undefined') UIControls.updatePropertiesPanel(element);
  },

  toggleElementSelection(element) {
    if (!element) return;
    const index = AppState.selectedElements.indexOf(element);
    if (index >= 0) {
      element.classList.remove('selected');
      AppState.selectedElements.splice(index, 1);
    } else {
      element.classList.add('selected');
      AppState.selectedElements.push(element);
    }

    if (typeof UIControls !== 'undefined') {
      const active = AppState.selectedElements[AppState.selectedElements.length - 1] || null;
      UIControls.updatePropertiesPanel(active);
    }
  },

  clearSelection() {
    AppState.selectedElements.forEach(el => el.classList.remove('selected'));
    AppState.selectedElements = [];

    if (typeof UIControls !== 'undefined') {
      UIControls.updatePropertiesPanel(null);
    }
  },

  editElement(element, target) {
    // Only unlock the field that was actually double-clicked (a sticky note has both a
    // title input and a content textarea) - looping over every input/textarea and calling
    // focus() on each in turn meant only the last one ever ended up editable, since each
    // earlier field's blur handler re-applied readonly before the user could type into it.
    // That's why typing into a sticky note's title silently did nothing.
    const input = (target && target.closest && target.closest('input, textarea'))
      || element.querySelector('input, textarea');
    if (!input) return;

    input.removeAttribute('readonly');
    input.focus();
    if (input.select) input.select();

    input.addEventListener('blur', () => {
      input.setAttribute('readonly', 'true');
      History.saveState();
    }, { once: true });
  },

  bringToFront() {
    // BUG FIX: Set z-index higher than the current max on canvas
    const elements = Array.from(document.querySelectorAll('.canvas-element'));
    const maxZ = elements.reduce((max, el) => Math.max(max, parseInt(el.style.zIndex) || 0), 0);
    
    AppState.selectedElements.forEach(element => {
      element.style.zIndex = maxZ + 1;
    });
    this.lastZIndex = maxZ + 1;
    History.saveState();
  },

  sendToBack() {
    AppState.selectedElements.forEach(element => {
      element.style.zIndex = '1';
    });
    History.saveState();
  },

  /**
   * Delete selected elements. Referenced by the context menu and the Delete key
   * (modules/init.js), but was never defined here - both actions silently did nothing.
   */
  deleteSelected() {
    if (AppState.selectedElements.length === 0) return;
    AppState.selectedElements.forEach(element => element.remove());
    AppState.selectedElements = [];
    History.saveState();
    if (typeof UIControls !== 'undefined') {
      UIControls.updatePropertiesPanel(null);
      UIControls.showNotification('Elements deleted');
    }
  },

  /**
   * Copy selected elements to an in-memory clipboard. Referenced by the context menu and
   * Ctrl+C (modules/init.js), but was never defined here.
   */
  copySelected() {
    AppState.clipboard = AppState.selectedElements.map(el => ({
      html: el.outerHTML
    }));
    if (typeof UIControls !== 'undefined') UIControls.showNotification('Copied to clipboard');
  },

  /**
   * Paste elements from the in-memory clipboard, offset from their original position.
   * Referenced by the context menu and Ctrl+V (modules/init.js), but was never defined here.
   */
  pasteFromClipboard() {
    if (!AppState.clipboard || AppState.clipboard.length === 0) {
      if (typeof UIControls !== 'undefined') UIControls.showNotification('Nothing to paste');
      return;
    }

    const container = document.getElementById('canvasElements');
    if (!container) return;

    const pasted = [];
    AppState.clipboard.forEach(item => {
      const temp = document.createElement('div');
      temp.innerHTML = item.html;
      const element = temp.firstElementChild;
      if (!element) return;
      element.dataset.id = AppState.generateId();
      element.dataset.hasListeners = ''; // force re-registration on the pasted clone
      delete element.dataset.hasListeners;

      const left = (parseInt(element.style.left, 10) || 0) + 30;
      const top = (parseInt(element.style.top, 10) || 0) + 30;
      element.style.left = left + 'px';
      element.style.top = top + 'px';
      element.classList.remove('selected');

      container.appendChild(element);
      this.setupElementInteraction(element);
      pasted.push(element);
    });

    this.clearSelection();
    pasted.forEach(el => this.toggleElementSelection(el));

    History.saveState();
    if (typeof UIControls !== 'undefined') UIControls.showNotification('Pasted from clipboard');
  },

  /**
   * Duplicate selected elements in place, offset from the originals. Referenced by the
   * context menu (modules/init.js), but was never defined here.
   */
  duplicateSelected() {
    if (AppState.selectedElements.length === 0) return;
    const container = document.getElementById('canvasElements');
    if (!container) return;

    const duplicates = [];
    AppState.selectedElements.forEach(element => {
      const clone = element.cloneNode(true);
      clone.dataset.id = AppState.generateId();
      delete clone.dataset.hasListeners;
      clone.classList.remove('selected');

      const left = (parseInt(element.style.left, 10) || 0) + 20;
      const top = (parseInt(element.style.top, 10) || 0) + 20;
      clone.style.left = left + 'px';
      clone.style.top = top + 'px';

      container.appendChild(clone);
      this.setupElementInteraction(clone);
      duplicates.push(clone);
    });

    this.clearSelection();
    duplicates.forEach(el => this.toggleElementSelection(el));

    History.saveState();
    if (typeof UIControls !== 'undefined') UIControls.showNotification('Elements duplicated');
  },

  /**
   * Tag selected elements as a group (shared dataset.groupId) so they can be selected/moved
   * together later. Referenced by the context menu (modules/init.js), but was never defined
   * here.
   */
  groupSelected() {
    if (AppState.selectedElements.length < 2) {
      if (typeof UIControls !== 'undefined') UIControls.showNotification('Select at least two elements to group');
      return;
    }
    const groupId = AppState.generateId();
    AppState.selectedElements.forEach(element => {
      element.dataset.groupId = groupId;
      element.classList.add('grouped');
    });
    History.saveState();
    if (typeof UIControls !== 'undefined') UIControls.showNotification('Elements grouped');
  },

  /**
   * Remove the group tag from selected elements. Referenced by the context menu
   * (modules/init.js), but was never defined here.
   */
  ungroupSelected() {
    if (AppState.selectedElements.length === 0) {
      if (typeof UIControls !== 'undefined') UIControls.showNotification('Select grouped elements to ungroup');
      return;
    }
    AppState.selectedElements.forEach(element => {
      delete element.dataset.groupId;
      element.classList.remove('grouped');
    });
    History.saveState();
    if (typeof UIControls !== 'undefined') UIControls.showNotification('Elements ungrouped');
  },

  restoreElementInteractions() {
    const container = document.getElementById('canvasElements');
    if (!container) return;
    
    // Clear and reset listener tracking before re-initializing
    container.querySelectorAll('.canvas-element').forEach((element) => {
      delete element.dataset.hasListeners;
      this.setupElementInteraction(element);
    });
  }
};



/* ---- history.js ---- */
/**
 * history.js - Undo/Redo functionality
 * Manages state snapshots and history navigation
 */

const History = {
  lastSaveState: null,
  isSaving: false,

  /**
   * Create a snapshot of current state
   */
  createStateSnapshot() {
    const container = document.getElementById('canvasElements');
    if (!container) {
      console.warn('⚠️ Canvas container not found');
      return null;
    }

    const boardNameInput = document.getElementById('boardName');
    const boardDataSnapshot = AppState.boardData ? JSON.parse(JSON.stringify(AppState.boardData)) : null;
    
    return {
      html: container.innerHTML,
      imageData: (() => {
        try {
          return AppState.canvas ? AppState.canvas.toDataURL('image/png') : null;
        } catch (_) {
          return null;
        }
      })(),
      boardData: boardDataSnapshot,
      boardName: boardNameInput ? boardNameInput.value : (AppState.boardData?.name || 'Untitled Board'),
      zoomLevel: AppState.zoomLevel,
      panX: AppState.panX,
      panY: AppState.panY,
      timerSeconds: AppState.timerSeconds,
      currentTool: AppState.currentTool,
      currentColor: AppState.currentColor,
      timestamp: Date.now(),
      elementCount: container.querySelectorAll('.canvas-element').length,
      checksum: this.generateChecksum(container.innerHTML)
    };
  },

  /**
   * Generate checksum for state validation
   */
  generateChecksum(html) {
    let hash = 0;
    for (let i = 0; i < html.length; i++) {
      const char = html.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(16);
  },

  /**
   * Save current state to undo stack
   */
  saveState() {
    if (AppState.historyRestoring) return;

    const canvasData = this.createStateSnapshot();
    if (!canvasData) return;
    
    AppState.undoStack.push(canvasData);
    
    if (AppState.undoStack.length > AppState.CONFIG.MAX_UNDO_HISTORY) {
      AppState.undoStack.shift();
    }
    
    AppState.redoStack = [];
    this.updateUndoRedoButtons();
  },

  /**
   * Undo to previous state
   */
  undo() {
    if (AppState.undoStack.length <= 1) {
      console.warn('⏳ Nothing to undo');
      return;
    }
    
    const currentState = AppState.undoStack.pop();
    if (currentState) {
      AppState.redoStack.push(currentState);
    }

    const previousState = AppState.undoStack[AppState.undoStack.length - 1];
    if (previousState) {
      this.applyStateSnapshot(previousState);
    }

    this.updateUndoRedoButtons();
  },

  /**
   * Redo to next state
   */
  redo() {
    if (AppState.redoStack.length === 0) {
      console.warn('⏳ Nothing to redo');
      return;
    }
    
    const nextState = AppState.redoStack.pop();
    if (nextState) {
      AppState.undoStack.push(nextState);
      this.applyStateSnapshot(nextState);
    }

    this.updateUndoRedoButtons();
  },

  /**
   * Restore canvas snapshot from data URL
   */
  restoreCanvasSnapshot(dataUrl) {
    if (!AppState.ctx || !AppState.canvas || !dataUrl) return;

    const image = new Image();
    image.onload = () => {
      try {
        AppState.ctx.clearRect(0, 0, AppState.canvas.width, AppState.canvas.height);
        AppState.ctx.drawImage(image, 0, 0, AppState.canvas.width, AppState.canvas.height);
      } catch (error) {
        console.warn('⚠️ Failed to restore canvas snapshot', error);
      }
    };
    image.src = dataUrl;
  },

  /**
   * Apply a snapshot to current state
   */
  applyStateSnapshot(snapshot) {
    if (!snapshot) return;

    AppState.historyRestoring = true;
    try {
      const container = document.getElementById('canvasElements');
      if (container && typeof snapshot.html === 'string') {
        container.innerHTML = snapshot.html;
        ElementManager.restoreElementInteractions();
      }

      if (snapshot.boardData && typeof snapshot.boardData === 'object') {
        AppState.boardData = JSON.parse(JSON.stringify(snapshot.boardData));
      }

      const boardNameInput = document.getElementById('boardName');
      if (boardNameInput && typeof snapshot.boardName === 'string') {
        boardNameInput.value = snapshot.boardName;
      }
      if (AppState.boardData) {
        AppState.boardData.name = snapshot.boardName || AppState.boardData.name;
      }

      if (typeof snapshot.zoomLevel === 'number') {
        AppState.zoomLevel = snapshot.zoomLevel;
        Canvas.updateZoom();
      }
      if (typeof snapshot.panX === 'number') AppState.panX = snapshot.panX;
      if (typeof snapshot.panY === 'number') AppState.panY = snapshot.panY;
      if (typeof snapshot.timerSeconds === 'number') {
        AppState.timerSeconds = snapshot.timerSeconds;
        UIControls.updateTimerDisplay();
      }
      if (snapshot.currentTool) UIControls.selectTool(snapshot.currentTool);
      if (snapshot.currentColor) UIControls.selectColor(snapshot.currentColor);

      if (snapshot.imageData) {
        this.restoreCanvasSnapshot(snapshot.imageData);
      }

      Storage.saveBoardState();
    } finally {
      AppState.historyRestoring = false;
      this.updateUndoRedoButtons();
    }
  },

  /**
   * Update undo/redo button states
   */
  updateUndoRedoButtons() {
    const undoBtn = document.getElementById('btnUndo');
    const redoBtn = document.getElementById('btnRedo');
    const saveBtn = document.getElementById('btnSave');
    
    if (undoBtn) {
      const disabled = AppState.undoStack.length <= 1;
      undoBtn.disabled = disabled;
      undoBtn.classList.toggle('disabled', disabled);
    }
    
    if (redoBtn) {
      const disabled = AppState.redoStack.length === 0;
      redoBtn.disabled = disabled;
      redoBtn.classList.toggle('disabled', disabled);
    }

    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.classList.remove('disabled');
    }
  },

  /**
   * Clear all undo/redo history
   */
  clearHistory() {
    AppState.undoStack = [];
    AppState.redoStack = [];
    this.lastSaveState = null;
    this.updateUndoRedoButtons();
  },

  /**
   * Initialize undo/redo system
   */
  initialize() {
    const initialState = this.createStateSnapshot();
    if (initialState) {
      this.lastSaveState = initialState;
      if (AppState.undoStack.length === 0) {
        AppState.undoStack.push(initialState);
      }
    }
    
    this.updateUndoRedoButtons();
  }
};



/* ---- ui.js ---- */
/**
 * ui.js - User interface controls
 * Handles tool selection, color picker, traybar, timer, properties panel
 */

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const UIControls = {
  canonicalizePresenceUsers(users) {
    const deduped = new Map();

    (Array.isArray(users) ? users : []).forEach((user) => {
      if (!user) return;
      const stableId = user.userId != null && user.userId !== ''
        ? `user:${user.userId}`
        : user.id != null && user.id !== ''
          ? `id:${user.id}`
          : user.name
            ? `name:${String(user.name).toLowerCase()}`
            : null;
      if (!stableId) return;

      const previous = deduped.get(stableId);
      const next = {
        ...previous,
        ...user,
        id: stableId,
        userId: user.userId != null ? user.userId : (previous ? previous.userId : user.id)
      };

      if (previous && !previous.userId && user.userId != null) {
        next.userId = user.userId;
      }

      deduped.set(stableId, next);
    });

    return Array.from(deduped.values());
  },

  /**
   * Initialize tool button listeners
   */
  initializeTools() {
    document.querySelectorAll('.tool-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const tool = btn.dataset.tool;
        if (tool) {
          this.selectTool(tool);
        }
      });
    });

    document.querySelectorAll('.color-option').forEach(option => {
      option.addEventListener('click', () => {
        this.selectColor(option.dataset.color);
      });
    });

    const eraserBtn = document.querySelector('[data-tool="eraser"]');
    if (eraserBtn) {
      eraserBtn.addEventListener('click', () => DrawingTools.activateEraser());
    }

    document.querySelectorAll('.toolbar-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        this.handleToolbarAction(action);
      });
    });
  },

  /**
   * Select a drawing tool
   */
  selectTool(tool) {
    AppState.currentTool = tool;
    
    document.querySelectorAll('.tool-btn').forEach(btn => {
      btn.classList.remove('active');
      if (btn.dataset.tool) {
        btn.setAttribute('aria-pressed', 'false');
      }
    });
    
    const toolBtn = document.querySelector(`[data-tool="${tool}"]`);
    if (toolBtn) {
      toolBtn.classList.add('active');
      toolBtn.setAttribute('aria-pressed', 'true');
    }
    
    try {
      const drawCanvasEl = document.getElementById('drawingCanvas');
      if (drawCanvasEl) {
        const drawTools = new Set(['pen','highlighter','line','rectangle','circle','eraser']);
        drawCanvasEl.classList.toggle('active', drawTools.has(tool));
      }
    } catch(_){ }

    this.updateCanvasCursor();
  },

  /**
   * Select a drawing color
   */
  selectColor(color) {
    AppState.currentColor = color;
    
    document.querySelectorAll('.color-option').forEach(option => {
      option.classList.remove('selected');
    });
    document.querySelector(`[data-color="${color}"]`)?.classList.add('selected');
  },

  /**
   * Update canvas cursor based on current tool
   */
  updateCanvasCursor() {
    if (!AppState.mainCanvas) {
      console.warn('⚠️ Main canvas not available for cursor update');
      return;
    }

    try {
      AppState.mainCanvas.className = 'main-canvas';
      
      if (AppState.traybarVisible) {
        AppState.mainCanvas.classList.add('traybar-visible');
      }
      
      switch(AppState.currentTool) {
        case 'hand':
          AppState.mainCanvas.classList.add('hand-mode');
          break;
        case 'select':
          AppState.mainCanvas.classList.add('select-mode');
          break; 
        case 'eraser':
          AppState.mainCanvas.classList.add('eraser-mode');
          AppState.mainCanvas.style.cursor = 'cell';
          break;
        default:
          AppState.mainCanvas.style.cursor = 'default';
      }
    } catch(err) {
      console.error('❌ Error updating cursor:', err);
    }
  },

  /**
   * Handle toolbar button actions
   */
  handleToolbarAction(action) {
    switch(action) {
      case 'move':
        this.selectTool('hand');
        break;
      case 'zoom-in':
        Canvas.zoomIn();
        break;
      case 'fit':
        Canvas.fitToScreen();
        break;
      case 'clear-board':
        if (confirm('Are you sure you want to completely clear the board? This cannot be undone.')) {
          AppState.ctx.clearRect(0, 0, AppState.canvas.width, AppState.canvas.height);
          AppState.boardData.elementsMeta = [];
          if (document.getElementById('canvasElements')) {
            document.getElementById('canvasElements').innerHTML = '';
          }
          History.saveState();
          try { Storage.saveBoardState(); } catch(_){ }
          try {
            if (window.CD && window.CD.boardId && typeof CollaboSocket !== 'undefined') {
              const boardNumeric = String(window.CD.boardId).replace(/^board-/, '');
              CollaboSocket.publishElement(boardNumeric, {
                kind: 'erase',
                payload: { x: AppState.canvas.width/2, y: AppState.canvas.height/2, radius: Math.max(AppState.canvas.width, AppState.canvas.height) * 2 }
              });
            }
          } catch(err){}
        }
        break;
      case 'download-image':
        try {
          const dataUrl = AppState.canvas.toDataURL('image/png');
          const a = document.createElement('a');
          a.href = dataUrl;
          a.download = (AppState.boardData.name ? AppState.boardData.name.replace(/[^a-z0-9]/gi, '_').toLowerCase() : 'collabodraw') + '.png';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        } catch(err) {
          console.error('Failed to download image', err);
        }
        break;
    }
  },

  /**
   * Toggle traybar visibility
   */
  toggleTraybar() {
    const traybar = document.getElementById('traybar');
    const toggle = document.querySelector('.traybar-toggle');
    const mainCanvas = document.getElementById('mainCanvas');
    
    AppState.traybarVisible = !AppState.traybarVisible;
    
    if (AppState.traybarVisible) {
      traybar.classList.remove('hidden');
      traybar.classList.add('expanded');
      toggle.innerHTML = '◀';
      mainCanvas.classList.add('traybar-visible');
    } else {
      traybar.classList.add('hidden');
      traybar.classList.remove('expanded');
      toggle.innerHTML = '▶';
      mainCanvas.classList.remove('traybar-visible');
    }
  },

  /**
   * Toggle timer start/stop. Broadcasts the change so collaborators' timers stay in sync -
   * previously this only ever updated the local display, so each viewer saw a different timer.
   */
  toggleTimer() {
    if (AppState.timerRunning) {
      clearInterval(AppState.timerInterval);
      AppState.timerRunning = false;
    } else {
      AppState.timerInterval = setInterval(() => {
        AppState.timerSeconds++;
        this.updateTimerDisplay();
      }, 1000);
      AppState.timerRunning = true;
    }
    this.broadcastTimerState();
  },

  broadcastTimerState() {
    try {
      if (window.CD && window.CD.boardId && typeof CollaboSocket !== 'undefined') {
        const boardNumeric = String(window.CD.boardId).replace(/^board-/, '');
        CollaboSocket.publishElement(boardNumeric, {
          kind: 'timer',
          payload: { running: AppState.timerRunning, seconds: AppState.timerSeconds }
        });
      }
    } catch (_) { }
  },

  /**
   * Apply a timer state received from another collaborator (does not re-broadcast).
   */
  syncTimerState(running, seconds) {
    if (typeof seconds === 'number' && seconds >= 0) AppState.timerSeconds = seconds;
    if (running && !AppState.timerRunning) {
      AppState.timerInterval = setInterval(() => {
        AppState.timerSeconds++;
        this.updateTimerDisplay();
      }, 1000);
      AppState.timerRunning = true;
    } else if (!running && AppState.timerRunning) {
      clearInterval(AppState.timerInterval);
      AppState.timerRunning = false;
    }
    this.updateTimerDisplay();
  },

  /**
   * Update timer display
   */
  updateTimerDisplay() {
    const minutes = Math.floor(AppState.timerSeconds / 60);
    const seconds = AppState.timerSeconds % 60;
    const display = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    const timerEl = document.getElementById('timerDisplay');
    if (timerEl) timerEl.textContent = display;
  },

  /**
   * Enable/disable properties controls depending on selection state
   */
  setPropertiesEnabled(enabled) {
    ['bgColor', 'borderColor', 'opacity'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = !enabled;
    });
  },

  /**
   * Reset properties panel UI when no element is selected
   */
  resetPropertiesPanel() {
    const bgColor = document.getElementById('bgColor');
    const borderColor = document.getElementById('borderColor');
    const opacity = document.getElementById('opacity');

    if (bgColor) bgColor.value = '#ffffff';
    if (borderColor) borderColor.value = '#000000';
    if (opacity) opacity.value = 100;

    this.setPropertiesEnabled(false);
  },

  /**
   * Update properties panel for selected element
   */
  updatePropertiesPanel(element) {
    const bgColor = document.getElementById('bgColor');
    const borderColor = document.getElementById('borderColor');
    const opacity = document.getElementById('opacity');
    
    if (!bgColor || !borderColor || !opacity) return;
    if (!element) {
      this.resetPropertiesPanel();
      return;
    }

    this.setPropertiesEnabled(true);
    
    const computedStyle = window.getComputedStyle(element);
    const bgHex = this.rgbToHex(element.style.backgroundColor || computedStyle.backgroundColor || '#ffffff');
    const borderHex = this.rgbToHex(element.style.borderColor || computedStyle.borderColor || '#000000');
    const opacityValue = Math.round((parseFloat(computedStyle.opacity) || 1) * 100);

    bgColor.value = bgHex || '#ffffff';
    borderColor.value = borderHex || '#000000';
    opacity.value = Number.isFinite(opacityValue) ? Math.max(0, Math.min(100, opacityValue)) : 100;

    const applyToSelected = (fn) => {
      const selected = Array.isArray(AppState.selectedElements) && AppState.selectedElements.length > 0
        ? AppState.selectedElements
        : [element];

      selected.forEach((el) => {
        if (!el) return;
        fn(el);
      });
      History.saveState();
    };
    
    bgColor.onchange = () => {
      applyToSelected((el) => {
        el.style.backgroundColor = bgColor.value;
      });
    };
    
    borderColor.onchange = () => {
      applyToSelected((el) => {
        if (!el.style.borderWidth || el.style.borderWidth === '0px') {
          el.style.borderWidth = '1px';
          el.style.borderStyle = 'solid';
        }
        el.style.borderColor = borderColor.value;
      });
    };
    
    opacity.oninput = () => {
      applyToSelected((el) => {
        el.style.opacity = opacity.value / 100;
      });
    };
  },

  /**
   * Convert RGB to Hex
   */
  rgbToHex(rgb) {
    if (!rgb || typeof rgb !== 'string') return '#000000';
    if (rgb.startsWith('#')) return rgb.length === 9 ? rgb.slice(0, 7) : rgb;
    if (rgb === 'transparent') return '#ffffff';

    const result = rgb.match(/\d+(\.\d+)?/g);
    if (!result || result.length < 3) return '#000000';

    const [r, g, b] = result.slice(0, 3).map((x) => Math.max(0, Math.min(255, Math.round(parseFloat(x)))));
    return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
  },

  /**
   * Reflect the server-reported write permission (AppState.canWrite) in the UI: disables
   * drawing tools and the canvas surface for viewers. This is a UX affordance, not the
   * security boundary - the actual enforcement is server-side (BoardApiController's
   * canWrite check on saves, and the owner/editor check in CollaborationWsController's
   * element/version handlers), so a viewer who bypasses this client-side can still only
   * fail their write server-side, not corrupt the board.
   */
  applyReadOnlyMode(isReadOnly) {
    const toolbar = document.querySelector('.toolbar, #toolbar');
    if (toolbar) {
      toolbar.querySelectorAll('button, input, select').forEach((el) => {
        el.disabled = !!isReadOnly;
      });
    }
    const canvasElements = document.getElementById('canvasElements');
    if (canvasElements) {
      canvasElements.style.pointerEvents = isReadOnly ? 'none' : '';
    }
    const drawingCanvas = document.getElementById('drawingCanvas');
    if (drawingCanvas) {
      drawingCanvas.style.pointerEvents = isReadOnly ? 'none' : '';
    }
    const banner = document.getElementById('readOnlyBanner');
    if (banner) {
      banner.style.display = isReadOnly ? 'block' : 'none';
    }
  },

  /**
   * Show notification/toast
   */
  showNotification(message) {
    const notification = document.getElementById('notification');
    if (notification) {
      // textContent, not innerHTML: this renders whatever string is passed in, and some
      // callers build that string from board/template names - keep it a text sink so it
      // can never become an innerHTML injection point.
      notification.textContent = message;
      notification.classList.add('show');
    }

    try {
      if (window.NotificationService) {
        window.NotificationService.push(message, 'info');
      }
    } catch (_) {}
    
    setTimeout(() => {
      if (notification) notification.classList.remove('show');
    }, 3000);
  },

  /**
   * Show help/shortcuts
   */
  showHelp() {
    const help = document.getElementById('shortcutsHelp');
    if (help) {
      help.classList.add('show');
      setTimeout(() => {
        help.classList.remove('show');
      }, 5000);
    }
  },

  /**
   * Initialize UI
   */
  initialize() {
    this.updateUserAvatars();
    Storage.updateVersionHistory();
    this.updateActiveUsers();
    this.resetPropertiesPanel();
    
    const boardNameInput = document.getElementById('boardName');
    if (boardNameInput && !boardNameInput.disabled) {
      boardNameInput.addEventListener('blur', function() {
        AppState.boardData.name = this.value;
        History.saveState();
      });
    }
  },

  /**
   * Update user avatars
   */
  updateUserAvatars() {
    const userAvatars = document.getElementById('userAvatars');
    if (!userAvatars) return;
    
    userAvatars.innerHTML = '';
    
    const currentUser = AppState.getCurrentUser();
    const mergedUsers = this.canonicalizePresenceUsers([
      currentUser,
      ...(Array.isArray(AppState.users) ? AppState.users : [])
    ]);
    AppState.users = mergedUsers;
    
    AppState.users.forEach((user, index) => {
      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      avatar.style.background = user.color;
      avatar.dataset.tooltip = user.name + (index === 0 ? ' (You)' : '');
      avatar.textContent = user.initials;
      userAvatars.appendChild(avatar);
    });
  },

  /**
   * Update active users panel
   */
  updateActiveUsers() {
    const activeUsers = document.getElementById('activeUsers');
    if (!activeUsers) return;
    
    AppState.users = this.canonicalizePresenceUsers(AppState.users.length ? AppState.users : [AppState.getCurrentUser()]);
    
    const userCount = AppState.users.length;
    
    activeUsers.innerHTML = `
      <div style="margin-bottom: 8px; font-weight: 500;">Online (${userCount})</div>
      ${AppState.users.map(user => `
        <div style="display: flex; align-items: center; gap: 8px; padding: 4px 0;">
          <span style="background: ${escapeHtml(user.color)}; width: 12px; height: 12px; border-radius: 50%; display: inline-block;"></span>
          <span>${escapeHtml(user.name)}</span>
        </div>
      `).join('')}
    `;
  }
};



/* ---- canvas.js ---- */
/**
 * canvas.js - Canvas rendering and view management
 * Handles zoom, pan, canvas resizing, and remote cursor rendering
 */

const Canvas = {
  /**
   * Resize canvas to match viewport
   */
  resizeCanvas() {
    const rect = AppState.mainCanvas.getBoundingClientRect();
    AppState.canvas.width = rect.width;
    AppState.canvas.height = rect.height;
  },

  /**
   * Zoom in
   */
  zoomIn() {
    AppState.zoomLevel = Math.min(AppState.zoomLevel * AppState.CONFIG.ZOOM_STEP, AppState.CONFIG.ZOOM_MAX);
    this.updateZoom();
  },

  /**
   * Zoom out
   */
  zoomOut() {
    AppState.zoomLevel = Math.max(AppState.zoomLevel / AppState.CONFIG.ZOOM_STEP, AppState.CONFIG.ZOOM_MIN);
    this.updateZoom();
  },

  /**
   * Fit to screen
   */
  fitToScreen() {
    AppState.zoomLevel = 1;
    AppState.panX = 0;
    AppState.panY = 0;
    this.updateZoom();
  },

  /**
   * Update zoom transform
   */
  updateZoom() {
    AppState.mainCanvas.style.transform = `scale(${AppState.zoomLevel}) translate(${AppState.panX}px, ${AppState.panY}px)`;
    const zoomEl = document.getElementById('zoomLevel');
    if (zoomEl) {
      zoomEl.textContent = Math.round(AppState.zoomLevel * 100) + '%';
    }
  },

  /**
   * Render remote user cursors
   */
  renderRemoteCursors() {
    const container = document.getElementById('userCursors');
    if (!container) return;
    container.innerHTML = '';

    const parseColorToRgb = (color) => {
      if (!color || typeof color !== 'string') return null;

      const hex = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (hex) {
        let value = hex[1];
        if (value.length === 3) {
          value = value.split('').map((ch) => ch + ch).join('');
        }
        return {
          r: parseInt(value.slice(0, 2), 16),
          g: parseInt(value.slice(2, 4), 16),
          b: parseInt(value.slice(4, 6), 16)
        };
      }

      const rgb = color.match(/^rgba?\(([^)]+)\)$/i);
      if (rgb) {
        const parts = rgb[1].split(',').map((p) => parseFloat(p.trim()));
        if (parts.length >= 3) {
          return { r: parts[0], g: parts[1], b: parts[2] };
        }
      }

      const hsl = color.match(/^hsla?\(([^)]+)\)$/i);
      if (hsl) {
        const parts = hsl[1].split(',').map((p) => p.trim());
        if (parts.length >= 3) {
          const h = ((parseFloat(parts[0]) % 360) + 360) % 360;
          const s = Math.max(0, Math.min(100, parseFloat(parts[1]))) / 100;
          const l = Math.max(0, Math.min(100, parseFloat(parts[2]))) / 100;
          const c = (1 - Math.abs(2 * l - 1)) * s;
          const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
          const m = l - c / 2;
          let r1 = 0, g1 = 0, b1 = 0;

          if (h < 60) { r1 = c; g1 = x; }
          else if (h < 120) { r1 = x; g1 = c; }
          else if (h < 180) { g1 = c; b1 = x; }
          else if (h < 240) { g1 = x; b1 = c; }
          else if (h < 300) { r1 = x; b1 = c; }
          else { r1 = c; b1 = x; }

          return {
            r: Math.round((r1 + m) * 255),
            g: Math.round((g1 + m) * 255),
            b: Math.round((b1 + m) * 255)
          };
        }
      }

      return null;
    };

    const getReadableTextColor = (bgColor) => {
      const rgb = parseColorToRgb(bgColor);
      if (!rgb) return '#ffffff';
      const luminance = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b);
      return luminance > 165 ? '#111827' : '#ffffff';
    };
    
    Object.keys(AppState.remoteCursors).forEach(key => {
      const c = AppState.remoteCursors[key];
      const el = document.createElement('div');
      el.className = 'user-cursor';
      el.style.position = 'absolute';
      el.style.left = `${Math.max(0, Math.floor(c.x))}px`;
      el.style.top = `${Math.max(0, Math.floor(c.y))}px`;
      el.style.pointerEvents = 'none';
      el.style.transform = 'translate(-4px, -28px)';

      const bubble = document.createElement('div');
      bubble.style.display = 'inline-flex';
      bubble.style.flexDirection = 'column';
      bubble.style.alignItems = 'flex-start';
      bubble.style.gap = '4px';

      const label = document.createElement('div');
      label.textContent = c.name || 'User';
  label.style.background = c.color || 'rgba(16, 185, 129, 0.95)';
  label.style.color = getReadableTextColor(c.color);
      label.style.padding = '4px 9px';
      label.style.borderRadius = '999px';
      label.style.fontSize = '12px';
      label.style.fontWeight = '700';
      label.style.lineHeight = '1';
      label.style.whiteSpace = 'nowrap';
      label.style.boxShadow = '0 6px 14px rgba(0,0,0,0.18)';

      const pointer = document.createElement('div');
      pointer.style.width = '10px';
      pointer.style.height = '10px';
      pointer.style.borderRadius = '50%';
      pointer.style.background = c.color;
      pointer.style.boxShadow = '0 0 0 2px rgba(255,255,255,0.95), 0 4px 10px rgba(0,0,0,0.15)';

      bubble.appendChild(label);
      bubble.appendChild(pointer);
      el.appendChild(bubble);
      container.appendChild(el);
    });
  }
};



/* ---- storage.js ---- */
/**
 * storage.js - Board persistence and state management
 * Handles localStorage, server persistence, versioning
 */

const Storage = {
  getBoardStorageKey() {
    const boardId = AppState.getBoardId();
    return boardId ? `collabodraw-board-${boardId}` : 'collabodraw-board';
  },

  getVersionHistoryKey() {
    const boardId = AppState.getBoardId();
    return boardId ? `collabodraw-versions-${boardId}` : 'collabodraw-versions';
  },

  resetBoardState() {
    const container = document.getElementById('canvasElements');
    if (container) {
      container.innerHTML = '';
    }

    if (AppState.ctx && AppState.canvas) {
      AppState.ctx.clearRect(0, 0, AppState.canvas.width, AppState.canvas.height);
    }

    AppState.boardData = {
      name: AppState.boardData?.name || 'Untitled Board',
      elements: '',
      settings: {}
    };

    AppState.selectedElements = [];
    AppState.clipboard = [];
  },

  applyBoardState(state) {
    if (!state || typeof state !== 'object') return false;

    const container = document.getElementById('canvasElements');
    const elements = typeof state.elements === 'string' ? state.elements : '';
    const settings = state.settings && typeof state.settings === 'object' ? state.settings : {};

    AppState.boardData = {
      name: typeof state.name === 'string' && state.name.trim() ? state.name : (AppState.boardData?.name || 'Untitled Board'),
      elements,
      settings
    };

    if (container) {
      container.innerHTML = elements;
      document.querySelectorAll('.canvas-element').forEach(el => ElementManager.setupElementInteraction(el));
    }

    const nameInput = document.getElementById('boardName');
    if (nameInput && AppState.boardData.name) {
      nameInput.value = AppState.boardData.name;
    }

    if (settings.zoom) {
      AppState.zoomLevel = Number(settings.zoom) || AppState.zoomLevel;
      Canvas.updateZoom();
    }
    if (settings.timer != null) {
      AppState.timerSeconds = Number(settings.timer) || 0;
      UIControls.updateTimerDisplay();
    }
    if (settings.tool) {
      UIControls.selectTool(settings.tool);
    }
    if (settings.color) {
      UIControls.selectColor(settings.color);
    }

    try {
      const snap = document.getElementById('wb-snapshot');
      if (snap && snap.src && AppState.ctx) {
        const img = new Image();
        img.onload = () => {
          try {
            AppState.ctx.clearRect(0, 0, AppState.canvas.width, AppState.canvas.height);
            AppState.ctx.drawImage(img, 0, 0);
          } catch (_) {}
        };
        img.src = snap.src;
      }
    } catch (_) {}

    return true;
  },

  /**
   * Save board state to localStorage and server
   */
  saveBoardState() {
    const container = document.getElementById('canvasElements');
    if (!container) return;
    
    // Embed canvas snapshot
    try {
      const drawingCanvas = document.getElementById('drawingCanvas');
      if (drawingCanvas && container) {
        let snap = container.querySelector('#wb-snapshot');
        if (!snap) {
          snap = document.createElement('img');
          snap.id = 'wb-snapshot';
          snap.alt = 'canvas-snapshot';
          snap.style.display = 'none';
          container.appendChild(snap);
        }
        snap.src = drawingCanvas.toDataURL('image/png');
      }
    } catch(_){ }
    
    AppState.boardData.elements = container.innerHTML;
    AppState.boardData.name = document.getElementById('boardName')?.value || AppState.boardData.name;
    AppState.boardData.settings = {
      zoom: AppState.zoomLevel,
      pan: { x: AppState.panX, y: AppState.panY },
      timer: AppState.timerSeconds,
      tool: AppState.currentTool,
      color: AppState.currentColor
    };
    
    localStorage.setItem(this.getBoardStorageKey(), JSON.stringify(AppState.boardData));

    // Persist to server
    try {
      if (window.CD && window.CD.boardId && AppState.canWrite !== false) {
        const id = window.CD.boardId;
        fetch(`/api/boards/${id}/content`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            elements: AppState.boardData.elements,
            settings: AppState.boardData.settings,
            name: AppState.boardData.name,
            expectedLastModified: AppState.lastModified || null
          })
        }).then(res => this.handleSaveResponse(res)).catch(() => {/* ignore background errors */});
      }
    } catch (e) { /* ignore */ }

    this.addToVersionHistory();
  },

  /**
   * Shared response handling for both the silent autosave path (saveBoardState) and the
   * explicit Save button (manualSave). On a 409 the server is telling us someone else saved
   * this board after we last loaded it - warn once rather than silently clobbering their
   * change on the next autosave tick.
   */
  async handleSaveResponse(response) {
    if (response.ok) {
      try {
        const data = await response.json();
        if (data && data.lastModified) AppState.lastModified = data.lastModified;
      } catch (_) {}
      return true;
    }

    if (response.status === 409) {
      try {
        const data = await response.json();
        if (data && data.currentLastModified) AppState.lastModified = data.currentLastModified;
      } catch (_) {}
      if (!this._warnedConflict) {
        this._warnedConflict = true;
        UIControls.showNotification('Someone else saved changes to this board. Reload to see the latest version.');
      }
      return false;
    }

    return false;
  },

  /**
   * Load board state from localStorage
   */
  async loadBoardState() {
    const boardId = AppState.getBoardId();
    if (boardId) {
      try {
        const response = await fetch(`/api/boards/${boardId}/content`, { credentials: 'include' });
        if (response.ok) {
          const data = await response.json();
          AppState.lastModified = data.lastModified || null;
          AppState.role = data.role || null;
          AppState.canWrite = data.canWrite !== false;
          if (typeof UIControls !== 'undefined' && typeof UIControls.applyReadOnlyMode === 'function') {
            UIControls.applyReadOnlyMode(!AppState.canWrite);
          }
          if (data && (typeof data.elements === 'string' || data.settings || data.name)) {
            const applied = this.applyBoardState({
              name: data.name || AppState.boardData?.name || 'Untitled Board',
              elements: data.elements || '',
              settings: data.settings || {}
            });
            if (applied) {
              localStorage.setItem(this.getBoardStorageKey(), JSON.stringify(AppState.boardData));
              return;
            }
          }
        }
      } catch (error) {
        console.warn('Failed to load board from server, falling back to local cache:', error);
      }
    }

    const saved = localStorage.getItem(this.getBoardStorageKey());
    if (!saved) {
      this.resetBoardState();
      return;
    }

    try {
      const parsed = JSON.parse(saved);
      this.applyBoardState(parsed);
    } catch (e) {
      console.error('Failed to load board state:', e);
    }
  },

  /**
   * Get version history from localStorage
   */
  getVersionHistory() {
    const history = JSON.parse(localStorage.getItem(this.getVersionHistoryKey()) || '[]');
    return history.slice(0, 10);
  },

  /**
   * Add to version history
   */
  addToVersionHistory() {
    const versions = this.getVersionHistory();
    const now = new Date();
    const timestamp = now.toLocaleTimeString();
    
    const newVersion = {
      id: AppState.generateId(),
      timestamp: timestamp,
      description: 'Auto-save',
      data: JSON.stringify(AppState.boardData)
    };
    
    versions.unshift(newVersion);
    versions.splice(10);
    
    localStorage.setItem(this.getVersionHistoryKey(), JSON.stringify(versions));
    this.updateVersionHistory();

    // Broadcast version event
    try {
      if (AppState.wsBoardId && window.CollaboSocket) {
        CollaboSocket.publishVersion(AppState.wsBoardId, {
          id: newVersion.id,
          description: newVersion.description,
          timestamp: newVersion.timestamp
        });
      }
    } catch(_){}
  },

  /**
   * Update version history UI
   */
  updateVersionHistory() {
    const versionHistory = document.getElementById('versionHistory');
    if (!versionHistory) return;

    const versions = this.getVersionHistory();

    // Built with DOM APIs (not an innerHTML template string) so version.id/description -
    // which can arrive from a remote WS "version" event, not just this browser's own local
    // history - can never break out of an HTML/attribute context into script.
    versionHistory.innerHTML = '';

    if (!versions.length) {
      const empty = document.createElement('div');
      empty.className = 'version-empty';
      empty.style.cssText = 'font-size:13px;color:var(--gray);padding:4px 0;';
      empty.textContent = 'No versions saved yet - your first save will appear here.';
      versionHistory.appendChild(empty);
      return;
    }

    versions.forEach(version => {
      const item = document.createElement('div');
      item.className = 'version-item';
      item.dataset.versionId = version.id;

      const icon = document.createElement('span');
      const iconSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      iconSvg.setAttribute('class', 'icon');
      iconSvg.setAttribute('aria-hidden', 'true');
      const iconUse = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      iconUse.setAttribute('href', '#icon-clock');
      iconSvg.appendChild(iconUse);
      icon.appendChild(iconSvg);

      const label = document.createElement('span');
      label.textContent = `${version.timestamp} - ${version.description}`;

      item.appendChild(icon);
      item.appendChild(label);
      item.addEventListener('click', () => this.restoreVersion(version.id));
      versionHistory.appendChild(item);
    });
  },

  /**
   * Restore a previous version
   */
  restoreVersion(versionId) {
    if (!confirm('Are you sure you want to restore this version? Current changes will be lost.')) {
      return;
    }
    
    const versions = this.getVersionHistory();
    const version = versions.find(v => v.id === versionId);
    
    if (version) {
      try {
        AppState.boardData = JSON.parse(version.data);
        document.getElementById('canvasElements').innerHTML = AppState.boardData.elements;
        document.getElementById('boardName').value = AppState.boardData.name;

        if (AppState.boardData.settings) {
          if (AppState.boardData.settings.zoom) {
            AppState.zoomLevel = AppState.boardData.settings.zoom;
            Canvas.updateZoom();
          }
          if (AppState.boardData.settings.timer != null) {
            AppState.timerSeconds = AppState.boardData.settings.timer;
            UIControls.updateTimerDisplay();
          }
          if (AppState.boardData.settings.tool) UIControls.selectTool(AppState.boardData.settings.tool);
          if (AppState.boardData.settings.color) UIControls.selectColor(AppState.boardData.settings.color);
        }

        try {
          const snap = document.getElementById('wb-snapshot');
          if (snap && snap.src && AppState.ctx) {
            const img = new Image();
            img.onload = () => {
              try {
                AppState.ctx.clearRect(0, 0, AppState.canvas.width, AppState.canvas.height);
                AppState.ctx.drawImage(img, 0, 0);
              } catch (_) {}
            };
            img.src = snap.src;
          }
        } catch (_) {}
        
        document.querySelectorAll('.canvas-element').forEach(el => ElementManager.setupElementInteraction(el));
        
        UIControls.showNotification('Version restored: ' + version.timestamp);
      } catch (e) {
        console.error('Failed to restore version:', e);
        UIControls.showNotification('Failed to restore version');
      }
    }
  },

  /**
   * Manually save to server
   */
  manualSave() {
    if (History.isSaving) {
      return;
    }
    
    History.isSaving = true;
    const boardId = AppState.getBoardId();
    const container = document.getElementById('canvasElements');
    
    if (!container) {
      console.error('❌ Canvas container not found');
      History.isSaving = false;
      return;
    }
    
    const saveData = {
      elements: container.innerHTML,
      settings: {
        zoom: AppState.zoomLevel,
        pan: { x: AppState.panX, y: AppState.panY },
        timer: AppState.timerSeconds,
        tool: AppState.currentTool,
        color: AppState.currentColor
      },
      name: document.getElementById('boardName')?.value || AppState.boardData.name || 'Untitled Board',
      expectedLastModified: AppState.lastModified || null
    };

    fetch(`/api/boards/${boardId}/content`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(saveData)
    })
    .then(response => {
      if (response.status === 409) {
        this.handleSaveResponse(response);
        History.isSaving = false;
        return null;
      }
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
      return response.json();
    })
    .then(data => {
      if (!data) return; // conflict already handled above
      if (data.lastModified) AppState.lastModified = data.lastModified;
      UIControls.showNotification('Saved successfully');
      History.isSaving = false;
    })
    .catch(error => {
      console.error('❌ Error saving board:', error);
      UIControls.showNotification('Error saving board');
      History.isSaving = false;
    });
  },

  /**
   * Setup auto-save timer
   */
  setupAutoSave() {
    setInterval(() => {
      const boardId = AppState.getBoardId();
      const container = document.getElementById('canvasElements');
      
      if (!container || !boardId) return;
      
      const currentState = History.createStateSnapshot();
      
      if (!History.lastSaveState || History.lastSaveState.checksum !== currentState.checksum) {
        this.manualSave();
      }
    }, AppState.CONFIG.AUTO_SAVE_INTERVAL);
  }
};



/* ---- realtime.js ---- */
/**
 * realtime.js - Real-time collaboration via WebSocket
 * Handles STOMP subscription, remote cursors, element sync
 */

const RealTime = {
  _serverParticipants: [],

  resetPresenceState() {
    this._serverParticipants = [];
    AppState.remoteCursors = {};
    AppState.users = [];
    AppState._lastParticipants = new Set();
  },

  getPresenceIdentity(userId, username, clientId) {
    if (userId !== null && userId !== undefined && userId !== '') {
      return `user:${userId}`;
    }
    if (clientId) {
      return `client:${clientId}`;
    }
    if (username) {
      return `name:${String(username).toLowerCase()}`;
    }
    return null;
  },

  rebuildPresenceUsers() {
    const usersById = new Map();

    const upsert = (identity, userId, name, color) => {
      if (!identity) return;
      usersById.set(String(identity), {
        id: String(identity),
        userId: userId ?? identity,
        name: name || 'User',
        initials: ((name || 'U').substring(0, 2) || 'U').toUpperCase(),
        color: color || this.colorFromString(String(name || userId || identity))
      });
    };

    const me = AppState.getCurrentUser();
    const meIdentity = this.getPresenceIdentity(window.CD && window.CD.currentUserId, me && me.name, me && me.id);
    if (meIdentity) {
      upsert(meIdentity, window.CD && window.CD.currentUserId ? window.CD.currentUserId : me.id, me.name, me.color);
    }

    (this._serverParticipants || []).forEach((p) => {
      const identity = this.getPresenceIdentity(p.userId, p.name, null);
      upsert(identity, p.userId, p.name, p.color);
    });

    Object.keys(AppState.remoteCursors || {}).forEach((key) => {
      const c = AppState.remoteCursors[key];
      const identity = this.getPresenceIdentity(c.userId, c.name, c.clientId || key);
      upsert(identity, c.userId, c.name, c.color);
    });

    AppState.users = Array.from(usersById.values());
    UIControls.updateActiveUsers();
    this.updateAvatarDisplay();
  },

  /**
   * Start real-time synchronization
   */
  startSync() {
    try {
      this.resetPresenceState();

      let bid = window.CD && window.CD.boardId;
      if (!bid) return;
      if (typeof bid === 'string') bid = parseInt(bid.replace(/^board-/, ''), 10);
      if (typeof bid === 'number') bid = parseInt(bid, 10);
      if (!bid || isNaN(bid)) return;
      AppState.wsBoardId = bid;

      if (!window.CollaboSocket) {
        console.warn('Realtime client (CollaboSocket) not loaded');
        return;
      }

      CollaboSocket.connect(() => {
        CollaboSocket.joinBoard(AppState.wsBoardId);
        CollaboSocket.startHeartbeat(AppState.wsBoardId, 15000);

        this.fetchAndReplayEvents(AppState.wsBoardId).catch(e => console.warn('Replay failed', e));

        // Participants
        if (AppState.wsSubscriptions.participants) { try { AppState.wsSubscriptions.participants.unsubscribe(); } catch(_){} }
        AppState.wsSubscriptions.participants = CollaboSocket.subscribeParticipants(AppState.wsBoardId, (items) => {
          this.handleParticipants(items);
        });

        // Presence events (immediate join/leave notifications)
        if (AppState.wsSubscriptions.presence) { try { AppState.wsSubscriptions.presence.unsubscribe(); } catch(_){} }
        AppState.wsSubscriptions.presence = CollaboSocket.subscribePresence(AppState.wsBoardId, (evt) => {
          this.handlePresenceEvent(evt);
        });

        // Cursors
        if (AppState.wsSubscriptions.cursors) { try { AppState.wsSubscriptions.cursors.unsubscribe(); } catch(_){} }
        AppState.wsSubscriptions.cursors = CollaboSocket.subscribeCursors(AppState.wsBoardId, (evt) => {
          this.handleCursorEvent(evt);
        });

        // Versions
        if (AppState.wsSubscriptions.versions) { try { AppState.wsSubscriptions.versions.unsubscribe(); } catch(_){} }
        AppState.wsSubscriptions.versions = CollaboSocket.subscribeVersions(AppState.wsBoardId, (evt) => {
          this.handleVersionEvent(evt);
        });

        // Elements
        if (AppState.wsSubscriptions.elements) { try { AppState.wsSubscriptions.elements.unsubscribe(); } catch(_){} }
        AppState.wsSubscriptions.elements = CollaboSocket.subscribeElements(AppState.wsBoardId, (payload, meta) => {
          this.handleElementEvent(payload, meta);
        });
        // Events
        window.addEventListener('rt:connected', () => {
          const overlay = document.getElementById('connectionOverlay');
          if (overlay) overlay.style.display = 'none';
        });
        window.addEventListener('rt:disconnected', () => {
          const overlay = document.getElementById('connectionOverlay');
          if (overlay) overlay.style.display = 'flex';
        });

      });

      window.addEventListener('beforeunload', () => {
        try { if (AppState.wsBoardId) CollaboSocket.leaveBoard(AppState.wsBoardId); } catch(_){}
        try { CollaboSocket.disconnect(); } catch(_){}
      });
    } catch (e) {
      console.warn('Failed to start realtime sync:', e);
    }
  },

  /**
   * Handle participant join/leave events
   */
  handleParticipants(items) {
    try {
      const mapped = (items || []).map(p => ({
        id: p.userId,
        userId: p.userId,
        name: p.username,
        initials: (p.username || 'U').substring(0,2).toUpperCase(),
        color: this.colorFromString(p.username || String(p.userId))
      }));

      const current = new Set(mapped.map(m => `user:${m.userId}`));
      const joined = [];
      const left = [];
      
      current.forEach(n => { if (!AppState._lastParticipants.has(n)) joined.push(n); });
      AppState._lastParticipants.forEach(n => { if (!current.has(n)) left.push(n); });
      
      // Specific join/leave messages are sent via presence events - skip generic messages here
      
      AppState._lastParticipants = current;
      this._serverParticipants = mapped;
      this.rebuildPresenceUsers();
    } catch (e) { console.warn('participants mapping failed', e); }
  },

  /**
   * Handle immediate join/leave presence events
   */
  handlePresenceEvent(evt) {
    try {
      if (!evt || evt.type !== 'presence') return;
      const username = evt.username || 'User';
      if (evt.action === 'join') {
        this.notify(`${username} joined the session`);
      } else if (evt.action === 'leave') {
        this.notify(`${username} left the session`);
      }
    } catch (e) { console.warn('presence event handling failed', e); }
  },

  /**
   * Handle cursor position updates
   */
  handleCursorEvent(evt) {
    if (!evt || evt.type !== 'cursor') return;
    
    const myClientId = AppState.getClientId();
    const remoteName = evt.displayName || evt.username || String(evt.userId || '');
    if (evt.clientId && myClientId && evt.clientId === myClientId) return;
    
    const key = evt.userId || evt.clientId || remoteName || 'unknown';
    AppState.remoteCursors[key] = {
      x: evt.x || 0,
      y: evt.y || 0,
      name: remoteName,
      userId: evt.userId || null,
      clientId: evt.clientId || null,
      color: this.colorFromString(remoteName || String(evt.userId || ''))
    };

    this.rebuildPresenceUsers();
    Canvas.renderRemoteCursors();
  },

  /**
   * Handle remote element events
   */
  handleElementEvent(payload, meta) {
    try {
      if (!meta || !meta.kind) return;
      const kind = meta.kind;
      const myClientId = AppState.getClientId();

      // Ignore only this tab's own live stroke echoes; do not suppress same-user other tabs.
      if (!meta.replay && kind === 'stroke' && payload && payload.originClientId && myClientId && payload.originClientId === myClientId) {
        return;
      }
      
      if (kind === 'stroke' && payload && Array.isArray(payload.points)) {
        DrawingTools.renderRemoteStroke(payload);
      } else if (kind === 'shape' && payload) {
        DrawingTools.renderRemoteShape(payload);
      } else if (kind === 'sticky' && payload) {
        if (!document.querySelector(`[data-id="${payload.id}"]`)) {
          const prevSuppress = ElementManager._suppressBroadcast;
          ElementManager._suppressBroadcast = true;
          let el = null;
          try {
            el = ElementManager.createStickyNote(payload.x, payload.y);
          } finally {
            ElementManager._suppressBroadcast = prevSuppress;
          }
          if (el) el.dataset.id = payload.id;
          if (el && payload.zIndex) {
            el.style.zIndex = payload.zIndex;
            if (parseInt(payload.zIndex, 10) > ElementManager.lastZIndex) ElementManager.lastZIndex = parseInt(payload.zIndex, 10);
          }
        }
      } else if (kind === 'sticky-update' && payload) {
        const el = document.querySelector(`[data-id="${payload.id}"]`);
        if (el) {
          const ti = el.querySelector('.sticky-title');
          const ta = el.querySelector('.sticky-content');
          if (ti && typeof payload.title === 'string') ti.value = payload.title;
          if (ta && typeof payload.content === 'string') ta.value = payload.content;
        }
      } else if (kind === 'text' && payload) {
        if (!document.querySelector(`[data-id="${payload.id}"]`)) {
          const prevSuppress = ElementManager._suppressBroadcast;
          ElementManager._suppressBroadcast = true;
          let el = null;
          try {
            el = ElementManager.createTextElement(payload.x, payload.y);
          } finally {
            ElementManager._suppressBroadcast = prevSuppress;
          }
          if (el) el.dataset.id = payload.id;
          if (el && payload.zIndex) {
            el.style.zIndex = payload.zIndex;
            if (parseInt(payload.zIndex, 10) > ElementManager.lastZIndex) ElementManager.lastZIndex = parseInt(payload.zIndex, 10);
          }
        }
      } else if (kind === 'text-update' && payload) {
        const el = document.querySelector(`[data-id="${payload.id}"]`);
        if (el) {
          const input = el.querySelector('input');
          if (input && typeof payload.value === 'string') input.value = payload.value;
        }
      } else if (kind === 'move' && payload) {
        const el = document.querySelector(`[data-id="${payload.id}"]`);
        if (el) {
          el.style.left = (parseInt(payload.x, 10) || 0) + 'px';
          el.style.top = (parseInt(payload.y, 10) || 0) + 'px';
          if (payload.zIndex) {
             el.style.zIndex = payload.zIndex;
             if (parseInt(payload.zIndex, 10) > ElementManager.lastZIndex) ElementManager.lastZIndex = parseInt(payload.zIndex, 10);
          }
        }
      } else if (kind === 'erase' && payload) {
        const r = payload.radius || 20;
        AppState.ctx.clearRect((payload.x||0) - r, (payload.y||0) - r, r*2, r*2);
      } else if (kind === 'timer' && payload) {
        UIControls.syncTimerState(!!payload.running, payload.seconds);
      }
    } catch(err){ console.warn('element event handling failed', err); }
  },

  /**
   * Handle version events
   */
  handleVersionEvent(evt) {
    try {
      if (!evt || evt.type !== 'version') return;
      const list = Storage.getVersionHistory();
      if (!list.find(v => v.id === evt.id)) {
        const merged = [
          { id: evt.id || AppState.generateId(), timestamp: evt.timestamp || new Date().toLocaleTimeString(), description: evt.description || 'Update', data: null },
          ...list
        ].slice(0,10);
        localStorage.setItem(Storage.getVersionHistoryKey(), JSON.stringify(merged));
        Storage.updateVersionHistory();
      }
    } catch(e){ console.warn('version event handling failed', e); }
  },

  /**
   * Fetch and replay prior events
   */
  async fetchAndReplayEvents(bid) {
    if (!bid) return;
    try {
      const resp = await fetch(`/api/live/${bid}`);
      if (!resp.ok) return;
      const body = await resp.json();
      const events = Array.isArray(body) ? body : (Array.isArray(body?.events) ? body.events : []);
      if (!Array.isArray(events)) return;

      events.forEach(ev => {
        try {
          const kind = ev.kind || ev.type || ev.eventType;
          const payload = ev.payload || ev.data || ev.body;
          if (!kind) return;
          this.handleElementEvent(payload, { kind, by: ev.by || ev.meta?.by, userId: ev.meta?.userId, replay: true });
        } catch(re){ console.warn('Replay event failed', re); }
      });
    } catch (e) {
      console.warn('Failed to fetch replay events', e);
    }
  },

  /**
   * Generate color from string (for consistent user colors)
   */
  colorFromString(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    const hue = (hash % 360);
    return `hsl(${hue}, 70%, 50%)`;
  },

  /**
   * Update avatar display
   */
  updateAvatarDisplay() {
    const avatars = document.getElementById('userAvatars');
    if (!avatars) return;
    avatars.innerHTML = '';
    AppState.users.forEach((u, index) => {
      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      avatar.style.background = u.color;
      avatar.dataset.tooltip = u.name + (index === 0 ? ' (You)' : '');
      avatar.textContent = (u.initials || 'U');
      avatars.appendChild(avatar);
    });
  },

  /**
   * Simple toast notification
   */
  notify(message, timeoutMs = 2500) {
    try {
      try {
        if (window.NotificationService) {
          window.NotificationService.push(message, 'info');
        }
      } catch (_) {}

      let host = document.getElementById('toastHost');
      if (!host) {
        host = document.createElement('div');
        host.id = 'toastHost';
        host.style.position = 'fixed';
        host.style.right = '16px';
        host.style.bottom = '16px';
        host.style.zIndex = '9999';
        host.style.display = 'flex';
        host.style.flexDirection = 'column';
        host.style.gap = '8px';
        document.body.appendChild(host);
      }
      
      const toast = document.createElement('div');
      toast.textContent = String(message || '');
      toast.style.background = 'rgba(0,0,0,0.8)';
      toast.style.color = '#fff';
      toast.style.padding = '8px 12px';
      toast.style.borderRadius = '8px';
      toast.style.fontSize = '13px';
      toast.style.boxShadow = '0 4px 16px rgba(0,0,0,0.25)';
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 150ms ease';
      host.appendChild(toast);
      
      requestAnimationFrame(() => toast.style.opacity = '1');
      
      setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 150);
      }, timeoutMs);
    } catch (_) {}
  }
};



/* ---- init.js ---- */
/**
 * init.js - Application initialization and orchestration
 * Coordinates module initialization and event setup
 */

let isPanningCanvas = false;
let lastPanClientX = 0;
let lastPanClientY = 0;

/**
 * Initialize the entire application
 */
async function initializeApp() {
  try {
    // Get DOM elements
    AppState.canvas = document.getElementById('drawingCanvas');
    AppState.ctx = AppState.canvas?.getContext('2d');
    AppState.mainCanvas = document.getElementById('mainCanvas');
    
    if (!AppState.canvas || !AppState.ctx || !AppState.mainCanvas) {
      console.error('❌ Critical DOM elements missing - cannot initialize');
      return;
    }

    // Handle new board parameters
    try {
      const params = new URLSearchParams(window.location.search || '');
      const isNewBoard = (window.CD && String(window.CD.newBoard).toLowerCase() === '1') || params.get('new') === '1';
      if (isNewBoard) {
        localStorage.removeItem('collabodraw-board');
        localStorage.removeItem('collabodraw-versions');
        AppState.boardData = { name: 'Untitled Board', elements: [], settings: {} };
        AppState.selectedElements = [];
        AppState.undoStack = [];
        AppState.redoStack = [];
      }
    } catch (_) {}

    // Setup canvas
    Canvas.resizeCanvas();
    
    // Initialize modules
    UIControls.initializeTools();
    setupEventListeners();
    UIControls.selectTool('pen');

    // Resolve the active board before loading any cached state.
    // This keeps session boards isolated from stale data from other boards.
    await ensureStartupBoard();
    
    // Update UI for shared/session vs private boards
    if (typeof updateSessionUIMode === 'function') {
      updateSessionUIMode();
    }
    
    // Load state
    await Storage.loadBoardState();
    UIControls.initialize();
    History.initialize();
    
    // Load board name
    await loadBoardName();
    
    // Setup auto-save
    Storage.setupAutoSave();
    
    // Handle import/template seeding
    await setupImportFlow();

    // Hide loading screen
    setTimeout(() => {
      const loading = document.getElementById('loading');
      if (loading) {
        loading.classList.remove('show');
      }
    }, 1000);
  } catch(e) {
    console.error('❌ Initialization error:', e);
  }
}

/**
 * Setup canvas event listeners
 */
function setupEventListeners() {
  // Drawing canvas. Pointer events (not mouse events) so pen/highlighter/shapes/eraser
  // work from touch and stylus input too, not just an actual mouse - previously this was
  // mousedown/mousemove/mouseup only, so on a real touchscreen dragging across the canvas
  // fired no events at all and nothing ever got drawn.
  if (AppState.canvas) {
    AppState.canvas.addEventListener('pointerdown', (e) => DrawingTools.startDrawing(e));
    AppState.canvas.addEventListener('pointermove', (e) => DrawingTools.draw(e));
    AppState.canvas.addEventListener('pointerup', () => DrawingTools.stopDrawing());
    AppState.canvas.addEventListener('pointercancel', () => DrawingTools.stopDrawing());
    AppState.canvas.addEventListener('pointerleave', () => DrawingTools.stopDrawing());
  }

  // Main canvas. Eraser is handled by the drawingCanvas pointerdown/pointermove/pointerup
  // listeners above (DrawingTools.startDrawing/draw/stopDrawing) so it can erase
  // continuously while dragging, not just once per click here.
  AppState.mainCanvas.addEventListener('click', (e) => {
    if (AppState.currentTool === 'eraser') return;
    handleCanvasClick(e);
  });

  AppState.mainCanvas.addEventListener('contextmenu', showContextMenu);
  let lastCursorSend = 0;
  AppState.mainCanvas.addEventListener('pointerdown', handleCanvasMouseDown);
  AppState.mainCanvas.addEventListener('pointermove', (e) => {
    handleCanvasMouseMove(e);

    // Broadcast cursor to real-time sync with 33ms throttle (~30 FPS)
    const now = Date.now();
    if (now - lastCursorSend > 33 && window.CD && window.CD.boardId && window.CollaboSocket) {
      const rect = AppState.mainCanvas.getBoundingClientRect();
      const x = (e.clientX - rect.left) / AppState.zoomLevel - AppState.panX;
      const y = (e.clientY - rect.top) / AppState.zoomLevel - AppState.panY;

      try {
        const boardNumeric = String(window.CD.boardId).replace(/^board-/, '');
        const currentName = (window.CD && window.CD.currentUserName) || AppState.getCurrentUser().name;
        CollaboSocket.updateCursor(boardNumeric, x, y, AppState.getClientId(), currentName);
        lastCursorSend = now;
      } catch (err) {
        // ignore
      }
    }
  });
  AppState.mainCanvas.addEventListener('pointerup', handleCanvasMouseUp);
  AppState.mainCanvas.addEventListener('pointercancel', handleCanvasMouseUp);
  
  // Keyboard
  document.addEventListener('keydown', handleKeyboard);
  
  // Window
  window.addEventListener('resize', () => Canvas.resizeCanvas());
  
  // Context menu
  document.addEventListener('click', hideContextMenu);
  
  document.querySelectorAll('.menu-item').forEach(item => {
    item.addEventListener('click', function() {
      handleContextAction(this.dataset.action);
      hideContextMenu();
    });
  });
}

/**
 * Handle canvas click events
 */
function handleCanvasClick(e) {
  const rect = AppState.mainCanvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;

  switch(AppState.currentTool) {
    case 'sticky':
      ElementManager.createStickyNote(x, y);
      break;
    case 'text':
      ElementManager.createTextElement(x, y);
      break;
    case 'zoom':
      // Shift+click zooms out, plain click zooms in - the zoom tool was previously
      // selectable but had no click behavior wired to it at all.
      if (e.shiftKey) Canvas.zoomOut(); else Canvas.zoomIn();
      break;
  }
}

/**
 * Handle canvas mouse down (drag start)
 */
function handleCanvasMouseDown(e) {
  if (AppState.currentTool !== 'hand') return;
  if (e.button !== 0) return;

  isPanningCanvas = true;
  lastPanClientX = e.clientX;
  lastPanClientY = e.clientY;
  AppState.mainCanvas.style.cursor = 'grabbing';
  e.preventDefault();
}

/**
 * Handle canvas mouse move
 */
function handleCanvasMouseMove(e) {
  if (!isPanningCanvas || AppState.currentTool !== 'hand') return;

  const dx = e.clientX - lastPanClientX;
  const dy = e.clientY - lastPanClientY;
  lastPanClientX = e.clientX;
  lastPanClientY = e.clientY;

  AppState.panX += dx / AppState.zoomLevel;
  AppState.panY += dy / AppState.zoomLevel;
  Canvas.updateZoom();
  e.preventDefault();
}

/**
 * Handle canvas mouse up (drag end)
 */
function handleCanvasMouseUp(e) {
  if (!isPanningCanvas) return;
  isPanningCanvas = false;

  if (AppState.currentTool === 'hand') {
    AppState.mainCanvas.style.cursor = 'grab';
  }

  e.preventDefault();
}

/**
 * Show context menu
 */
function showContextMenu(e) {
  e.preventDefault();
  
  const contextMenu = document.getElementById('contextMenu');
  if (!contextMenu) return;
  
  contextMenu.style.left = e.clientX + 'px';
  contextMenu.style.top = e.clientY + 'px';
  contextMenu.classList.add('show');
}

/**
 * Hide context menu
 */
function hideContextMenu() {
  const contextMenu = document.getElementById('contextMenu');
  if (contextMenu) contextMenu.classList.remove('show');
}

/**
 * Handle context menu actions
 */
function handleContextAction(action) {
  switch(action) {
    case 'edit':
      if (AppState.selectedElements.length > 0) {
        ElementManager.editElement(AppState.selectedElements[0]);
      }
      break;
    case 'duplicate':
      ElementManager.duplicateSelected();
      break;
    case 'copy':
      ElementManager.copySelected();
      break;
    case 'paste':
      ElementManager.pasteFromClipboard();
      break;
    case 'delete':
      ElementManager.deleteSelected();
      break;
    case 'bring-front':
      ElementManager.bringToFront();
      break;
    case 'send-back':
      ElementManager.sendToBack();
      break;
    case 'group':
      ElementManager.groupSelected();
      break;
    case 'ungroup':
      ElementManager.ungroupSelected();
      break;
  }
}

/**
 * Handle keyboard shortcuts
 */
function handleKeyboard(e) {
  if (e.target.matches('input, textarea')) return;
  
  if (e.ctrlKey || e.metaKey) {
    switch(e.key.toLowerCase()) {
      case 'z':
        e.preventDefault();
        History.undo();
        break;
      case 'y':
        e.preventDefault();
        History.redo();
        break;
      case 'c':
        e.preventDefault();
        ElementManager.copySelected();
        break;
      case 'v':
        e.preventDefault();
        ElementManager.pasteFromClipboard();
        break;
      case 's':
        e.preventDefault();
        saveBoard();
        break;
    }
    return;
  }
  
  switch(e.key.toLowerCase()) {
    case 'v':
      UIControls.selectTool('select');
      break;
    case 'p':
      UIControls.selectTool('pen');
      break;
    case 'h':
      UIControls.selectTool('highlighter');
      break;
    case 't':
      UIControls.selectTool('text');
      break;
    case 's':
      UIControls.selectTool('sticky');
      break;
    case 'r':
      UIControls.selectTool('rectangle');
      break;
    case 'o':
      UIControls.selectTool('circle');
      break;
    case 'l':
      UIControls.selectTool('line');
      break;
    case 'a':
      UIControls.selectTool('arrow');
      break;
    case 'e':
      UIControls.selectTool('eraser');
      break;
    case ' ':
      e.preventDefault();
      UIControls.selectTool('hand');
      break;
    case 'delete':
      ElementManager.deleteSelected();
      break;
    case 'escape':
      ElementManager.clearSelection();
      break;
    case 'f1':
      e.preventDefault();
      UIControls.showHelp();
      break;
    case '+':
    case '=':
      Canvas.zoomIn();
      break;
    case '-':
      Canvas.zoomOut();
      break;
    case '0':
      Canvas.fitToScreen();
      break;
  }
}

/**
 * Load board name from server
 */
async function loadBoardName() {
  try {
    let boardId = AppState.getBoardId();
    if (!boardId) return;
    
    const response = await fetch(`/api/boards/${boardId}`, {
      credentials: 'include'
    });
    if (!response.ok) return;
    
    const data = await response.json();
    
    if (data && data.name) {
      AppState.boardData.name = data.name;
      const boardNameInput = document.getElementById('boardName');
      if (boardNameInput) {
        boardNameInput.value = data.name;
      }
    }
  } catch (error) {
    console.error('❌ Failed to load board name:', error);
  }
}

/**
 * Setup import flow
 */
async function setupImportFlow() {
  try {
    const pre = sessionStorage.getItem('collabodraw-pre-import');
    const params = new URLSearchParams(window.location.search);
    
    if (pre) {
      sessionStorage.removeItem('collabodraw-pre-import');
      const payload = JSON.parse(pre);
      
      if (payload && payload.kind === 'json' && typeof payload.data === 'string') {
        try {
          importBoardFromJSON(payload.data);
          const base = inferNameFromFile(payload.name || 'Imported Board');
          await ensureServerBoardAndSave(base);
        } catch(e) {
          console.warn('⚠️ Failed to import JSON:', e);
        }
      } else if (payload && payload.kind === 'image' && typeof payload.data === 'string') {
        addImageToCanvas(payload.data, payload.name);
        const base = inferNameFromFile(payload.name || 'Imported Image');
        await ensureServerBoardAndSave(base);
      } else if (params.has('import')) {
        setTimeout(() => importFile(), 300);
      }
    } else if (params.has('import')) {
      setTimeout(() => importFile(), 300);
    }
  } catch(e) {
    console.error('⚠️ Import handling error:', e);
  }

  // Wire up import button
  const importInput = document.getElementById('importInput');
  if (importInput && !importInput.__wired) {
    importInput.addEventListener('change', handleImportSelection);
    importInput.__wired = true;
  }

  // Ensure startup board & apply templates
  try {
    await ensureStartupBoard();
    await applyTemplateSeedIfRequested();
    RealTime.startSync();
  } catch (e) {
    console.warn('Startup board or template error:', e);
    try {
      RealTime.startSync();
    } catch (_) {}
  }
}

/**
 * Save board to server (internal implementation)
 */

/**
 * Auto-save callback
 */
function autoSave() {
  Storage.saveBoardState();
  const status = document.getElementById('saveStatus');
  if (status) status.textContent = 'Auto-saved';
}

/**
 * Trigger file import dialog
 */
function importFile() {
  const input = document.getElementById('importInput');
  if (!input) return UIControls.showNotification('Import not available');
  input.value = '';
  input.click();
}

/**
 * Handle file selection from import dialog
 */
function handleImportSelection(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  const type = file.type || '';
  if (type.startsWith('image/')) {
    const reader = new FileReader();
    reader.onload = async () => {
      addImageToCanvas(reader.result, file.name);
      await ensureServerBoardAndSave(inferNameFromFile(file.name));
    };
    reader.readAsDataURL(file);
  } else if (type === 'application/json' || file.name.toLowerCase().endsWith('.json')) {
    const reader = new FileReader();
    reader.onload = async () => {
      importBoardFromJSON(reader.result);
      let name = inferNameFromFile(file.name);
      try {
        const parsed = JSON.parse(reader.result);
        if (parsed && parsed.name) name = parsed.name;
        if (parsed && parsed.board && parsed.board.name) name = parsed.board.name;
      } catch {}
      await ensureServerBoardAndSave(name);
    };
    reader.readAsText(file);
  } else if (file.name.toLowerCase().endsWith('.svg')) {
    const reader = new FileReader();
    reader.onload = async () => {
      addImageToCanvas(reader.result, file.name);
      await ensureServerBoardAndSave(inferNameFromFile(file.name));
    };
    reader.readAsDataURL(file);
  } else {
    UIControls.showNotification('Unsupported file. Please import an image or JSON.');
  }
}

/**
 * Add image to canvas
 */
function addImageToCanvas(dataUrl, name) {
  const container = document.getElementById('canvasElements');
  if (!container) return;

  const id = AppState.generateId();
  const wrapper = document.createElement('div');
  wrapper.className = 'canvas-element image-element';
  wrapper.dataset.id = id;
  
  const rect = document.getElementById('mainCanvas').getBoundingClientRect();
  wrapper.style.left = Math.max(40, Math.floor(rect.width / 2 - 200)) + 'px';
  wrapper.style.top = Math.max(40, Math.floor(rect.height / 2 - 150)) + 'px';

  const img = document.createElement('img');
  img.src = dataUrl;
  img.alt = name || 'imported-image';
  img.style.maxWidth = '400px';
  img.style.maxHeight = '300px';
  img.style.display = 'block';
  img.style.borderRadius = '8px';
  img.style.boxShadow = '0 2px 8px rgba(0,0,0,0.1)';

  wrapper.appendChild(img);
  ['nw','ne','sw','se'].forEach(pos => {
    const h = document.createElement('div');
    h.className = 'resize-handle ' + pos;
    wrapper.appendChild(h);
  });

  container.appendChild(wrapper);
  ElementManager.setupElementInteraction(wrapper);
  History.saveState();
  UIControls.showNotification('Image imported');
}

/**
 * Import board from JSON
 */
function importBoardFromJSON(jsonText) {
  try {
    const parsed = JSON.parse(jsonText);
    if (parsed && parsed.elements) {
      const container = document.getElementById('canvasElements');
      container.innerHTML = parsed.elements;
      container.querySelectorAll('.canvas-element').forEach(el => ElementManager.setupElementInteraction(el));
      if (parsed.name) {
        const nameInput = document.getElementById('boardName');
        if (nameInput) nameInput.value = parsed.name;
      }
      History.saveState();
      UIControls.showNotification('Board imported');
      return;
    }
    if (parsed && parsed.board && parsed.board.elements) {
      const container = document.getElementById('canvasElements');
      container.innerHTML = parsed.board.elements;
      container.querySelectorAll('.canvas-element').forEach(el => ElementManager.setupElementInteraction(el));
      History.saveState();
      UIControls.showNotification('Board imported');
      return;
    }
    if (parsed && (parsed.settings || parsed.name)) {
      AppState.boardData = parsed;
      document.getElementById('canvasElements').innerHTML = AppState.boardData.elements || '';
      document.querySelectorAll('.canvas-element').forEach(el => ElementManager.setupElementInteraction(el));
      if (AppState.boardData.name) {
        const nameInput = document.getElementById('boardName');
        if (nameInput) nameInput.value = AppState.boardData.name;
      }
      UIControls.showNotification('Board imported');
      History.saveState();
    } else {
      UIControls.showNotification('Unrecognized JSON format');
    }
  } catch (e) {
    console.error('Failed to import JSON:', e);
    UIControls.showNotification('Failed to import JSON');
  }
}

/**
 * Extract name from filename
 */
function inferNameFromFile(name) {
  if (!name) return 'Imported Board';
  return name.replace(/\.[^.]+$/, '').slice(0, 100) || 'Imported Board';
}

/**
 * Ensure server board exists
 */
async function ensureStartupBoard() {
  try {
    const qp = new URLSearchParams(window.location.search || '');
    const sessionCode = qp.get('session');
    const previewId = qp.get('preview');
    const wantsNewBoard = qp.get('new') === '1' || (window.CD && String(window.CD.newBoard).toLowerCase() === '1');
    const requestedName = (qp.get('name') || (window.CD && window.CD.boardName) || '').trim();
    let boardId = window.CD && window.CD.boardId ? Number(window.CD.boardId) : null;

    // Session code explicitly overrides stale board query state so users can switch rooms reliably.
    if (sessionCode) {
      const res = await fetch('/api/boards/session', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: sessionCode })
      });
      if (res.ok) {
        const data = await res.json();
        if (!window.CD) window.CD = {};
        window.CD.boardId = data.id;
        window.CD.sharedBoardId = data.id;  // Mark as shared/session board
        try {
          const url = new URL(window.location.href);
          url.searchParams.delete('session');
          url.searchParams.set('board', String(data.id));
          window.history.replaceState ({}, '', url);
        } catch {}
        const bn = document.getElementById('boardName');
        if (bn) { bn.value = data.name || bn.value || `Session ${sessionCode}`; bn.disabled = true; }
        return;
      }
    }

    if (Number.isFinite(boardId) && boardId > 0) {
      const resp = await fetch(`/api/boards/${boardId}`, { credentials: 'include' });
      if (resp.ok) return;
    }

    if (!boardId && !previewId && wantsNewBoard) {
      const boardName = requestedName || (document.getElementById('boardName')?.value || AppState.boardData?.name || 'Untitled Board').trim() || 'Untitled Board';
      const response = await fetch('/api/boards/create', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `name=${encodeURIComponent(boardName)}`
      });
      if (response.ok) {
        const data = await response.json();
        if (data && data.id) {
          if (!window.CD) window.CD = {};
          window.CD.boardId = data.id;
          try {
            localStorage.setItem('collabodraw-boards-updated', JSON.stringify({
              action: 'created',
              boardId: data.id,
              timestamp: Date.now()
            }));
          } catch (_) {}
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete('new');
            url.searchParams.set('board', String(data.id));
            window.history.replaceState({}, '', url);
          } catch (_) {}
          const boardNameInput = document.getElementById('boardName');
          if (boardNameInput) {
            boardNameInput.value = data.name || boardName;
          }
          return;
        }
      }
    }
  } catch (e) {
    console.warn('ensureStartupBoard failed:', e);
  }
}

/**
 * Apply template seed if requested
 */
async function applyTemplateSeedIfRequested() {
  try {
    const templateId = window.CD && window.CD.templateId ? String(window.CD.templateId) : '';
    const seedRaw = window.CD && window.CD.seedTemplate != null ? String(window.CD.seedTemplate).toLowerCase() : '';
    const shouldSeed = seedRaw === '1' || seedRaw === 'true' || seedRaw === 'yes';
    if (!templateId || !shouldSeed) return;

    let boardId = window.CD && window.CD.boardId ? Number(String(window.CD.boardId).replace(/^board-/, '')) : null;
    if (!boardId || Number.isNaN(boardId)) return;

    const onceKey = `collabodraw-template-seeded-${boardId}-${templateId}`;
    if (sessionStorage.getItem(onceKey) === '1') return;

    let hasExistingContent = false;
    try {
      const current = await fetch(`/api/boards/${boardId}/content`, { credentials: 'include' });
      if (current.ok) {
        const data = await current.json();
        hasExistingContent = !!(data && typeof data.elements === 'string' && data.elements.trim().length > 0);
      }
    } catch (_) {}
    if (hasExistingContent) {
      sessionStorage.setItem(onceKey, '1');
      return;
    }

    const res = await fetch(`/api/templates/use/${encodeURIComponent(templateId)}`, { credentials: 'include' });
    if (!res.ok) return;
    const tpl = await res.json();
    if (!tpl || !tpl.success) return;

    const container = document.getElementById('canvasElements');
    if (container) {
      container.innerHTML = (typeof tpl.elements === 'string') ? tpl.elements : '';
      document.querySelectorAll('.canvas-element').forEach(el => ElementManager.setupElementInteraction(el));
    }

    const settings = tpl.settings || {};
    if (settings.zoom) { AppState.zoomLevel = Number(settings.zoom) || AppState.zoomLevel; Canvas.updateZoom(); }
    if (settings.tool) { UIControls.selectTool(settings.tool); }
    if (settings.color) { UIControls.selectColor(settings.color); }

    History.saveState();
    sessionStorage.setItem(onceKey, '1');

    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('seedTemplate');
      window.history.replaceState({}, '', url);
    } catch (_) {}

    UIControls.showNotification(`Template applied: ${tpl.title || templateId}`);
  } catch (e) {
    console.warn('Template seeding failed:', e);
  }
}

/**
 * Ensure server board and save
 */
async function ensureServerBoardAndSave(name) {
  try {
    if (!window.CD) window.CD = {};
    if (!window.CD.boardId) {
      let sessionCode = null;
      try {
        const qp = new URLSearchParams(window.location.search || '');
        if (qp.has('session')) sessionCode = qp.get('session');
      } catch {}

      if (sessionCode && sessionCode.trim()) {
        try {
          const r = await fetch('/api/boards/session', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: sessionCode.trim() })
          });
          if (r.ok) {
            const data = await r.json();
            if (data && data.id) {
              window.CD.boardId = data.id;
              try {
                const bn = document.getElementById('boardName');
                if (bn) {
                  bn.value = (data.name || bn.value || `Session ${sessionCode}`);
                  bn.disabled = true;
                }
              } catch {}
              try {
                const url = new URL(window.location.href);
                url.searchParams.delete('session');
                url.searchParams.set('board', String(data.id));
                window.history.replaceState({}, '', url);
              } catch {}
            }
          }
        } catch {}
      }

      if (!window.CD.boardId) {
        const res = await fetch('/api/boards/new', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: name || document.getElementById('boardName').value || 'Untitled Board' })
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.id) {
            window.CD.boardId = data.id;
            try {
              const bn = document.getElementById('boardName');
              if (bn) {
                bn.value = (name || data.name || bn.value || 'Untitled Board');
                bn.disabled = true;
              }
            } catch(_) {}
            try {
              const url = new URL(window.location.href);
              url.searchParams.set('board', data.id);
              window.history.replaceState({}, '', url);
            } catch {}
          }
        }
      }
    }
    Storage.saveBoardState();
  } catch (e) {
    console.warn('Failed to ensure server board:', e);
  }
}

/**
 * Share board (copy link to clipboard)
 */
function shareBoard() {
  let shareUrl = `${window.location.origin}${window.location.pathname}`;
  try {
    const url = new URL(window.location.href);
    const currentBoardId = window.CD && window.CD.boardId ? String(window.CD.boardId) : null;
    const sessionCode = url.searchParams.get('session');

    if (currentBoardId && currentBoardId.trim()) {
      shareUrl = `${window.location.origin}${window.location.pathname}?board=${encodeURIComponent(currentBoardId)}`;
    } else if (sessionCode && sessionCode.trim()) {
      shareUrl = `${window.location.origin}${window.location.pathname}?session=${encodeURIComponent(sessionCode.trim())}`;
    }
  } catch (_) {}
  
  if (navigator.clipboard) {
    navigator.clipboard.writeText(shareUrl)
      .then(() => UIControls.showNotification('Board link copied to clipboard!'))
      .catch(() => UIControls.showNotification('Failed to copy link'));
  } else {
    UIControls.showNotification('Sharing not supported in this browser');
  }
}

/**
 * Export board as PNG
 */
function exportBoard() {
  try {
    const drawingCanvas = document.getElementById('drawingCanvas');
    if (!drawingCanvas) {
      UIControls.showNotification('Canvas not found');
      return;
    }
    
    const dataURL = drawingCanvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.download = `${AppState.boardData.name || 'collabodraw-board'}-${Date.now()}.png`;
    link.href = dataURL;
    link.click();
    
    UIControls.showNotification('Board exported successfully!');
  } catch (error) {
    console.error('❌ Export failed:', error);
    UIControls.showNotification('Export failed');
  }
}

/**
 * Navigate home
 */
function goHome() {
  if (confirm('Are you sure you want to leave? Unsaved changes will be lost.')) {
    window.location.href = '/home';
  }
}

/**
 * GLOBAL WRAPPER FUNCTIONS
 * These functions are exposed globally for onclick handlers in HTML templates
 */

// History wrapper functions
function undo() { History.undo(); }
function redo() { History.redo(); }

// UI wrapper functions
function toggleTraybar() { UIControls.toggleTraybar(); }
function toggleTimer() { UIControls.toggleTimer(); }
function selectTool(tool) { UIControls.selectTool(tool); }
function selectColor(color) { UIControls.selectColor(color); }

// Canvas wrapper functions
function zoomIn() { Canvas.zoomIn(); }
function zoomOut() { Canvas.zoomOut(); }
function fitToScreen() { Canvas.fitToScreen(); }

// Storage wrapper functions
function saveBoard() { saveBoard_internal(); }
function saveBoard_internal() {
  Storage.saveBoardState();
  const statusEl = document.getElementById('saveStatus');
  if (statusEl) statusEl.textContent = 'Saved';
  UIControls.showNotification('Board saved successfully!');
  setTimeout(() => {
    if (statusEl) statusEl.textContent = 'Auto-saved';
  }, 2000);
}

function showHelp() { UIControls.showHelp(); }

/**
 * Initialize tooltips using a single global tooltip element
 */
function initializeTooltips() {
  try {
    let globalTooltip = document.getElementById('globalTooltip');
    if (!globalTooltip) {
      globalTooltip = document.createElement('div');
      globalTooltip.id = 'globalTooltip';
      globalTooltip.className = 'tooltip';
      document.body.appendChild(globalTooltip);
    }

    const placeTooltipBelow = (el) => {
      if (!el) return;

      const rect = el.getBoundingClientRect();
      const docX = window.scrollX || window.pageXOffset || 0;
      const docY = window.scrollY || window.pageYOffset || 0;
      const gap = 10;

      // Ensure dimensions are measurable before positioning.
      globalTooltip.style.visibility = 'hidden';
      globalTooltip.style.position = 'absolute';
      globalTooltip.classList.add('show');
      
      // Get tooltip dimensions after showing
      const tipWidth = globalTooltip.offsetWidth || 150;
      const tipHeight = globalTooltip.offsetHeight || 30;

      // Center tooltip horizontally under the element
      let left = rect.left + (rect.width / 2) - (tipWidth / 2) + docX;
      const minLeft = docX + 8;
      const maxLeft = docX + window.innerWidth - tipWidth - 8;
      left = Math.max(minLeft, Math.min(left, maxLeft));

      // Position tooltip below the element with gap
      const top = rect.bottom + gap + docY;
      
      globalTooltip.style.left = `${left}px`;
      globalTooltip.style.top = `${top}px`;
      globalTooltip.style.visibility = '';
    };
    
    document.addEventListener('mouseover', (e) => {
      const el = e.target.closest('[data-tooltip]');
      if (!el) return;
      const text = el.getAttribute('data-tooltip');
      if (text) {
        globalTooltip.innerHTML = text;
        placeTooltipBelow(el);
        globalTooltip.classList.add('show');
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (globalTooltip.classList.contains('show')) {
        const el = e.target.closest('[data-tooltip]');
        if (el) {
          placeTooltipBelow(el);
        }
      }
    });

    document.addEventListener('mouseout', (e) => {
      const el = e.target.closest('[data-tooltip]');
      if (!el) {
        globalTooltip.classList.remove('show');
      } else {
        // Hide if we leave the element entirely
         const related = e.relatedTarget;
         if (!el.contains(related)) {
             globalTooltip.classList.remove('show');
         }
      }
    });

    document.addEventListener('mousedown', () => {
      globalTooltip.classList.remove('show');
    });
  } catch (e) {
    console.warn('⚠️ Tooltip initialization error:', e);
  }
}

/**
 * Attach event listeners to traybar buttons
 */
function attachTraybarListeners() {
  try {
    // Attach tool button listeners
    document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
      btn.addEventListener('click', function() {
        const tool = this.getAttribute('data-tool');
        if (tool) {
          selectTool(tool);
        }
      });
    });
    
    // Attach undo/redo/save button listeners
    const undoBtn = document.getElementById('btnUndo');
    const redoBtn = document.getElementById('btnRedo');
    const saveBtn = document.getElementById('btnSave');
    
    if (undoBtn) undoBtn.addEventListener('click', () => undo());
    if (redoBtn) redoBtn.addEventListener('click', () => redo());
    if (saveBtn) saveBtn.addEventListener('click', () => saveBoard());
  } catch (e) {
    console.warn('⚠️ Traybar listener attachment error:', e);
  }
}



/* ---- React integration exports ---- */
window.AppState = AppState;
window.Canvas = Canvas;
window.UIControls = UIControls;
window.ElementManager = ElementManager;
window.History = History;
window.Storage = Storage;
window.DrawingTools = DrawingTools;
window.RealTime = RealTime;
window.undo = undo;
window.redo = redo;
window.toggleTraybar = toggleTraybar;
window.toggleTimer = toggleTimer;
window.selectTool = selectTool;
window.selectColor = selectColor;
window.zoomIn = zoomIn;
window.zoomOut = zoomOut;
window.fitToScreen = fitToScreen;
window.saveBoard = saveBoard;
window.showHelp = showHelp;
window.exportBoard = exportBoard;
window.importFile = importFile;
export { AppState, DrawingTools, ElementManager, History, UIControls, Canvas, Storage, RealTime, initializeApp, initializeTooltips, attachTraybarListeners };
