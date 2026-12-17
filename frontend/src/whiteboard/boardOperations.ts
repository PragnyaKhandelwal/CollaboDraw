/** Port of static/board-operations.js with SPA navigations. */
import { escapeHtml } from '../lib/api';

function emitBoardsChanged(action?: string, boardId?: any) {
  const payload = { action: action || 'updated', boardId: boardId || null, timestamp: Date.now() };
  try {
    localStorage.setItem('collabodraw-boards-updated', JSON.stringify(payload));
  } catch (_) {}
  try {
    window.dispatchEvent(new CustomEvent('boards:changed', { detail: payload }));
  } catch (_) {}
}

function openBoard(boardId: any) {
  if (!boardId) {
    alert('Board ID is required');
    return;
  }
  window.location.href = `/boards/open/${boardId}`;
}

function openSharedBoard(boardId: any) {
  if (!boardId) {
    alert('Shared board ID is required');
    return;
  }
  window.location.href = `/boards/shared/open/${boardId}`;
}

function useTemplate(templateId: any) {
  if (!templateId) {
    alert('Template ID is required');
    return;
  }
  window.location.href = `/templates/use/${encodeURIComponent(templateId)}`;
}

function copyToClipboard(text: string) {
  navigator.clipboard
    .writeText(text)
    .then(() => alert('Link copied to clipboard!'))
    .catch(() => {
      const textArea = document.createElement('textarea');
      textArea.value = text;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      alert('Link copied to clipboard!');
    });
}

function showShareDialog(shareUrl: string) {
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.style.cssText =
    'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;z-index:10000;';
  const dialog = document.createElement('div');
  dialog.style.cssText =
    'background:var(--white,#fff);color:var(--text-dark,#1f2937);padding:20px;border-radius:8px;max-width:500px;width:90%;box-shadow:0 20px 50px rgba(0,0,0,.25);';
  dialog.innerHTML = `
    <h3>Share Board</h3>
    <p>Copy this link to share your board:</p>
    <input type="text" value="${escapeHtml(shareUrl)}" readonly style="width:100%; padding:8px; margin:10px 0; border:1px solid var(--border,#ccc); border-radius:4px; background:var(--light-gray,#f3f4f6); color:inherit;">
    <div style="text-align:right; margin-top:15px;">
      <button id="cdCopyShare" style="background:var(--main-green,#20b97c); color:white; border:none; padding:8px 16px; border-radius:6px; margin-right:10px; cursor:pointer; font-weight:600;">Copy Link</button>
      <button id="cdCloseShare" style="background:transparent; color:inherit; border:1px solid var(--border,#ccc); padding:8px 16px; border-radius:6px; cursor:pointer;">Close</button>
    </div>`;
  modal.appendChild(dialog);
  document.body.appendChild(modal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.remove();
  });
  dialog.querySelector('#cdCopyShare')?.addEventListener('click', () => copyToClipboard(shareUrl));
  dialog.querySelector('#cdCloseShare')?.addEventListener('click', () => modal.remove());
}

async function shareBoard(boardId: any) {
  if (!boardId) return;
  try {
    const raw = String(boardId).replace(/^board-/, '');
    const response = await fetch(`/api/boards/share/${raw}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await response.json();
    if (data.success) {
      showShareDialog(data.shareUrl);
    } else {
      alert('Error sharing board: ' + data.message);
    }
  } catch (error) {
    console.error('Error sharing board:', error);
    alert('Failed to share board. Please try again.');
  }
}

async function duplicateBoard(boardId: any) {
  try {
    const raw = String(boardId).replace(/^board-/, '');
    const response = await fetch(`/boards/duplicate/${raw}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await response.json();
    if (data.success) {
      alert('Board duplicated successfully!');
      emitBoardsChanged('duplicated', data.newBoardId || boardId);
      window.dispatchEvent(new Event('boards:changed'));
      window.location.reload();
    } else {
      alert('Error duplicating board: ' + data.message);
    }
  } catch (error) {
    console.error('Error duplicating board:', error);
    alert('Failed to duplicate board. Please try again.');
  }
}

async function deleteBoard(boardId: any) {
  if (confirm('Are you sure you want to delete this board? This action cannot be undone.')) {
    try {
      const raw = String(boardId).replace(/^board-/, '');
      const response = await fetch(`/api/boards/delete/${raw}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await response.json();
      if (data.success) {
        alert('Board deleted successfully!');
        emitBoardsChanged('deleted', boardId);
        window.dispatchEvent(new Event('boards:changed'));
        window.location.reload();
      } else {
        alert('Error deleting board: ' + data.message);
      }
    } catch (error) {
      console.error('Error deleting board:', error);
      alert('Failed to delete board. Please try again.');
    }
  }
}

async function copySharedBoard(boardId: any) {
  try {
    const raw = String(boardId).replace(/^board-/, '');
    const response = await fetch(`/boards/copy-shared/${raw}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await response.json();
    if (data.success) {
      alert('Shared board copied successfully!');
      emitBoardsChanged('copied', data.newBoardId || boardId);
      window.location.href = '/my-content';
    } else {
      alert('Error copying shared board: ' + data.message);
    }
  } catch (error) {
    console.error('Error copying shared board:', error);
    alert('Failed to copy shared board. Please try again.');
  }
}

async function leaveBoard(boardId: any) {
  if (confirm('Are you sure you want to leave this shared board?')) {
    try {
      const raw = String(boardId).replace(/^board-/, '');
      const response = await fetch(`/boards/leave/${raw}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await response.json();
      if (data.success) {
        alert('Successfully left the board!');
        emitBoardsChanged('left', boardId);
        window.dispatchEvent(new Event('boards:changed'));
        window.location.reload();
      } else {
        alert('Error leaving board: ' + data.message);
      }
    } catch (error) {
      console.error('Error leaving board:', error);
      alert('Failed to leave board. Please try again.');
    }
  }
}

function showImportDialog() {
  window.location.href = '/mainscreen?import=1';
}

function goHome() {
  window.location.href = '/home';
}

function installBoardOperations() {
  Object.assign(window as any, {
    emitBoardsChanged,
    openBoard,
    openSharedBoard,
    useTemplate,
    shareBoard,
    duplicateBoard,
    deleteBoard,
    copySharedBoard,
    leaveBoard,
    showShareDialog,
    copyToClipboard,
    showImportDialog,
    goHome,
  });
}

installBoardOperations();
export {
  emitBoardsChanged,
  openBoard,
  openSharedBoard,
  useTemplate,
  shareBoard,
  duplicateBoard,
  deleteBoard,
  copySharedBoard,
  leaveBoard,
  showShareDialog,
  copyToClipboard,
  showImportDialog,
  goHome,
};
