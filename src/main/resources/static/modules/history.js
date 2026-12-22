/**
 * history.js - Undo/Redo functionality
 * Manages state snapshots and history navigation
 */

const History = {
  lastSaveState: null,
  isSaving: false,

  // Operation-based history, isolated by board and user.
  operationHistories: new Map(),

  getOperationHistory(userId, boardId) {
    if (userId == null || boardId == null) return null;

    const key = `${boardId}:${userId}`;

    if (!this.operationHistories.has(key)) {
      this.operationHistories.set(key, {
        undoStack: [],
        redoStack: []
      });
    }

    return this.operationHistories.get(key);
  },

  recordOperationFor(operation, userId, boardId) {
    if (
      !operation ||
      !operation.type ||
      !operation.targetId ||
      userId == null ||
      boardId == null
    ) {
      return false;
    }

    if (AppState.historyRestoring) return false;

    const history = this.getOperationHistory(userId, boardId);

    history.undoStack.push({
      ...operation,
      id: operation.id || AppState.generateId(),
      userId,
      boardId,
      timestamp: Date.now()
    });

    const limit = AppState.CONFIG.MAX_UNDO_HISTORY || 50;

    if (history.undoStack.length > limit) {
      history.undoStack.shift();
    }

    history.redoStack = [];
    this.updateUndoRedoButtons();

    return true;
  },

  canUndo(userId, boardId) {
    const history = this.getOperationHistory(userId, boardId);
    return !!history && history.undoStack.length > 0;
  },

  canRedo(userId, boardId) {
    const history = this.getOperationHistory(userId, boardId);
    return !!history && history.redoStack.length > 0;
  },


  getCurrentHistoryContext() {
    const user = AppState.getCurrentUser();

    const userId = window.CD?.currentUserId ?? user?.userId ?? user?.id;
    const boardId = AppState.getBoardId();

    if (userId == null || boardId == null) {
      return null;
    }

    return { userId, boardId };
  },

  recordOperation(operation) {
    const context = this.getCurrentHistoryContext();

    if (!context) {
      console.warn('Cannot record operation: missing user or board');
      return false;
    }

    return this.recordOperationFor(
      operation,
      context.userId,
      context.boardId
    );
  },


    applyOperation(operation, direction) {
    if (!operation || !operation.type) return false;

    const inverse = direction === 'undo';

    switch (operation.type) {
      case 'add': {
        const boardId = String(operation.boardId).replace(/^board-/, '');

        if (inverse) {
          const removed = ElementManager.removeElementById(
            operation.targetId,
            { remote: true, recordHistory: false }
          );

          if (!removed) return false;

          CollaboSocket.publishElement(boardId, {
            kind: 'element-remove',
            payload: { id: operation.targetId }
          });

          return true;
        }

        const data = operation.data;
        if (!data) return false;

        let element;

if (data.elementType === 'text') {
  element = document.createElement('div');
  element.className = 'canvas-element text-element';
  element.style.left = `${data.x}px`;
  element.style.top = `${data.y}px`;
  element.dataset.id = operation.targetId;

  const input = document.createElement('input');
  input.type = 'text';
  input.value = data.text || 'Text';
  input.className = 'canvas-text-input';

  element.appendChild(input);
  document.getElementById('canvasElements').appendChild(element);
  ElementManager.setupElementInteraction(element);

  CollaboSocket.publishElement(boardId, {
    kind: 'text',
    payload: {
      id: operation.targetId,
      x: data.x,
      y: data.y,
      value: data.text || 'Text'
    }
  });
} else {
  element = ElementManager.createStickyNote(
    data.x,
    data.y,
    { id: operation.targetId, remote: true }
  );

  if (!element) return false;

  const title = element.querySelector('.sticky-title');
  const content = element.querySelector('.sticky-content');

  if (title) title.value = data.title || 'New Note';
  if (content) content.value = data.content || '';

  CollaboSocket.publishElement(boardId, {
    kind: 'sticky',
    payload: { id: operation.targetId, ...data }
  });
}

if (!element) return false;
return true;
      }
            case 'delete': {
        const boardId = String(operation.boardId).replace(/^board-/, '');

        if (inverse) {
          const data = operation.data;
          if (!data?.html) return false;

          const container = document.getElementById('canvasElements');
          if (!container) return false;

          const temp = document.createElement('div');
          temp.innerHTML = data.html;

          const element = temp.firstElementChild;
          if (!element) return false;

          element.dataset.id = operation.targetId;
          delete element.dataset.hasListeners;

          container.appendChild(element);
          ElementManager.setupElementInteraction(element);

          CollaboSocket.publishElement(boardId, {
            kind: 'element-restore',
            payload: { html: element.outerHTML }
          });

          return true;
        }

        const removed = ElementManager.removeElementById(
          operation.targetId,
          { remote: true, recordHistory: false }
        );

        if (!removed) return false;

        CollaboSocket.publishElement(boardId, {
          kind: 'element-remove',
          payload: { id: operation.targetId }
        });

        return true;
      }
      case 'move': {
        const boardId = String(operation.boardId).replace(/^board-/, '');
        const element = document.querySelector(
          `[data-id="${operation.targetId}"]`
        );

        if (!element) return false;

        const position = inverse ? operation.data.before : operation.data.after;

        if (!position) return false;

        element.style.left = `${position.x}px`;
        element.style.top = `${position.y}px`;

        CollaboSocket.publishElement(boardId, {
          kind: 'move',
          payload: {
            id: operation.targetId,
            x: position.x,
            y: position.y,
            zIndex: element.style.zIndex
          }
        });

        return true;
      }

      case 'resize': {
        const boardId = String(operation.boardId).replace(/^board-/, '');
        const element = document.querySelector(
          `[data-id="${operation.targetId}"]`
        );

        if (!element) return false;

        const dimensions = inverse
          ? operation.data.before
          : operation.data.after;

        if (!dimensions) return false;

        element.style.width = `${dimensions.width}px`;
        element.style.height = `${dimensions.height}px`;
        element.style.left = `${dimensions.x}px`;
        element.style.top = `${dimensions.y}px`;

        CollaboSocket.publishElement(boardId, {
          kind: 'element-resize',
          payload: {
            id: operation.targetId,
            ...dimensions
          }
        });

        return true;
      }

      case 'text-edit': {
  const boardId = String(operation.boardId).replace(/^board-/, '');
  const element = document.querySelector(
    `[data-id="${CSS.escape(String(operation.targetId))}"]`
  );

  if (!element) return false;

  const input = element.querySelector(operation.data.selector);
  if (!input) return false;

  const value = inverse
    ? operation.data.before
    : operation.data.after;

  input.value = value;

  CollaboSocket.publishElement(boardId, {
    kind: 'text-update',
    payload: {
      id: operation.targetId,
      selector: operation.data.selector,
      value
    }
  });

  return true;
}
      case 'stroke': {
        const stroke = (window._drawingStrokes || []).find(
          item => item.strokeId === operation.targetId
        );

        if (!stroke) return false;

        // Undo hides the stroke; redo makes it visible again.
        stroke.active = !inverse;

        DrawingTools.redrawCanvasFromHistory();

        const boardId = String(operation.boardId).replace(/^board-/, '');

        CollaboSocket.publishElement(boardId, {
          kind: 'stroke-visibility',
          payload: {
            strokeId: operation.targetId,
            active: stroke.active
          }
        });

        return true;
      }

default:
  console.warn('Unsupported history operation:', operation.type);
  return false;
    }
  },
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
    const context = this.getCurrentHistoryContext();
    if (!context) return;

    const history = this.getOperationHistory(
      context.userId,
      context.boardId
    );

    if (!history || history.undoStack.length === 0) {
      console.warn('Nothing to undo');
      return;
    }

    const operation = history.undoStack[history.undoStack.length - 1];

    if (!this.applyOperation(operation, 'undo')) {
      console.warn('Undo could not be applied');
      return;
    }

    history.undoStack.pop();
    history.redoStack.push(operation);

    this.updateUndoRedoButtons();
  },

  /**
   * Redo to next state
   */
    redo() {
      const context = this.getCurrentHistoryContext();
      if (!context) return;

      const history = this.getOperationHistory(
        context.userId,
        context.boardId
    );

    if (!history || history.redoStack.length === 0) {
      console.warn('Nothing to redo');
      return;
    }

    const operation = history.redoStack[history.redoStack.length - 1];

    if (!this.applyOperation(operation, 'redo')) {
      console.warn('Redo could not be applied');
      return;
    }

    history.redoStack.pop();
    history.undoStack.push(operation);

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
      const disabled = !this.canUndo(
        this.getCurrentHistoryContext()?.userId,
        this.getCurrentHistoryContext()?.boardId
    );
      undoBtn.disabled = disabled;
      undoBtn.classList.toggle('disabled', disabled);
    }

    if (redoBtn) {
      const disabled = !this.canRedo(
        this.getCurrentHistoryContext()?.userId,
        this.getCurrentHistoryContext()?.boardId
    );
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
  this.operationHistories.clear();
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

if (typeof module !== 'undefined' && module.exports) {
  module.exports = History;
}
