// Board operations - Frontend navigation only
// Business logic is handled by Java Spring Boot controllers

function emitBoardsChanged(action, boardId) {
    const payload = {
        action: action || 'updated',
        boardId: boardId || null,
        timestamp: Date.now()
    };
    try {
        localStorage.setItem('collabodraw-boards-updated', JSON.stringify(payload));
    } catch (_) {}
    try {
        window.dispatchEvent(new CustomEvent('boards:changed', { detail: payload }));
    } catch (_) {}
}

/**
 * Open a board in the main editor - Navigate to Java controller
 */
function openBoard(boardId) {
    if (!boardId) {
        alert('Board ID is required');
        return;
    }
    window.location.href = `/boards/open/${boardId}`;
}

/**
 * Open a shared board in the main editor - Navigate to Java controller
 */
function openSharedBoard(boardId) {
    if (!boardId) {
        alert('Shared board ID is required');
        return;
    }
    window.location.href = `/boards/shared/open/${boardId}`;
}

/**
 * Use a template to create a new board - Navigate to Java controller
 */
async function useTemplate(templateId) {
    if (!templateId) {
        alert('Template ID is required');
        return;
    }

    try {
        const response = await fetch(`/api/templates/${encodeURIComponent(templateId)}/use`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || 'Failed to create board from template');
        }

        window.location.href = `/boards/open/${encodeURIComponent(data.id || data.boardId)}`;
    } catch (error) {
        console.error('Error creating board from template:', error);
        alert(error.message || 'Could not create board from template.');
    }
}

// previewTemplate() used to be declared here as well, redirecting to a mainscreen preview
// param whose handler was commented out - since templates.html is the only page with a
// "Preview" button and it already defines its own working modal-based previewTemplate(),
// this dead-end duplicate (loaded after templates.html's inline script, so it always won)
// has been removed rather than fixed in place.

/**
 * Share a board with other users
 */
async function shareBoard(boardId) {
    const id = String(boardId).replace(/^board-/, '');
    if (!/^\d+$/.test(id)) return alert('Open a saved board first.');
    const endpoint = `/api/boards/${id}/public-link`;
    try {
        const response = await fetch(endpoint);
        if (response.status === 403) return alert('Only the owner can manage public links.');
        if (!response.ok) throw new Error();
        showShareDialog(endpoint, await response.json(), id);
    } catch {
        alert('Could not load sharing settings.');
    }
}

/**
 * Duplicate a board
 */
async function duplicateBoard(boardId) {
    if (!confirm('Create a copy of this board?')) return;

    try {
        // Note: this hits BoardController (mapped at /boards/**), not BoardApiController
        // (mapped at /api/boards/**) - they're two different controllers with similar names.
        const response = await fetch(`/boards/duplicate/${boardId}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            }
        });

        const data = await response.json();
        
        if (data.success) {
            alert('Board duplicated successfully!');
            emitBoardsChanged('duplicated', data.newBoardId || boardId);
            // Refresh the page to show the new board
            location.reload();
        } else {
            alert('Error duplicating board: ' + data.message);
        }
    } catch (error) {
        console.error('Error duplicating board:', error);
        alert('Failed to duplicate board. Please try again.');
    }
}

/**
 * Delete a board
 */
async function deleteBoard(boardId) {
    if (confirm('Are you sure you want to delete this board? This action cannot be undone.')) {
        try {
            const response = await fetch(`/api/boards/delete/${boardId}`, {
                method: 'DELETE',
                headers: {
                    'Content-Type': 'application/json',
                }
            });

            const data = await response.json();
            
            if (data.success) {
                alert('Board deleted successfully!');
                emitBoardsChanged('deleted', boardId);
                // Refresh the page to remove the deleted board
                location.reload();
            } else {
                alert('Error deleting board: ' + data.message);
            }
        } catch (error) {
            console.error('Error deleting board:', error);
            alert('Failed to delete board. Please try again.');
        }
    }
}

/**
 * Copy a shared board to user's own boards
 */
async function copySharedBoard(boardId) {
    try {
        const response = await fetch(`/boards/copy-shared/${boardId}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            }
        });

        const data = await response.json();
        
        if (data.success) {
            alert('Shared board copied successfully!');
            emitBoardsChanged('copied', data.newBoardId || boardId);
            // Redirect to my-content page to show the copied board
            window.location.href = '/my-content';
        } else {
            alert('Error copying shared board: ' + data.message);
        }
    } catch (error) {
        console.error('Error copying shared board:', error);
        alert('Failed to copy shared board. Please try again.');
    }
}

/**
 * Leave a shared board
 */
async function leaveBoard(boardId) {
    if (confirm('Are you sure you want to leave this shared board?')) {
        try {
            const response = await fetch(`/boards/leave/${boardId}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                }
            });

            const data = await response.json();
            
            if (data.success) {
                alert('Successfully left the board!');
                emitBoardsChanged('left', boardId);
                // Refresh the page to remove the board from shared list
                location.reload();
            } else {
                alert('Error leaving board: ' + data.message);
            }
        } catch (error) {
            console.error('Error leaving board:', error);
            alert('Failed to leave board. Please try again.');
        }
    }
}

function showShareDialog(endpoint, link, id) {
    const dialog = document.createElement('dialog');
    dialog.className = 'share-dialog';
    dialog.setAttribute('aria-labelledby', 'share-title');
    dialog.innerHTML = `
        <h3 id="share-title">Share board</h3>
        <div class="share-row">
            <label for="public-access">Public access</label>
            <input type="checkbox" role="switch" id="public-access">
        </div>
        <p class="access-info"></p>
        <form>
            <label for="public-name">Public link</label>
            <div class="share-row">
                <span></span>
                <input id="public-name" required maxlength="80" pattern="[a-zA-Z0-9][a-zA-Z0-9_\\-]*"
                       title="Start with a letter or number. Use letters, numbers, underscores or hyphens.">
            </div>
            <div class="share-row">
                <button type="button" id="new-link">Generate new link</button>
                <button type="submit">Save link</button>
            </div>
        </form>
        <p role="status"></p>
        <div class="share-row">
            <button id="close-share">Close</button>
            <button id="copy-share"></button>
        </div>`;
    const toggle = dialog.querySelector('#public-access');
    const form = dialog.querySelector('form');
    const name = dialog.querySelector('#public-name');
    const save = form.querySelector('[type=submit]');
    const copy = dialog.querySelector('#copy-share');
    const status = dialog.querySelector('[role=status]');
    const prefix = location.origin + '/view/';
    form.querySelector('span').textContent = prefix;

    function message(text, state = '') {
        status.textContent = text;
        status.dataset.state = state;
    }

    function render() {
        toggle.checked = link.enabled;
        dialog.querySelector('.access-info').textContent = link.enabled
            ? 'Anyone with the link can view without signing in.'
            : 'Only people who already have access can open this board.';
        form.hidden = !link.enabled;
        name.value = link.slug || '';
        copy.textContent = link.enabled ? 'Copy link' : 'Copy members-only link';
        save.disabled = true;
    }

    async function update(change) {
        const controls = dialog.querySelectorAll('button, input');
        controls.forEach(control => control.disabled = true);
        try {
            const response = await fetch(endpoint, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(change)
            });
            if (response.status === 409) {
                toggle.checked = link.enabled;
                message('This link is already taken. Choose another name.', 'error');
                name.setAttribute('aria-invalid', 'true');
                return;
            }
            if (!response.ok) throw new Error();
            link = await response.json();
            render();
            const badge = document.querySelector(`[data-board-id="${id}"] .visibility-badge`);
            if (badge) badge.textContent = link.enabled ? 'Public' : 'Private';
            name.removeAttribute('aria-invalid');
            message(link.enabled ? 'Link saved.' : 'Public access is off.', 'success');
        } catch {
            toggle.checked = link.enabled;
            message('Could not update the link. Please try again.', 'error');
        } finally {
            controls.forEach(control => control.disabled = false);
            save.disabled = name.value === link.slug;
        }
    }

    toggle.onchange = () => update({ enabled: toggle.checked });
    name.oninput = () => {
        name.removeAttribute('aria-invalid');
        save.disabled = name.value === link.slug;
        copy.textContent = save.disabled ? 'Copy link' : 'Copy current link';
        message(save.disabled ? '' : 'Saving a new link stops access through the old one.');
    };
    form.onsubmit = event => {
        event.preventDefault();
        update({ enabled: true, slug: name.value });
    };
    dialog.querySelector('#new-link').onclick = () => {
        if (confirm('Replace the current link? Anyone using it will lose access.')) {
            update({ enabled: true, generate: true });
        }
    };
    copy.onclick = async () => {
        const url = link.enabled ? prefix + link.slug : location.origin + '/boards/shared/open/board-' + id;
        try {
            await navigator.clipboard.writeText(url);
        } catch {
            const field = document.createElement('textarea');
            field.value = url;
            dialog.appendChild(field);
            field.select();
            const copied = document.execCommand('copy');
            field.remove();
            if (!copied) return message('Could not copy the link.', 'error');
        }
        message('Link copied.', 'success');
    };
    dialog.querySelector('#close-share').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    dialog.onkeydown = event => event.stopPropagation();
    document.body.appendChild(dialog);
    render();
    dialog.showModal();
}

/**
 * Show import dialog
 */
function showImportDialog() {
    // Open mainscreen with import parameter; mainscreen will prompt for file and handle saving
    window.location.href = '/mainscreen?import=1';
}

/**
 * Navigate to home page from whiteboard
 */
function goHome() {
    window.location.href = '/home';
}

/**
 * Load board data into the whiteboard
 */
async function loadBoardData(boardId) {
    try {
        const response = await fetch(`/api/boards/open/${boardId}`, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        if (response.ok) {
            const receivedBoardData = await response.json();

            // Clear current board state
            clearBoard();
            
            // Update global board data (assuming it exists from whiteboard.js)
            if (typeof boardData !== 'undefined') {
                Object.assign(boardData, receivedBoardData);
            }
            
            // Load board elements
            if (receivedBoardData.elements) {
                const container = document.getElementById('canvasElements');
                if (container) {
                    container.innerHTML = receivedBoardData.elements;
                    // Re-setup interactions for loaded elements
                    document.querySelectorAll('.canvas-element').forEach(element => {
                        if (typeof setupElementInteraction === 'function') {
                            setupElementInteraction(element);
                        }
                    });
                }
            }
            
            // Update board name
            if (receivedBoardData.name) {
                const boardNameInput = document.getElementById('boardName');
                if (boardNameInput) {
                    boardNameInput.value = receivedBoardData.name;
                    boardNameInput.disabled = true; // lock editing for server-backed boards
                }
            }
            
            // Apply board settings if available
            if (receivedBoardData.settings) {
                applyBoardSettings(receivedBoardData.settings);
            }

            // Load persisted content snapshot if available
            try {
                const contentRes = await fetch(`/api/boards/${boardId}/content`, { headers: { 'Content-Type': 'application/json' } });
                if (contentRes.ok) {
                    const content = await contentRes.json();
                    if (content && typeof content.elements !== 'undefined') {
                        const container = document.getElementById('canvasElements');
                        if (container) {
                            container.innerHTML = content.elements || '';
                            document.querySelectorAll('.canvas-element').forEach(element => {
                                if (typeof setupElementInteraction === 'function') {
                                    setupElementInteraction(element);
                                }
                            });
                        }
                        if (content.settings) {
                            applyBoardSettings(content.settings);
                        }
                    }
                }
            } catch (_) { /* ignore missing snapshot */ }
            
        } else {
            console.error('Failed to load board:', response.statusText);
            alert('Failed to load board. Please try again.');
        }
    } catch (error) {
        console.error('Error loading board:', error);
        alert('Error loading board. Please check your connection.');
    }
}

/**
 * Load shared board data into the whiteboard
 */
async function loadSharedBoardData(boardId) {
    try {
        const response = await fetch(`/api/boards/shared/open/${boardId}`, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        if (response.ok) {
            const receivedBoardData = await response.json();

            // Clear current board state
            clearBoard();
            
            // Update global board data
            if (typeof boardData !== 'undefined') {
                Object.assign(boardData, receivedBoardData);
            }
            
            // Load board elements
            if (receivedBoardData.elements) {
                const container = document.getElementById('canvasElements');
                if (container) {
                    container.innerHTML = receivedBoardData.elements;
                    // Re-setup interactions for loaded elements  
                    document.querySelectorAll('.canvas-element').forEach(element => {
                        if (typeof setupElementInteraction === 'function') {
                            setupElementInteraction(element);
                        }
                    });
                }
            }
            
            // Update board name with shared indicator
            if (receivedBoardData.name) {
                const boardNameInput = document.getElementById('boardName');
                if (boardNameInput) {
                    boardNameInput.value = receivedBoardData.name + ' (Shared)';
                    boardNameInput.disabled = true;
                }
            }
            
            // Apply board settings if available
            if (receivedBoardData.settings) {
                applyBoardSettings(receivedBoardData.settings);
            }
            
            // Set read-only mode for shared boards if needed
            if (receivedBoardData.readOnly) {
                setReadOnlyMode(true);
            }

            // Load read-only content snapshot
            try {
                const contentRes = await fetch(`/api/boards/${boardId}/content`, { headers: { 'Content-Type': 'application/json' } });
                if (contentRes.ok) {
                    const content = await contentRes.json();
                    if (content && typeof content.elements !== 'undefined') {
                        const container = document.getElementById('canvasElements');
                        if (container) {
                            container.innerHTML = content.elements || '';
                            document.querySelectorAll('.canvas-element').forEach(element => {
                                if (typeof setupElementInteraction === 'function') {
                                    setupElementInteraction(element);
                                }
                            });
                        }
                        setReadOnlyMode(true);
                    }
                }
            } catch (_) { /* ignore */ }
            
        } else {
            console.error('Failed to load shared board:', response.statusText);
            alert('Failed to load shared board. Please try again.');
        }
    } catch (error) {
        console.error('Error loading shared board:', error);
        alert('Error loading shared board. Please check your connection.');
    }
}

/**
 * Load template data into the whiteboard
 */
async function loadTemplateData(templateId) {
    try {
        const response = await fetch(`/api/templates/use/${templateId}`, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        if (response.ok) {
            const templateData = await response.json();

            // Clear current board state
            clearBoard();
            
            // Create new board data based on template
            if (typeof boardData !== 'undefined') {
                boardData.id = generateId ? generateId() : 'board_' + Date.now();
                // Prefer name from URL parameter; for blank fallback to 'Untitled Board'
                let preferredName = null;
                try { const p = new URLSearchParams(window.location.search); preferredName = p.get('name'); } catch(_) {}
                const finalName = (preferredName && preferredName.trim())
                  ? preferredName.trim()
                  : ((String(templateId).toLowerCase() === 'blank')
                      ? 'Untitled Board'
                      : (templateData.title ? ('New Board from ' + templateData.title) : 'New Board'));
                boardData.name = finalName;
                boardData.elements = templateData.elements || '';
                boardData.settings = templateData.settings || {};
                boardData.isTemplate = false;
            }
            
            // Load template elements
            if (templateData.elements) {
                const container = document.getElementById('canvasElements');
                if (container) {
                    container.innerHTML = templateData.elements;
                    // Re-setup interactions for loaded elements
                    document.querySelectorAll('.canvas-element').forEach(element => {
                        if (typeof setupElementInteraction === 'function') {
                            setupElementInteraction(element);
                        }
                    });
                }
            }
            
            // Update board name
            const boardNameInput = document.getElementById('boardName');
            if (boardNameInput) {
                let preferredName = null;
                try { const p = new URLSearchParams(window.location.search); preferredName = p.get('name'); } catch(_) {}
                const finalName = (preferredName && preferredName.trim())
                  ? preferredName.trim()
                  : ((String(templateId).toLowerCase() === 'blank')
                      ? 'Untitled Board'
                      : (templateData.title ? ('New Board from ' + templateData.title) : 'New Board'));
                boardNameInput.value = finalName;
            }
            
            // Apply template settings if available
            if (templateData.settings) {
                applyBoardSettings(templateData.settings);
            }

            // If this navigation came from the New Board dialog (has name param),
            // create a server board with that name and immediately persist snapshot
            try {
                const params = new URLSearchParams(window.location.search);
                const desiredName = params.get('name');
                if (desiredName) {
                    if (typeof ensureServerBoardAndSave === 'function') {
                        await ensureServerBoardAndSave(desiredName);
                        const bn = document.getElementById('boardName');
                        if (bn) bn.disabled = true; // lock title editing
                    }
                }
            } catch(_) { /* ignore */ }
            
        } else {
            console.error('Failed to load template:', response.statusText);
            alert('Failed to load template. Please try again.');
        }
    } catch (error) {
        console.error('Error loading template:', error);
        alert('Error loading template. Please check your connection.');
    }
}

/**
 * Load template preview (read-only) into the whiteboard
 */
async function loadTemplatePreview(templateId) {
    try {
        const response = await fetch(`/api/templates/preview/${templateId}`, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        if (response.ok) {
            const templateData = await response.json();

            // Clear current board state
            clearBoard();
            
            // Set up preview mode board data
            if (typeof boardData !== 'undefined') {
                Object.assign(boardData, templateData);
                boardData.readOnly = true;
                boardData.isPreview = true;
            }
            
            // Load template elements
            if (templateData.elements) {
                const container = document.getElementById('canvasElements');
                if (container) {
                    container.innerHTML = templateData.elements;
                    // Re-setup interactions for loaded elements (but in read-only mode)
                    document.querySelectorAll('.canvas-element').forEach(element => {
                        if (typeof setupElementInteraction === 'function') {
                            setupElementInteraction(element);
                        }
                    });
                }
            }
            
            // Update board name with preview indicator
            if (templateData.title) {
                const boardNameInput = document.getElementById('boardName');
                if (boardNameInput) {
                    boardNameInput.value = templateData.title + ' (Preview)';
                    boardNameInput.disabled = true; // Disable editing in preview
                }
            }
            
            // Apply template settings if available
            if (templateData.settings) {
                applyBoardSettings(templateData.settings);
            }
            
            // Set read-only mode for previews
            setReadOnlyMode(true);
            
        } else {
            console.error('Failed to load template preview:', response.statusText);
            alert('Failed to load template preview. Please try again.');
        }
    } catch (error) {
        console.error('Error loading template preview:', error);
        alert('Error loading template preview. Please check your connection.');
    }
}

/**
 * Clear the current board state
 */
function clearBoard() {
    // Clear canvas elements
    const container = document.getElementById('canvasElements');
    if (container) {
        container.innerHTML = '';
    }
    
    // Reset board name
    const boardNameInput = document.getElementById('boardName');
    if (boardNameInput) {
        boardNameInput.value = 'Untitled Board';
        boardNameInput.disabled = false;
    }
    
    // Reset board data if it exists
    if (typeof boardData !== 'undefined') {
        boardData.elements = '';
        boardData.name = 'Untitled Board';
        boardData.settings = {};
        boardData.readOnly = false;
        boardData.isPreview = false;
    }
    
    // Reset zoom and pan if functions exist
    if (typeof resetViewport === 'function') {
        resetViewport();
    }
    
    // Disable read-only mode
    setReadOnlyMode(false);
}

/**
 * Apply board settings (zoom, pan, etc.)
 */
function applyBoardSettings(settings) {
    if (!settings) return;
    
    // Apply zoom
    if (settings.zoom && typeof zoomLevel !== 'undefined') {
        zoomLevel = settings.zoom;
        if (typeof updateZoom === 'function') {
            updateZoom();
        }
    }
    
    // Apply pan
    if (settings.pan && typeof panX !== 'undefined' && typeof panY !== 'undefined') {
        panX = settings.pan.x || 0;
        panY = settings.pan.y || 0;
    }
    
    // Apply timer
    if (settings.timer && typeof timerSeconds !== 'undefined') {
        timerSeconds = settings.timer;
        if (typeof updateTimerDisplay === 'function') {
            updateTimerDisplay();
        }
    }
    
    // Apply tool selection
    if (settings.tool && typeof selectTool === 'function') {
        selectTool(settings.tool);
    }
    
    // Apply color selection
    if (settings.color && typeof selectColor === 'function') {
        selectColor(settings.color);
    }
}

/**
 * Set read-only mode for the whiteboard
 */
function setReadOnlyMode(isReadOnly) {
    const body = document.body;
    
    if (isReadOnly) {
        body.classList.add('read-only-mode');
        
        // Disable toolbar interactions
        const toolButtons = document.querySelectorAll('.tool-btn');
        toolButtons.forEach(btn => {
            btn.style.pointerEvents = 'none';
            btn.style.opacity = '0.5';
        });
        
        // Disable canvas interactions
        const canvas = document.getElementById('drawingCanvas');
        if (canvas) {
            canvas.style.pointerEvents = 'none';
        }
        
        // Disable element interactions
        const elements = document.querySelectorAll('.canvas-element');
        elements.forEach(element => {
            element.style.pointerEvents = 'none';
        });
    } else {
        body.classList.remove('read-only-mode');
        
        // Re-enable toolbar interactions
        const toolButtons = document.querySelectorAll('.tool-btn');
        toolButtons.forEach(btn => {
            btn.style.pointerEvents = '';
            btn.style.opacity = '';
        });
        
        // Re-enable canvas interactions
        const canvas = document.getElementById('drawingCanvas');
        if (canvas) {
            canvas.style.pointerEvents = '';
        }
        
        // Re-enable element interactions
        const elements = document.querySelectorAll('.canvas-element');
        elements.forEach(element => {
            element.style.pointerEvents = '';
        });
    }
}