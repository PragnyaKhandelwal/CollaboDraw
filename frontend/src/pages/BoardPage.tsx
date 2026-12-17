import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { fetchAuthMe } from '../lib/api';
import { usePageStyles } from '../lib/usePageStyles';
import mainscreenHtml from '../whiteboard/mainscreen.html?raw';
import { initializeApp, initializeTooltips, attachTraybarListeners } from '../whiteboard/legacy.js';
import '../whiteboard/stompSocket';
import '../whiteboard/notificationService';
import '../whiteboard/boardOperations';
import CollaboSocket from '../whiteboard/stompSocket';

function normalizeBoardId(raw: any): number | null {
  if (raw == null) return null;
  let text = String(raw).trim();
  if (!text) return null;
  if (text.toLowerCase().startsWith('board-')) text = text.slice('board-'.length);
  const n = Number.parseInt(text, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function buildBoardConfig(pathname: string, search: string) {
  const qp = new URLSearchParams(search);
  let boardRaw: string | null = null;
  let shared = false;

  const sharedMatch = pathname.match(/^\/boards\/shared\/open\/([^/]+)/);
  const openMatch = pathname.match(/^\/boards\/open\/([^/]+)/);
  const boardMatch = pathname.match(/^\/board\/([^/]+)/);

  if (sharedMatch) {
    boardRaw = decodeURIComponent(sharedMatch[1]);
    shared = true;
  } else if (openMatch) {
    boardRaw = decodeURIComponent(openMatch[1]);
  } else if (boardMatch) {
    boardRaw = decodeURIComponent(boardMatch[1]);
    if (qp.get('shared') === '1' || qp.get('shared') === 'true') shared = true;
  }

  if (!boardRaw && qp.has('shared')) {
    boardRaw = qp.get('shared');
    shared = true;
  }
  if (!boardRaw && qp.has('board')) {
    boardRaw = qp.get('board');
  }

  const numericBoardId = normalizeBoardId(boardRaw);
  if (numericBoardId && shared) {
    // shared board stays marked as shared even when opened via /board/{id}?shared=1
  }

  return {
    boardId: numericBoardId,
    sharedBoardId: shared && numericBoardId ? `board-${numericBoardId}` : null,
    templateId: qp.get('template') || null,
    previewId: qp.get('preview') || null,
    newBoard: qp.get('new') || null,
    boardName: qp.get('name') || null,
    seedTemplate: qp.get('seedTemplate') || null,
  };
}

export default function BoardPage() {
  usePageStyles(['mainscreen']);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    const handleBoardUpdated = () => {
      if (typeof (window as any).updateSessionUIMode === 'function') (window as any).updateSessionUIMode();
    };

    const boot = async () => {
      try {
        const me = await fetchAuthMe();
        if (cancelled) return;
        if (!me.authenticated) {
          navigate('/auth', { replace: true });
          return;
        }
        const user = me.user || {};
        const cfg = buildBoardConfig(location.pathname, location.search);

        (window as any).CD = {
          boardId: cfg.boardId,
          sharedBoardId: cfg.sharedBoardId,
          templateId: cfg.templateId,
          previewId: cfg.previewId,
          newBoard: cfg.newBoard,
          boardName: cfg.boardName,
          seedTemplate: cfg.seedTemplate,
          currentUserName: user.username || null,
          currentUserId: user.userId != null ? user.userId : null,
          currentUserInitials: user.initials || (user.username ? String(user.username).substring(0, 2).toUpperCase() : null),
        };

        const userDataEl = document.getElementById('currentUserData');
        if (userDataEl) {
          userDataEl.dataset.name = user.username || '';
          userDataEl.dataset.initials = (window as any).CD.currentUserInitials || '';
        }

        // Legacy inline-script helpers from mainscreen.html
        (window as any).goHome = () => {
          window.location.href = '/home';
        };
        (window as any).homeButtonClick = () => {
          if ((window as any).CD && (window as any).CD.sharedBoardId) return;
          (window as any).goHome();
        };
        (window as any).updateSessionUIMode = () => {
          const isShared = !!((window as any).CD && (window as any).CD.sharedBoardId);
          const leaveBtn = document.getElementById('leaveSessionBtn');
          const personalLogo = document.querySelector('.logo:not(.shared-session)') as HTMLElement | null;
          const sharedLogo = document.querySelector('.logo.shared-session') as HTMLElement | null;
          if (isShared) {
            if (leaveBtn) leaveBtn.style.display = 'flex';
            if (personalLogo) personalLogo.style.display = 'none';
            if (sharedLogo) {
              sharedLogo.style.display = 'flex';
              sharedLogo.removeAttribute('data-tooltip');
            }
          } else {
            if (leaveBtn) leaveBtn.style.display = 'none';
            if (personalLogo) {
              personalLogo.style.display = 'flex';
              personalLogo.setAttribute('data-tooltip', 'Go to Dashboard');
            }
            if (sharedLogo) sharedLogo.style.display = 'none';
          }
        };
        (window as any).leaveSharedSession = () => {
          try {
            const boardId = (window as any).CD && ((window as any).CD.boardId || (window as any).CD.sharedBoardId);
            const boardNumeric = String(boardId || '').replace(/^board-/, '');
            if ((window as any).CollaboSocket && boardNumeric) {
              (window as any).CollaboSocket.leaveBoard(boardNumeric);
              setTimeout(() => {
                try {
                  (window as any).CollaboSocket.disconnect();
                } catch (_) {}
                (window as any).goHome();
              }, 120);
              return;
            }
          } catch (_) {}
          (window as any).goHome();
        };

        // Notifications dropdown toggle
        const notifBtn = document.getElementById('notifBtn');
        const notifDropdown = document.getElementById('notifDropdown');
        if (notifBtn && notifDropdown) {
          notifBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            notifDropdown.style.display = notifDropdown.style.display === 'none' ? 'block' : 'none';
          });
          document.addEventListener('click', () => {
            notifDropdown.style.display = 'none';
          });
        }

        window.addEventListener('boardUpdated', handleBoardUpdated);
        window.addEventListener('load', handleBoardUpdated);

        initializeTooltips();
        attachTraybarListeners();
        (window as any).updateSessionUIMode();
        await initializeApp();
      } catch (err) {
        console.error('Board initialization failed:', err);
      }
    };
    boot();

    return () => {
      cancelled = true;
      window.removeEventListener('boardUpdated', handleBoardUpdated);
      window.removeEventListener('load', handleBoardUpdated);
      try {
        if ((window as any).CD && (window as any).CD.boardId) {
          CollaboSocket.leaveBoard(String((window as any).CD.boardId).replace(/^board-/, ''));
        }
        CollaboSocket.disconnect();
      } catch (_) {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search]);

  return <div id="cd-whiteboard-root" style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: mainscreenHtml }} />;
}
