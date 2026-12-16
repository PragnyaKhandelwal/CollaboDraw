import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import { fetchAuthMe, initialsOf } from '../lib/api';
import { usePageStyles } from '../lib/usePageStyles';
import { deleteBoard, duplicateBoard, shareBoard } from '../whiteboard/boardOperations';
import CollaboSocket from '../whiteboard/stompSocket';

export default function MyContentPage() {
  usePageStyles(['my-content']);
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState<any>(null);
  const [boards, setBoards] = useState<any[]>([]);
  const [stats, setStats] = useState({ totalBoards: 0, sharedWithOthers: 0, templatesUsed: 0, recentActivity: 0 });
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState('all');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement | null>(null);
  const pendingSearch = useRef<string | null>(null);

  const applyData = useCallback((data: any) => {
    if (!data || !data.success) return;
    setLoaded(true);
    if (data.currentUser) setUser(data.currentUser);
    setBoards(Array.isArray(data.boards) ? data.boards : []);
    setStats({
      totalBoards: data.totalBoards ?? 0,
      sharedWithOthers: data.sharedWithOthers ?? 0,
      templatesUsed: data.templatesUsed ?? 0,
      recentActivity: data.recentActivity ?? 0,
    });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/my-content', { credentials: 'include' });
      if (!res.ok) return;
      applyData(await res.json());
    } catch (_) {}
  }, [applyData]);

  useEffect(() => {
    document.title = 'CollaboDraw - My Content';
    let active = true;
    // notifications dropdown behaviour from original page
    const btn = document.getElementById('mcNotifBtn');
    const dropdown = document.getElementById('mcNotifDropdown');
    const onBtn = (e: Event) => {
      e.stopPropagation();
      if (dropdown) dropdown.style.display = dropdown.style.display === 'none' ? 'block' : 'none';
    };
    const onDoc = () => {
      if (dropdown) dropdown.style.display = 'none';
    };
    btn?.addEventListener('click', onBtn);
    document.addEventListener('click', onDoc);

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
            CollaboSocket.subscribeDashboard(me.user?.userId, () => refresh());
          });
        } catch (_) {}
      })
      .catch(() => {});

    refresh();
    const onChanged = () => refresh();
    window.addEventListener('boards:changed', onChanged);

    const params = new URLSearchParams(location.search);
    const initial = params.get('search');
    if (initial) {
      setSearch(initial);
    }

    return () => {
      active = false;
      btn?.removeEventListener('click', onBtn);
      document.removeEventListener('click', onDoc);
      window.removeEventListener('boards:changed', onChanged);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (pendingSearch.current !== null && searchRef.current) {
      searchRef.current.value = pendingSearch.current;
      setSearch(pendingSearch.current);
      pendingSearch.current = null;
    }
  }, [boards.length]);

  const now = Date.now();
  const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
  const isRecent = (b: any) => {
    const raw = b.lastModified || b.createdAt;
    if (!raw) return false;
    const ts = Date.parse(String(raw).endsWith('Z') ? String(raw) : String(raw) + 'Z');
    return !Number.isNaN(ts) && now - ts <= RECENT_WINDOW_MS;
  };

  const boardVisible = (b: any) => {
    if (filter === 'archived') {
      if (!b.archived) return false;
    } else {
      if (b.archived) return false;
      if (filter === 'recent' && !isRecent(b)) return false;
      if (filter === 'favorites' && !b.favorite) return false;
    }
    const q = search.toLowerCase();
    return q === '' || String(b.boardName || '').toLowerCase().includes(q);
  };

  const toggleFavorite = async (boardId: any) => {
    try {
      const res = await fetch(`/api/boards/${boardId}/favorite`, { method: 'POST', credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data.message || 'Failed to update favorite');
        return;
      }
      setBoards((prev) => prev.map((b) => (b.boardId === boardId ? { ...b, favorite: !!data.favorite } : b)));
    } catch (e) {
      console.error('Failed to toggle favorite:', e);
      alert('Failed to update favorite. Please try again.');
    }
  };

  const toggleArchive = async (boardId: any) => {
    try {
      const res = await fetch(`/api/boards/${boardId}/archive`, { method: 'POST', credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data.message || 'Failed to update archive state');
        return;
      }
      setBoards((prev) => prev.map((b) => (b.boardId === boardId ? { ...b, archived: !!data.archived } : b)));
    } catch (e) {
      console.error('Failed to toggle archive:', e);
      alert('Failed to update archive state. Please try again.');
    }
  };

  const updateDateLabel = (b: any) => {
    const raw = b.lastModified || b.createdAt;
    if (!raw) return 'Updated';
    const parsed = Date.parse(String(raw).endsWith('Z') ? String(raw) : String(raw) + 'Z');
    if (Number.isNaN(parsed)) return 'Updated: ' + raw;
    return 'Updated: ' + new Date(parsed).toLocaleString();
  };

  return (
    <>
      <Sidebar active="my-content" />
      <div className="main-content" role="main">
        <header className="header">
          <div className="header-left">
            <h1 className="page-title">My Content</h1>
          </div>
          <div className="search-bar">
            <span className="search-icon">
              <svg className="icon" aria-hidden="true">
                <use href="#icon-search"></use>
              </svg>
            </span>
            <input
              ref={searchRef}
              type="text"
              className="search-input"
              placeholder="Search your boards..."
              defaultValue={new URLSearchParams(location.search).get('search') || ''}
              onChange={(e) => setSearch(e.target.value)}
              onKeyPress={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  setSearch((e.target as HTMLInputElement).value.trim());
                }
              }}
            />
          </div>
          <div className="header-right">
            <button className="notification-btn" id="mcNotifBtn">
              <svg className="icon" style={{ width: '18px', height: '18px' }} aria-hidden="true">
                <use href="#icon-bell"></use>
              </svg>
            </button>
            <div
              id="mcNotifDropdown"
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
                zIndex: 50,
              }}
            >
              <div style={{ padding: '12px 16px', fontWeight: 600, borderBottom: '1px solid var(--border,#f3f4f6)' }}>
                Notifications
              </div>
              <div style={{ padding: '12px 16px', fontSize: '14px' }}>
                <div style={{ marginBottom: '8px' }}>No new notifications</div>
                <div style={{ color: '#6b7280' }}>You're all caught up.</div>
              </div>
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
            <span>My Content</span>
          </nav>

          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-icon boards">
                <svg className="icon" aria-hidden="true">
                  <use href="#icon-folder"></use>
                </svg>
              </div>
              <div className="stat-info">
                <h3>{stats.totalBoards}</h3>
                <p>Total Boards</p>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon shared">
                <svg className="icon" aria-hidden="true">
                  <use href="#icon-users"></use>
                </svg>
              </div>
              <div className="stat-info">
                <h3>{stats.sharedWithOthers}</h3>
                <p>Shared with Others</p>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon templates">
                <svg className="icon" aria-hidden="true">
                  <use href="#icon-palette"></use>
                </svg>
              </div>
              <div className="stat-info">
                <h3>{stats.templatesUsed}</h3>
                <p>Templates Used</p>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon recent">
                <svg className="icon" aria-hidden="true">
                  <use href="#icon-clock"></use>
                </svg>
              </div>
              <div className="stat-info">
                <h3>{stats.recentActivity}</h3>
                <p>Recent Activity</p>
              </div>
            </div>
          </div>

          <div className="filter-bar">
            <div className="filter-left">
              {[
                ['all', 'All'],
                ['recent', 'Recent'],
                ['favorites', 'Favorites'],
                ['archived', 'Archived'],
              ].map(([value, label]) => (
                <button
                  key={value}
                  className={'filter-btn' + (filter === value ? ' active' : '')}
                  data-filter={value}
                  onClick={() => setFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="view-toggle">
              <button
                className={'view-btn' + (view === 'grid' ? ' active' : '')}
                data-view="grid"
                onClick={() => setView('grid')}
              >
                <svg className="icon" aria-hidden="true">
                  <use href="#icon-grid"></use>
                </svg>
              </button>
              <button
                className={'view-btn' + (view === 'list' ? ' active' : '')}
                data-view="list"
                onClick={() => setView('list')}
              >
                <svg className="icon" aria-hidden="true">
                  <use href="#icon-list"></use>
                </svg>
              </button>
            </div>
          </div>

          {boards.length > 0 ? (
            <div
              className="content-grid"
              style={view === 'list' ? { gridTemplateColumns: '1fr' } : undefined}
            >
              {boards.map((b) => (
                <div
                  className="board-card"
                  key={b.boardId}
                  data-board-id={b.boardId}
                  data-modified={b.lastModified || b.createdAt}
                  data-favorite={b.favorite ? 'true' : 'false'}
                  data-archived={b.archived ? 'true' : 'false'}
                  style={{ display: boardVisible(b) ? undefined : 'none' }}
                  onClick={() => navigate(`/board/${b.boardId}`)}
                >
                  <div className="board-preview">
                    <svg className="icon" aria-hidden="true">
                      <use href="#icon-target"></use>
                    </svg>
                  </div>
                  <div className="board-info">
                    <div className="board-title">{b.boardName}</div>
                    <div className="board-meta">
                      <span>{updateDateLabel(b)}</span>
                      <span className="visibility-badge">{b.isPublic ? 'Public' : 'Private'}</span>
                    </div>
                    <div className="board-actions">
                      <button
                        className="action-btn primary"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/board/${b.boardId}`);
                        }}
                      >
                        Open
                      </button>
                      <button
                        className={'action-btn favorite-btn' + (b.favorite ? ' active' : '')}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(b.boardId);
                        }}
                      >
                        <svg
                          className={'icon icon-fill-on-active favorite-star' + (b.favorite ? ' active' : '')}
                          aria-hidden="true"
                        >
                          <use href="#icon-star"></use>
                        </svg>
                        <span className="favorite-label">{b.favorite ? 'Favorited' : 'Favorite'}</span>
                      </button>
                      <button
                        className="action-btn archive-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleArchive(b.boardId);
                        }}
                      >
                        <svg className="icon" aria-hidden="true">
                          <use href="#icon-archive"></use>
                        </svg>
                        <span className="archive-label">{b.archived ? 'Unarchive' : 'Archive'}</span>
                      </button>
                      <button
                        className="action-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          shareBoard(b.boardId);
                        }}
                      >
                        <svg className="icon" aria-hidden="true">
                          <use href="#icon-share"></use>
                        </svg>
                        <span>Share</span>
                      </button>
                      <button
                        className="action-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          duplicateBoard(b.boardId);
                        }}
                      >
                        <svg className="icon" aria-hidden="true">
                          <use href="#icon-copy"></use>
                        </svg>
                        <span>Duplicate</span>
                      </button>
                      <button
                        className="action-btn danger"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteBoard(b.boardId);
                        }}
                      >
                        <svg className="icon" aria-hidden="true">
                          <use href="#icon-trash"></use>
                        </svg>
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              <div
                className="board-card"
                style={{
                  border: '2px dashed var(--border)',
                  justifyContent: 'center',
                  alignItems: 'center',
                  minHeight: '240px',
                  display: filter === 'all' ? undefined : 'none',
                }}
                onClick={() => (window.location.href = '/mainscreen?new=1')}
              >
                <div style={{ textAlign: 'center', color: 'var(--gray)' }}>
                  <div style={{ fontSize: '48px', marginBottom: '16px' }}>+</div>
                  <div style={{ fontWeight: 600, marginBottom: '8px' }}>Create New Board</div>
                  <div style={{ fontSize: '14px' }}>Start with a blank canvas</div>
                </div>
              </div>
            </div>
          ) : loaded ? (
            <div className="content-grid">
              <div
                className="board-card"
                style={{
                  border: '2px dashed var(--border)',
                  justifyContent: 'center',
                  alignItems: 'center',
                  minHeight: '240px',
                }}
                onClick={() => (window.location.href = '/mainscreen?new=1')}
              >
                <div style={{ textAlign: 'center', color: 'var(--gray)' }}>
                  <div style={{ fontSize: '48px', marginBottom: '16px' }}>+</div>
                  <div style={{ fontWeight: 600, marginBottom: '8px' }}>Create Your First Board</div>
                  <div style={{ fontSize: '14px' }}>Start with a blank canvas or a template</div>
                </div>
              </div>
              <div
                className="board-card"
                style={{
                  border: '2px dashed var(--border)',
                  justifyContent: 'center',
                  alignItems: 'center',
                  minHeight: '240px',
                }}
                onClick={() => (window.location.href = '/mainscreen?new=1')}
              >
                <div style={{ textAlign: 'center', color: 'var(--gray)' }}>
                  <div style={{ fontSize: '48px', marginBottom: '16px' }}>+</div>
                  <div style={{ fontWeight: 600, marginBottom: '8px' }}>Create New Board</div>
                  <div style={{ fontSize: '14px' }}>Start with a blank canvas</div>
                </div>
              </div>
            </div>
          ) : null}

          <div className="empty-state" style={{ display: 'none' }}>
            <div className="empty-icon">
              <svg className="icon" aria-hidden="true">
                <use href="#icon-folder"></use>
              </svg>
            </div>
            <h3>No boards yet</h3>
            <p>Create your first board to get started with CollaboDraw</p>
            <button className="create-btn" onClick={() => (window.location.href = '/mainscreen?new=1')}>
              Create Board
            </button>
          </div>
        </main>
      </div>
    </>
  );
}
