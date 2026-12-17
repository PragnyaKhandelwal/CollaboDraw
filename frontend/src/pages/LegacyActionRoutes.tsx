import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { showShareDialog } from '../whiteboard/boardOperations';

function normalizeId(raw: string) {
  return String(raw || '').replace(/^board-/, '');
}

function ActionShell({ label }: { label: string }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100vw',
        height: '100vh',
        fontFamily: 'Inter, sans-serif',
        color: 'var(--text-dark, #1f2937)',
      }}
    >
      {label}
    </div>
  );
}

export function TemplateUseRoute() {
  const { key } = useParams();
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/templates/${encodeURIComponent(String(key || ''))}/use`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({}),
        });
        const data = await res.json().catch(() => null);
        if (!active) return;
        if (res.ok && data && data.success && (data.boardId || data.id)) {
          const boardId = data.boardId || normalizeId(data.id);
          navigate(`/board/${boardId}?template=${encodeURIComponent(String(key || ''))}&seedTemplate=1`, {
            replace: true,
          });
        } else {
          alert((data && data.message) || 'Failed to use template');
          navigate('/templates', { replace: true });
        }
      } catch (_) {
        alert('Failed to use template');
        navigate('/templates', { replace: true });
      }
    })();
    return () => {
      active = false;
    };
  }, [key]);
  return <ActionShell label="Creating board from template..." />;
}

export function BoardActionRoute({ action }: { action: 'duplicate' | 'delete' | 'copy-shared' | 'leave' | 'share' }) {
  const params = useParams();
  const navigate = useNavigate();
  const rawId = normalizeId(String(params.id || params.boardId || ''));

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (action === 'duplicate') {
          const res = await fetch(`/boards/duplicate/${rawId}`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
          });
          const data = await res.json().catch(() => null);
          if (!active) return;
          if (!res.ok || !data || !data.success) alert((data && data.message) || 'Failed to duplicate board');
          navigate('/my-content', { replace: true });
        } else if (action === 'delete') {
          const res = await fetch(`/api/boards/delete/${rawId}`, {
            method: 'DELETE',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
          });
          const data = await res.json().catch(() => null);
          if (!active) return;
          if (!res.ok || !data || !data.success) alert((data && data.message) || 'Failed to delete board');
          navigate('/my-content', { replace: true });
        } else if (action === 'copy-shared') {
          const res = await fetch(`/boards/copy-shared/${rawId}`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
          });
          const data = await res.json().catch(() => null);
          if (!active) return;
          if (!res.ok || !data || !data.success) alert((data && data.message) || 'Failed to copy shared board');
          navigate('/my-content', { replace: true });
        } else if (action === 'leave') {
          const res = await fetch(`/boards/leave/${rawId}`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
          });
          const data = await res.json().catch(() => null);
          if (!active) return;
          if (!res.ok || !data || !data.success) alert((data && data.message) || 'Failed to leave board');
          navigate('/shared', { replace: true });
        } else if (action === 'share') {
          const res = await fetch(`/api/boards/share/${rawId}`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          });
          const data = await res.json().catch(() => null);
          if (!active) return;
          if (res.ok && data && data.success && data.shareUrl) {
            showShareDialog(data.shareUrl);
          } else {
            alert((data && data.message) || 'Failed to share board');
          }
          navigate('/my-content', { replace: true });
        } else {
          navigate('/my-content', { replace: true });
        }
      } catch (_) {
        alert('Action failed. Please try again.');
        navigate(action === 'leave' ? '/shared' : action === 'duplicate' || action === 'delete' || action === 'share' ? '/my-content' : '/home', {
          replace: true,
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [action, rawId]);

  return <ActionShell label="Working..." />;
}
