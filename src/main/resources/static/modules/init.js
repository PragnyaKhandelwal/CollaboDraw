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

const SHORTCUTS = {
  Tools: [
    { keys: 'V', description: 'Select tool' },
    { keys: 'P', description: 'Pen tool' },
    { keys: 'H', description: 'Highlighter tool' },
    { keys: 'T', description: 'Text tool' },
    { keys: 'S', description: 'Sticky note tool' },
    { keys: 'R', description: 'Rectangle tool' },
    { keys: 'O', description: 'Circle tool' },
    { keys: 'L', description: 'Line tool' },
    { keys: 'A', description: 'Arrow tool' },
    { keys: 'E', description: 'Eraser tool' },
    { keys: 'Space', description: 'Hand tool' },
  ],
  Actions: [
    { keys: 'Ctrl + Z', description: 'Undo' },
    { keys: 'Ctrl + Y', description: 'Redo' },
    { keys: 'Ctrl + C', description: 'Copy selected' },
    { keys: 'Ctrl + V', description: 'Paste from clipboard' },
    { keys: 'Ctrl + S', description: 'Save board' },
    { keys: 'Delete', description: 'Delete selected' },
    { keys: 'Esc', description: 'Clear selection / close dialog' },
    { keys: '+ / =', description: 'Zoom in' },
    { keys: '-', description: 'Zoom out' },
    { keys: '0', description: 'Fit to screen' },
    { keys: 'F1', description: 'Show help' },
    { keys: '?', description: 'Show keyboard shortcuts' },
  ],
};

let lastFocusedBeforeShortcuts = null;

function renderShortcuts() {
  const container = document.getElementById('shortcutsContent');
  if (!container) return;

  container.innerHTML = Object.entries(SHORTCUTS)
    .map(([group, items]) => `
      <section class="shortcuts-group">
        <h3>${group}</h3>
        <ul>
          ${items.map(item => `
            <li>
              <kbd>${item.keys}</kbd>
              <span>${item.description}</span>
            </li>
          `).join('')}
        </ul>
      </section>
    `)
    .join('');
}

function openShortcutsDialog() {
  const dialog = document.getElementById('shortcutsDialog');
  if (!dialog || dialog.open) return;
  lastFocusedBeforeShortcuts = document.activeElement;
  dialog.showModal();
}

function initShortcutsDialog() {
  const dialog = document.getElementById('shortcutsDialog');
  const openBtn = document.getElementById('shortcutsBtn');
  const closeBtn = document.getElementById('closeShortcutsBtn');
  if (!dialog) return;

  renderShortcuts();

  openBtn?.addEventListener('click', openShortcutsDialog);
  closeBtn?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    lastFocusedBeforeShortcuts?.focus();
    lastFocusedBeforeShortcuts = null;
  });
}
/**
 * Handle keyboard shortcuts
 */
function handleKeyboard(e) {
  if (e.target.matches('input, textarea') || e.target.isContentEditable) return;

  const shortcutsDialog = document.getElementById('shortcutsDialog');
  if (shortcutsDialog?.open) return;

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
    case '?':
      e.preventDefault();
      openShortcutsDialog();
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
function saveBoard_internal() {
  Storage.saveBoardState();
  const statusEl = document.getElementById('saveStatus');
  if (statusEl) statusEl.textContent = 'Saved';
  UIControls.showNotification('Board saved successfully!');
  
  setTimeout(() => {
    if (statusEl) statusEl.textContent = 'Auto-saved';
  }, 2000);
}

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
      const response = await fetch('/api/boards/new', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: boardName })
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

function isVisibleColor(color) {
  return Boolean(
    color &&
    color !== 'transparent' &&
    color !== 'rgba(0, 0, 0, 0)' &&
    color !== 'none'
  );
}

function getBoardBackgroundColor(drawingCanvas, mainCanvas) {
  const candidates = [drawingCanvas, mainCanvas, document.body];
  for (const el of candidates) {
    if (!el) continue;
    const bg = window.getComputedStyle(el).backgroundColor;
    if (isVisibleColor(bg)) return bg;
  }
  return '#ffffff';
}

function buildCanvasFont(style) {
  const fontStyle = style.fontStyle || 'normal';
  const fontWeight = style.fontWeight || '400';
  const fontSize = style.fontSize || '14px';
  const fontFamily = style.fontFamily || 'sans-serif';
  return `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
}

function getLineHeightPx(style) {
  const fontSize = parseFloat(style.fontSize) || 14;
  const parsed = parseFloat(style.lineHeight);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : Math.round(fontSize * 1.35);
}

function drawRoundedRectPath(ctx, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius || 0, width / 2, height / 2));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, width, height, r);
  } else {
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
  }
  ctx.closePath();
}

function drawElementBox(ctx, x, y, width, height, style) {
  const radius = parseFloat(style.borderRadius) || 0;

  if (isVisibleColor(style.backgroundColor)) {
    drawRoundedRectPath(ctx, x, y, width, height, radius);
    ctx.fillStyle = style.backgroundColor;
    ctx.fill();
  }

  const borderWidth = parseFloat(style.borderTopWidth) || 0;
  const borderStyle = style.borderTopStyle;
  const borderColor = style.borderTopColor;

  if (borderWidth > 0 && borderStyle !== 'none' && isVisibleColor(borderColor)) {
    const inset = borderWidth / 2;
    ctx.save();
    if (borderStyle === 'dashed' && typeof ctx.setLineDash === 'function') ctx.setLineDash([6, 4]);
    else if (borderStyle === 'dotted' && typeof ctx.setLineDash === 'function') ctx.setLineDash([2, 2]);

    drawRoundedRectPath(
      ctx,
      x + inset,
      y + inset,
      Math.max(0, width - borderWidth),
      Math.max(0, height - borderWidth),
      Math.max(0, radius - inset)
    );
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderWidth;
    ctx.stroke();
    ctx.restore();
  }
}

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxHeight) {
  if (!text || maxWidth <= 0) return;

  const paragraphs = String(text).split(/\r?\n/);
  let currentY = y;
  const limitY = Number.isFinite(maxHeight) ? y + maxHeight : Infinity;

  for (const paragraph of paragraphs) {
    if (currentY >= limitY) break;

    if (!paragraph) {
      currentY += lineHeight;
      continue;
    }

    const words = paragraph.split(/\s+/);
    let line = '';

    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }

      if (line) {
        ctx.fillText(line, x, currentY);
        currentY += lineHeight;
        if (currentY >= limitY) return;
      }

      // Break a single word wider than maxWidth
      if (ctx.measureText(word).width > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
            ctx.fillText(chunk, x, currentY);
            currentY += lineHeight;
            if (currentY >= limitY) return;
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        line = chunk;
      } else {
        line = word;
      }
    }

    if (line && currentY < limitY) {
      ctx.fillText(line, x, currentY);
      currentY += lineHeight;
    }
  }
}

function renderStickyNote(ctx, el, x, y, width, height, style) {
  drawElementBox(ctx, x, y, width, height, style);

  const padLeft = parseFloat(style.paddingLeft) || 8;
  const padRight = parseFloat(style.paddingRight) || 8;
  const padTop = parseFloat(style.paddingTop) || 8;
  const padBottom = parseFloat(style.paddingBottom) || 8;

  ctx.save();
  drawRoundedRectPath(ctx, x, y, width, height, parseFloat(style.borderRadius) || 8);
  ctx.clip();
  ctx.textBaseline = 'top';

  const titleEl = el.querySelector('.sticky-title');
  let nextY = y + padTop;

  if (titleEl && titleEl.value) {
    const titleStyle = window.getComputedStyle(titleEl);
    const titlePadL = parseFloat(titleStyle.paddingLeft) || 0;
    const titlePadT = parseFloat(titleStyle.paddingTop) || 0;
    const titleX = x + (titleEl.offsetLeft || padLeft) + titlePadL;
    const titleY = y + (titleEl.offsetTop || padTop) + titlePadT;
    const titleMaxW = Math.max(10, (titleEl.offsetWidth || (width - padLeft - padRight)) - titlePadL * 2);
    const titleLH = getLineHeightPx(titleStyle);

    ctx.font = buildCanvasFont(titleStyle);
    ctx.fillStyle = titleStyle.color || '#713f12';
    drawWrappedText(ctx, titleEl.value, titleX, titleY, titleMaxW, titleLH, titleLH * 2);
    nextY = titleY + (titleEl.offsetHeight || titleLH) + 6;
  }

  const contentEl = el.querySelector('.sticky-content');
  if (contentEl && contentEl.value) {
    const contentStyle = window.getComputedStyle(contentEl);
    const contentPadL = parseFloat(contentStyle.paddingLeft) || 0;
    const contentPadT = parseFloat(contentStyle.paddingTop) || 0;
    const contentX = x + (contentEl.offsetLeft || padLeft) + contentPadL;
    const contentY = y + (contentEl.offsetTop || (nextY - y)) + contentPadT;
    const contentMaxW = Math.max(10, (contentEl.offsetWidth || (width - padLeft - padRight)) - contentPadL * 2);
    const contentMaxH = Math.max(10, (contentEl.offsetHeight || (height - (contentY - y) - padBottom)) - contentPadT);
    const contentLH = getLineHeightPx(contentStyle);

    ctx.font = buildCanvasFont(contentStyle);
    ctx.fillStyle = contentStyle.color || '#422006';
    drawWrappedText(ctx, contentEl.value, contentX, contentY, contentMaxW, contentLH, contentMaxH);
  }

  ctx.restore();
}

function renderTextElement(ctx, el, x, y, width, height, style) {
  drawElementBox(ctx, x, y, width, height, style);

  const input = el.querySelector('.canvas-text-input, input, textarea');
  const text = input ? input.value : (el.innerText || '').trim();
  if (!text) return;

  const textStyle = window.getComputedStyle(input || el);
  const offsetX = (parseFloat(textStyle.paddingLeft) || 0) + (parseFloat(textStyle.borderLeftWidth) || 0);
  const offsetY = (parseFloat(textStyle.paddingTop) || 0) + (parseFloat(textStyle.borderTopWidth) || 0);
  const textX = x + (input ? input.offsetLeft : 0) + offsetX;
  const textY = y + (input ? input.offsetTop : 0) + offsetY;
  const maxWidth = Math.max(10, (input ? input.offsetWidth : width) - offsetX * 2);

  ctx.font = buildCanvasFont(textStyle);
  ctx.fillStyle = textStyle.color || '#000000';
  ctx.textBaseline = 'top';
  drawWrappedText(ctx, text, textX, textY, maxWidth, getLineHeightPx(textStyle), Infinity);
}

function renderImageElement(ctx, el, x, y, width, height, style) {
  drawElementBox(ctx, x, y, width, height, style);

  const img = el.querySelector('img');
  if (!img || !img.complete || img.naturalWidth === 0) return;

  const imgStyle = window.getComputedStyle(img);
  const imgX = x + (img.offsetLeft || 0);
  const imgY = y + (img.offsetTop || 0);
  const imgW = img.offsetWidth || width;
  const imgH = img.offsetHeight || height;
  const radius = parseFloat(imgStyle.borderRadius) || 0;

  ctx.save();
  if (radius > 0) {
    drawRoundedRectPath(ctx, imgX, imgY, imgW, imgH, radius);
    ctx.clip();
  }
  try {
    ctx.drawImage(img, imgX, imgY, imgW, imgH);
  } catch (err) {
    console.warn('Skipping unrenderable image during export:', err);
  }
  ctx.restore();
}

function renderGenericElement(ctx, el, x, y, width, height, style) {
  drawElementBox(ctx, x, y, width, height, style);

  // Render any nested sticky notes (e.g. Kanban template columns)
  const nestedStickies = el.querySelectorAll ? Array.from(el.querySelectorAll('.sticky-note')) : [];
  if (nestedStickies.length > 0) {
    const headerNode = Array.from(el.children || []).find(
      (child) => !child.classList.contains('sticky-note') && !child.classList.contains('resize-handle')
    );
    if (headerNode && (headerNode.innerText || '').trim()) {
      const hs = window.getComputedStyle(headerNode);
      ctx.font = buildCanvasFont(hs);
      ctx.fillStyle = hs.color || '#111827';
      ctx.textBaseline = 'top';
      ctx.fillText(headerNode.innerText.trim(), x + (headerNode.offsetLeft || 0), y + (headerNode.offsetTop || 0));
    }

    nestedStickies.forEach((sticky) => {
      const ss = window.getComputedStyle(sticky);
      renderStickyNote(
        ctx,
        sticky,
        x + (sticky.offsetLeft || 0),
        y + (sticky.offsetTop || 0),
        sticky.offsetWidth || 0,
        sticky.offsetHeight || 0,
        ss
      );
    });
    return;
  }

  const text = (el.innerText || '').trim();
  if (!text) return;

  const padLeft = parseFloat(style.paddingLeft) || 8;
  const padRight = parseFloat(style.paddingRight) || 8;
  const padTop = parseFloat(style.paddingTop) || 8;
  const padBottom = parseFloat(style.paddingBottom) || 8;

  ctx.save();
  drawRoundedRectPath(ctx, x, y, width, height, parseFloat(style.borderRadius) || 0);
  ctx.clip();
  ctx.font = buildCanvasFont(style);
  ctx.fillStyle = style.color || '#111827';
  ctx.textBaseline = 'top';
  drawWrappedText(
    ctx,
    text,
    x + padLeft,
    y + padTop,
    Math.max(10, width - padLeft - padRight),
    getLineHeightPx(style),
    Math.max(10, height - padTop - padBottom)
  );
  ctx.restore();
}

function renderElementToCanvas(ctx, el) {
  if (!el) return;

  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return;

  const opacity = parseFloat(style.opacity);
  if (Number.isFinite(opacity) && opacity <= 0) return;

  // Unscaled board coordinates so zoom/pan transforms on #mainCanvas don't shift positions
  const x = el.offsetLeft;
  const y = el.offsetTop;
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  if (width <= 0 || height <= 0) return;

  ctx.save();
  ctx.globalAlpha = Number.isFinite(opacity) ? opacity : 1;

  if (el.classList.contains('sticky-note')) {
    renderStickyNote(ctx, el, x, y, width, height, style);
  } else if (el.classList.contains('text-element')) {
    renderTextElement(ctx, el, x, y, width, height, style);
  } else if (el.classList.contains('image-element')) {
    renderImageElement(ctx, el, x, y, width, height, style);
  } else {
    renderGenericElement(ctx, el, x, y, width, height, style);
  }

  ctx.restore();
}

function buildExportCanvas() {
  const drawingCanvas = document.getElementById('drawingCanvas');
  const mainCanvas = document.getElementById('mainCanvas');
  if (!drawingCanvas) return null;

  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = drawingCanvas.width;
  exportCanvas.height = drawingCanvas.height;
  const ctx = exportCanvas.getContext('2d');

  // 1. Opaque board background (matches light and dark mode)
  ctx.fillStyle = getBoardBackgroundColor(drawingCanvas, mainCanvas);
  ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

  // 2. Freehand strokes, highlighter, and shapes from #drawingCanvas
  ctx.drawImage(drawingCanvas, 0, 0);

  // 3. Elements inside #canvasElements sorted stably by z-index
  const container = document.getElementById('canvasElements');
  if (container) {
    Array.from(container.querySelectorAll(':scope > .canvas-element'))
      .map((el, index) => ({
        el,
        index,
        z: parseInt(window.getComputedStyle(el).zIndex, 10) || 0
      }))
      .sort((a, b) => (a.z - b.z) || (a.index - b.index))
      .forEach(({ el }) => renderElementToCanvas(ctx, el));
  }

  return exportCanvas;
}

/**
 * Export board as PNG
 */
function exportBoard() {
  try {
    const exportCanvas = buildExportCanvas();
    if (!exportCanvas) {
      UIControls.showNotification('Canvas not found');
      return;
    }

    const dataURL = exportCanvas.toDataURL('image/png');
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

// Initialize on DOM ready
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('DOMContentLoaded', async function() {
    await initializeApp();
    initializeTooltips();
    attachTraybarListeners();
    initShortcutsDialog();
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    exportBoard,
    buildExportCanvas,
    getBoardBackgroundColor,
    drawWrappedText,
    renderElementToCanvas
  };
}

