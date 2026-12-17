import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import { fetchAuthMe, initialsOf } from '../lib/api';
import { usePageStyles } from '../lib/usePageStyles';
import { copySharedBoard, leaveBoard, openSharedBoard } from '../whiteboard/boardOperations';
import { NotificationBell } from '../whiteboard/notificationBell';
import CollaboSocket from '../whiteboard/stompSocket';

function formatRelative(raw?: string | null) {
  if (!raw) return 'No activity';
  const ts = Date.parse(raw);
  if (Number.isNaN(ts)) return String(raw);
  const sec = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return sec + 's ago';
  const min = Math.floor(sec / 60);
  if (min < 60) return min + 'm ago';
  const hr = Math.floor(min / 60);
  if (hr < 24) return hr + 'h ago';
  return Math.floor(hr / 24) + 'd ago';
}

export default function SharedPage() {
  usePageStyles(['shared']);
  const navigate = useNavigate();
  const [user, setUser] = useState<any>(null);
  const [boards, setBoards] = useState<any[]>([]);
  const [stats, setStats] = useState<any>({
    totalSharedBoards: 12,
    activeCollaborations: 8,
    pendingInvites: 3,
    recentActivityTime: '24h',
  });
  const [pendingInvites, setPendingInvites] = useState<any[]>([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [tick, setTick] = useState(0);

  const refreshSharedData = useCallback(async () => {
    try {
      const res = await fetch('/api/shared/data', { credentials: 'include' });
      if (!res.ok) return;
      const payload = await res.json();
      if (!payload || !payload.success) return;
      setBoards(payload.boards || []);
      setStats(payload.stats || {});
      setPendingInvites(payload.pendingInvites || []);
    } catch (_) {}
  }, []);

  useEffect(() => {
    document.title = 'CollaboDraw - Shared with Me';
    NotificationBell.init('sharedNotifBtn', 'sharedNotifDropdown', 'sharedNotifList', 'sharedNotifBadge');
    let active = true;
    fetchAuthMe()
      .then((me) => {
        if (!active) return;
        if (!me.authenticated) {
          navigate('/auth', { replace: true });
          return;
        }
        setUser(me.user);
        try {
          CollaboSocket.connect(() => {
            if (!active) return;
            CollaboSocket.subscribeDashboard(me.user?.userId, () => refreshSharedData());
          });
        } catch (_) {}
      })
      .catch(() => {});

    refreshSharedData();
    const onStorage = (ev: StorageEvent) => {
      if (ev && ev.key === 'collabodraw-boards-updated') refreshSharedData();
    };
    const onChanged = () => refreshSharedData();
    window.addEventListener('storage', onStorage);
    window.addEventListener('boards:changed', onChanged);
    const relTimer = setInterval(() => setTick((n) => n + 1), 30000);
    return () => {
      active = false;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('boards:changed', onChanged);
      clearInterval(relTimer);
    };
  }, [refreshSharedData]);

  const acceptInvite = async (inviteId: any) => {
    try {
      const res = await fetch(`/api/shared/invites/${inviteId}/accept`, { method: 'POST', credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data.message || 'Failed to accept invite');
        return;
      }
      refreshSharedData();
    } catch (_) {
      alert('Failed to accept invite');
    }
  };
  const declineInvite = async (inviteId: any) => {
    try {
      const res = await fetch(`/api/shared/invites/${inviteId}/decline`, { method: 'POST', credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data.message || 'Failed to decline invite');
        return;
      }
      refreshSharedData();
    } catch (_) {
      alert('Failed to decline invite');
    }
  };

  const boardVisible = (b: any) => {
    const q = search.toLowerCase();
    const title = String(b.title || 'Shared Board').toLowerCase();
    const owner = String(b.ownerUsername || 'Owner').toLowerCase();
    const matchesSearch = q === '' || title.includes(q) || owner.includes(q);
    if (!matchesSearch) return false;
    const permission = b.userPermission;
    switch (filter) {
      case 'can-edit':
        return permission === 'edit';
      case 'view-only':
        return permission === 'view';
      case 'pending':
        return false;
      case 'recent':
        return !!b.recentActivityText;
      default:
        return true;
    }
  };

  const countOf = (perm: string) => boards.filter((b) => b.userPermission === perm).length;
  const statsDisplay = {
    total: stats.totalSharedBoards ?? boards.length,
    active: stats.activeCollaborations ?? Math.max(countOf('edit'), countOf('view')),
    pending: stats.pendingInvites ?? pendingInvites.length,
    recent: stats.recentActivityTime ?? 'Live',
  };

  // touch tick so relative times refresh
  void tick;

  return (
    <>
      <Sidebar active="shared" />
      <div className="main-content" role="main">
        <header className="header">
          <div className="header-left">
            <h1 className="page-title">Shared with Me</h1>
          </div>
          <div className="search-bar">
            <span className="search-icon">
              <svg className="icon" aria-hidden="true">
                <use href="#icon-search"></use>
              </svg>
            </span>
            <input
              type="text"
              className="search-input"
              placeholder="Search shared boards..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="header-right">
            <button className="notification-btn" id="sharedNotifBtn" style={{ position: 'relative' }}>
              <svg className="icon" style={{ width: '18px', height: '18px' }} aria-hidden="true">
                <use href="#icon-bell"></use>
              </svg>
              <span
                id="sharedNotifBadge"
                style={{
                  display: 'none',
                  position: 'absolute',
                  top: '2px',
                  right: '2px',
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: '#ef4444',
                }}
              ></span>
            </button>
            <div
              id="sharedNotifDropdown"
              style={{
                display: 'none',
                position: 'absolute',
                top: '70px',
                right: '32px',
                background: 'var(--white,#ffffff)',
                color: 'var(--text-dark,#111827)',
                border: '1px solid var(--border,#e5e7eb)',
                borderRadius: '8px',
                boxShadow: '0 10px 15px -3px rgba(0,0,0,0.3)',
                width: '280px',
                maxHeight: '360px',
                overflowY: 'auto',
                zIndex: 50,
              }}
            >
              <div style={{ padding: '12px 16px', fontWeight: 600, borderBottom: '1px solid var(--border,#f3f4f6)' }}>
                Notifications
              </div>
              <div id="sharedNotifList"></div>
            </div>
            <div className="avatar" onClick={() => (window.location.href = '/settings')}>
              {user ? initialsOf(user.username) : 'JD'}
            </div>
          </div>
        </header>

        <main className="content">
          <nav className="breadcrumb">
            <a href="/home">Home</a>
            <span>›</span>
            <span>Shared with Me</span>
          </nav>

          <div className="stats-bar" id="sharedStatsBar">
            <div className="stat-item">
              <span className="stat-number">{statsDisplay.total}</span>
              <span className="stat-label">Shared Boards</span>
            </div>
            <div className="stat-item">
              <span className="stat-number">{statsDisplay.active}</span>
              <span className="stat-label">Active Collaborations</span>
            </div>
            <div className="stat-item">
              <span className="stat-number">{statsDisplay.pending}</span>
              <span className="stat-label">Pending Invites</span>
            </div>
            <div className="stat-item">
              <span className="stat-number">{statsDisplay.recent}</span>
              <span className="stat-label">Recent Activity</span>
            </div>
          </div>

          <div className="filter-pills">
            {[
              ['all', 'All Boards'],
              ['recent', 'Recently Active'],
              ['can-edit', 'Can Edit'],
              ['view-only', 'View Only'],
              ['pending', 'Pending Invites'],
            ].map(([value, label]) => (
              <div
                key={value}
                className={'filter-pill' + (filter === value ? ' active' : '')}
                data-filter={value}
                onClick={() => setFilter(value)}
              >
                {label}
              </div>
            ))}
          </div>

          <div
            id="pendingInvitesBox"
            data-has-invites={pendingInvites.length > 0 ? 'true' : 'false'}
            style={{
              display: pendingInvites.length > 0 ? 'block' : 'none',
              background: 'var(--white,#ffffff)',
              border: '1px solid var(--border,#e5e7eb)',
              borderRadius: '12px',
              padding: '14px',
              marginBottom: '16px',
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: '8px', color: 'var(--text-dark,#1f2937)' }}>Pending Invites</div>
            <div id="pendingInvitesList" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {pendingInvites.map((i) => (
                <div
                  key={i.inviteId}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '10px',
                    border: '1px solid #f3f4f6',
                    borderRadius: '8px',
                    padding: '10px',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>{i.boardName || 'Board'}</div>
                    <div style={{ fontSize: '12px', color: '#6b7280' }}>
                      From {i.inviter || 'Unknown'} as {i.role || 'viewer'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button className="action-btn primary" onClick={(e) => { e.stopPropagation(); acceptInvite(i.inviteId); }}>
                      Accept
                    </button>
                    <button className="action-btn" onClick={(e) => { e.stopPropagation(); declineInvite(i.inviteId); }}>
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="boards-grid" id="sharedBoardsGrid">
            {boards.map((b) => {
              const perm = b.userPermission || 'view';
              return (
                <div
                  className="shared-board-card"
                  key={b.id}
                  onClick={() => openSharedBoard(b.boardId)}
                  data-permission={perm}
                  style={{ display: boardVisible(b) ? 'block' : 'none' }}
                >
                  <div className="board-preview">
                    <svg className="icon" aria-hidden="true">
                      <use href="#icon-bar-chart"></use>
                    </svg>
                    <div className={'permission-badge badge-' + perm}>{perm.toUpperCase()}</div>
                  </div>
                  <div className="board-info">
                    <div className="board-title">
                      <div className="share-indicator">
                        <svg className="icon" aria-hidden="true">
                          <use href="#icon-users"></use>
                        </svg>
                      </div>
                      <span>{b.title || 'Shared Board'}</span>
                    </div>
                    <div className="board-owner">
                      <div className="owner-avatar" style={{ background: 'var(--purple)' }}>
                        {b.ownerInitials || 'SM'}
                      </div>
                      <span>
                        Shared by <span>{b.ownerUsername || 'Owner'}</span>
                      </span>
                    </div>
                    <div className="board-meta">
                      <div className="last-activity">
                        {b.hasRecentActivity && <div className="activity-dot"></div>}
                        <span data-time={b.lastActivityAt || ''}>{formatRelative(b.lastActivityAt)}</span>
                      </div>
                      <span>{b.collaboratorCount || 0} collaborators</span>
                    </div>
                    <div className="collaboration-info">
                      <h4>Recent Activity</h4>
                      <p>{b.recentActivityText || 'No recent activity'}</p>
                    </div>
                    <div className="board-actions">
                      <button
                        className="action-btn primary"
                        onClick={(e) => {
                          e.stopPropagation();
                          openSharedBoard(b.boardId);
                        }}
                      >
                        {perm === 'view' ? 'View' : 'Open'}
                      </button>
                      <button
                        className="action-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          copySharedBoard(b.boardId);
                        }}
                      >
                        Copy
                      </button>
                      <button
                        className="action-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          leaveBoard(b.boardId);
                        }}
                      >
                        Leave
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {boards.length === 0 && (
            <div className="empty-state" id="sharedEmptyState">
              <div className="empty-icon">
                <svg className="icon" aria-hidden="true">
                  <use href="#icon-users"></use>
                </svg>
              </div>
              <h3>No shared boards yet</h3>
              <p>When others share boards with you, they'll appear here</p>
              <div className="share-tip">
                <h4>
                  <svg className="icon" aria-hidden="true">
                    <use href="#icon-lightbulb"></use>
                  </svg>{' '}
                  Tip: Start collaborating
                </h4>
                <p>
                  Ask your teammates to share their boards with you, or share your own boards from the "My Content" section.
                </p>
              </div>
            </div>
          )}
        </main>
      </div>
    </>
  );
}
