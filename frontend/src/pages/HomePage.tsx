import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import { fetchAuthMe, initialsOf } from '../lib/api';
import { usePageStyles } from '../lib/usePageStyles';
import { NotificationBell } from '../whiteboard/notificationBell';
import CollaboSocket from '../whiteboard/stompSocket';

function formatTimeLabel(raw?: string | null) {
  if (!raw) return 'Recently created';
  const parsed = Date.parse(raw + 'Z');
  if (Number.isNaN(parsed)) return String(raw);
  return new Date(parsed).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatThymeleafDate(raw?: string | null) {
  if (!raw) return '';
  const parsed = Date.parse(String(raw).endsWith('Z') ? String(raw) : String(raw) + 'Z');
  if (Number.isNaN(parsed)) return String(raw);
  const d = new Date(parsed);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = String(d.getDate()).padStart(2, '0');
  const month = months[d.getMonth()];
  const year = d.getFullYear();
  let hours = d.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${month} ${year}, ${String(hours).padStart(2, '0')}:${mins} ${ampm}`;
}

export default function HomePage() {
  usePageStyles(['home']);
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState<any>(null);
  const [boards, setBoards] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [clock, setClock] = useState('Live status updating...');
  const [modal, setModal] = useState<null | 'new' | 'blank'>(null);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<'blank' | 'template'>('blank');
  const [newTemplate, setNewTemplate] = useState('mindmap');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const queryError = useMemo(() => new URLSearchParams(location.search).get('error'), [location.search]);

  const applyHomeData = useCallback((data: any) => {
    if (!data || !data.success) return;
    if (data.currentUser) setUser(data.currentUser);
    if (Array.isArray(data.whiteboards)) setBoards(data.whiteboards.slice(0, 8));
    if (Array.isArray(data.popularTemplates)) setTemplates(data.popularTemplates.slice(0, 10));
  }, []);

  useEffect(() => {
    document.title = 'CollaboDraw - Home';
    const firstName = (window as any).NotificationBell;
    firstName?.init('homeNotifBtn', 'homeNotifDropdown', 'homeNotifList', 'homeNotifBadge');

    let active = true;
    (async () => {
      try {
        const me = await fetchAuthMe();
        if (!active) return;
        if (!me.authenticated) {
          navigate('/auth', { replace: true });
          return;
        }
        setUser(me.user);
      } catch (_) {
        /* ignore */
      }
    })();

    async function refreshDashboardData() {
      try {
        const res = await fetch('/api/home', { credentials: 'include' });
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        applyHomeData(data);
      } catch (_) {}
    }
    refreshDashboardData();

    const onStorage = (ev: StorageEvent) => {
      if (ev && ev.key === 'collabodraw-boards-updated') refreshDashboardData();
    };
    const onBoardsChanged = () => refreshDashboardData();
    window.addEventListener('storage', onStorage);
    window.addEventListener('boards:changed', onBoardsChanged);

    const clockTimer = setInterval(() => setClock('Live status: ' + new Date().toLocaleString()), 1000);
    setClock('Live status: ' + new Date().toLocaleString());

    let subscribed = false;
    try {
      if ((window as any).CollaboSocket && user?.userId) {
        /* handled below once user is known */
      }
    } catch (_) {}

    return () => {
      active = false;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('boards:changed', onBoardsChanged);
      clearInterval(clockTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!user?.userId) return;
    let cancelled = false;
    try {
      CollaboSocket.connect(() => {
        if (cancelled) return;
        CollaboSocket.subscribeDashboard(user.userId, () => {
          fetch('/api/home', { credentials: 'include' })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
              if (data) applyHomeData(data);
            })
            .catch(() => {});
        });
      });
    } catch (_) {}
    return () => {
      cancelled = true;
    };
  }, [user?.userId, applyHomeData]);

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const isImage = (file.type && file.type.startsWith('image/')) || file.name.toLowerCase().endsWith('.svg');
    const isJson = file.type === 'application/json' || file.name.toLowerCase().endsWith('.json');
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const payload = { name: file.name, kind: isJson ? 'json' : 'image', data: reader.result };
        sessionStorage.setItem('collabodraw-pre-import', JSON.stringify(payload));
      } catch (_) {}
      const base = file.name.replace(/\.[^.]+$/, '') || 'Imported Board';
      navigate(`/mainscreen?import=1&name=${encodeURIComponent(base)}`);
    };
    if (isJson) reader.readAsText(file);
    else reader.readAsDataURL(file);
    e.target.value = '';
  };

  const createNewBoard = async () => {
    const name = newName.trim() || 'Untitled Board';
    const tpl = newType === 'template' ? newTemplate : 'blank';
    try {
      const response = await fetch('/api/boards/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `name=${encodeURIComponent(name)}`,
      });
      const data = await response.json();
      if (data.success && data.id) {
        try {
          localStorage.setItem(
            'collabodraw-boards-updated',
            JSON.stringify({ action: 'created', boardId: data.id, timestamp: Date.now() }),
          );
        } catch (_) {}
        setModal(null);
        setNewName('');
        const qs = new URLSearchParams();
        qs.set('board', String(data.id));
        if (tpl !== 'blank') {
          qs.set('template', tpl);
          qs.set('seedTemplate', '1');
        }
        navigate(`/mainscreen?${qs.toString()}`);
      } else {
        alert('Failed to create board: ' + (data.message || 'Unknown error'));
      }
    } catch (error) {
      console.error('Error creating board:', error);
      alert('Failed to create board. Please try again.');
    }
  };

  const openBlankBoard = () => {
    const name = newName.trim() || 'Untitled Board';
    setModal(null);
    setNewName('');
    navigate(`/mainscreen?new=1&name=${encodeURIComponent(name)}`);
  };

  const joinSession = () => {
    const sessionCode = prompt('Enter collaboration session code:');
    if (sessionCode && sessionCode.trim()) {
      navigate('/mainscreen?session=' + encodeURIComponent(sessionCode.trim()));
    }
  };

  return (
    <>
      <Sidebar active="home" />
      <div className="main-content" role="main">
        {/* Header */}
        <header className="header">
          <div className="header-left">
            <h1 className="page-title">Dashboard</h1>
          </div>
          <div className="search-bar">
            <span className="search-icon">
              <svg viewBox="0 0 24 24" width="16" height="16">
                <path
                  fill="currentColor"
                  d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"
                />
              </svg>
            </span>
            <input
              type="text"
              className="search-input"
              placeholder="Search boards, templates, or teammates..."
              onKeyPress={(e) => {
                if (e.key === 'Enter') {
                  const query = (e.target as HTMLInputElement).value.trim();
                  if (query) navigate('/my-content?search=' + encodeURIComponent(query));
                }
              }}
            />
          </div>
          <div className="header-right">
            <button className="notification-btn" id="homeNotifBtn" style={{ position: 'relative' }}>
              <svg className="icon" style={{ width: '18px', height: '18px' }} aria-hidden="true">
                <use href="#icon-bell"></use>
              </svg>
              <span
                id="homeNotifBadge"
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
              id="homeNotifDropdown"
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
              <div id="homeNotifList"></div>
            </div>
            <div className="avatar" onClick={() => (window.location.href = '/settings')}>
              {user ? initialsOf(user.username) : 'JD'}
            </div>
          </div>
        </header>

        {queryError && (
          <div
            className="alert alert-danger"
            style={{
              background: '#f8d7da',
              color: '#721c24',
              padding: '10px 16px',
              borderRadius: '5px',
              margin: '16px 32px 0',
              border: '1px solid #f5c6cb',
            }}
          >
            <span>{queryError}</span>
          </div>
        )}

        {/* Dashboard Content */}
        <main className="dashboard-content">
          {/* Welcome Section */}
          <div className="welcome-section">
            <div className="welcome-text">
              <h1>Welcome back, {user?.username || 'User'}!</h1>
              <p>Ready to create something amazing today?</p>
              <p id="dashboardLiveClock" style={{ marginTop: '8px', fontSize: '13px', color: '#0e7e58', fontWeight: 600 }}>
                {clock}
              </p>
            </div>
            <a
              href="#"
              className="new-board-btn"
              onClick={(e) => {
                e.preventDefault();
                setModal('new');
              }}
            >
              <span>+</span>
              New Board
            </a>
          </div>

          {/* Quick Actions */}
          <div className="quick-actions">
            <div
              className="action-card"
              onClick={(e) => {
                e.preventDefault();
                setModal('blank');
              }}
            >
              <div className="action-icon">
                <svg viewBox="0 0 24 24" width="20" height="20">
                  <path
                    fill="currentColor"
                    d="M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0L19.2 12l-4.6-4.6L16 6l6 6-6 6-1.4-1.4z"
                  />
                </svg>
              </div>
              <div className="action-title">Blank Board</div>
              <div className="action-description">Start with a clean canvas</div>
            </div>
            <div className="action-card" onClick={() => navigate('/templates')}>
              <div className="action-icon">
                <svg className="icon" aria-hidden="true">
                  <use href="#icon-bar-chart"></use>
                </svg>
              </div>
              <div className="action-title">From Template</div>
              <div className="action-description">Choose from pre-made layouts</div>
            </div>
            <div className="action-card" onClick={() => fileInputRef.current?.click()}>
              <div className="action-icon">
                <svg className="icon" aria-hidden="true">
                  <use href="#icon-folder"></use>
                </svg>
              </div>
              <div className="action-title">Import File</div>
              <div className="action-description">Upload existing documents</div>
            </div>
            <div className="action-card" onClick={joinSession}>
              <div className="action-icon">
                <svg viewBox="0 0 24 24" width="20" height="20">
                  <path
                    fill="currentColor"
                    d="M16 4c0-1.11.89-2 2-2s2 .89 2 2-.89 2-2 2-2-.89-2-2zM4 18v-4h3v4h2v-4h2v4h2v-5c0-2.21-1.79-4-4-4H5c-2.21 0-4 1.79-4 4v5h3zm0-6c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm7-4c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z"
                  />
                </svg>
              </div>
              <div className="action-title">Join Session</div>
              <div className="action-description">Enter collaboration code</div>
            </div>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            id="homeImportInput"
            accept="image/*,application/json,.json,.svg"
            style={{ display: 'none' }}
            onChange={handleImport}
          />

          {/* Recent Boards */}
          <section>
            <div className="section-header">
              <h2 className="section-title">Recent Boards</h2>
              <a href="/my-content" className="view-all-btn">
                View All →
              </a>
            </div>
            {boards.length > 0 ? (
              <div className="boards-grid" id="homeBoardsGrid">
                {boards.map((board) => (
                  <div className="board-card" key={board.boardId} onClick={() => navigate(`/board/${board.boardId}`)}>
                    <div className="board-preview">
                      <svg className="icon" aria-hidden="true">
                        <use href="#icon-target"></use>
                      </svg>
                    </div>
                    <div className="board-info">
                      <div className="board-title">{board.boardName || 'Untitled Board'}</div>
                      <div className="board-meta">
                        <span>
                          Updated:{' '}
                          <span>{formatThymeleafDate(board.lastModified || board.createdAt)}</span>
                        </span>
                        <div className="board-collaborators">
                          <div className="collaborator-avatar"></div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="boards-grid" id="homeBoardsFallback">
                <div className="board-card" onClick={() => navigate('/board/1')}>
                  <div className="board-preview">
                    <svg className="icon" aria-hidden="true">
                      <use href="#icon-target"></use>
                    </svg>
                  </div>
                  <div className="board-info">
                    <div className="board-title">Product Strategy Meeting</div>
                    <div className="board-meta">
                      <span>2 hours ago</span>
                      <div className="board-collaborators">
                        <div className="collaborator-avatar"></div>
                        <div className="collaborator-avatar"></div>
                        <div className="collaborator-avatar"></div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Popular Templates */}
          <section>
            <div className="section-header">
              <h2 className="section-title">Popular Templates</h2>
              <a href="/templates" className="view-all-btn">
                View All →
              </a>
            </div>
            {templates.length > 0 ? (
              <div className="templates-grid" id="homeTemplatesGrid">
                {templates.map((t) => {
                  const icon = /^[a-z-]+$/.test(t.icon || '') ? t.icon : 'file-text';
                  return (
                    <div
                      className="template-card"
                      key={t.templateKey}
                      onClick={() => navigate(`/templates/use/${encodeURIComponent(t.templateKey)}`)}
                    >
                      <div className="template-icon">
                        <svg className="icon" aria-hidden="true">
                          <use href={`#icon-${icon}`}></use>
                        </svg>
                      </div>
                      <div className="template-title">{t.name || 'Template'}</div>
                      <div className="template-description">{t.description || 'Start quickly with a reusable layout'}</div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="templates-grid" id="homeTemplatesFallback">
                <div className="template-card" onClick={() => navigate('/templates/use/mindmap')}>
                  <div className="template-icon">
                    <svg className="icon" aria-hidden="true">
                      <use href="#icon-zap"></use>
                    </svg>
                  </div>
                  <div className="template-title">Mind Map</div>
                  <div className="template-description">Organize ideas and concepts visually</div>
                </div>
              </div>
            )}
          </section>
        </main>
      </div>

      {modal === 'blank' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setModal(null);
          }}
        >
          <div
            style={{
              background: 'var(--white,#fff)',
              color: 'var(--text-dark,#1f2937)',
              borderRadius: '16px',
              boxShadow: '0 20px 60px rgba(0,0,0,.35)',
              width: '92%',
              maxWidth: '420px',
              padding: '20px 20px 16px',
            }}
          >
            <h2 style={{ margin: '0 0 12px', color: 'inherit' }}>New blank board</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <label style={{ fontSize: '14px', color: 'var(--gray,#374151)' }}>
                Board Name
                <input
                  id="bb-name"
                  type="text"
                  placeholder="e.g. Ideas"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  style={{
                    marginTop: '6px',
                    width: '100%',
                    padding: '10px 12px',
                    border: '1px solid var(--border,#e5e7eb)',
                    borderRadius: '10px',
                    fontSize: '14px',
                    background: 'var(--light-gray,#fff)',
                    color: 'inherit',
                  }}
                />
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
              <button
                id="bb-cancel"
                onClick={() => {
                  setModal(null);
                  setNewName('');
                }}
                style={{
                  background: 'var(--light-gray,#e5e7eb)',
                  color: 'inherit',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '10px 14px',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                id="bb-create"
                onClick={openBlankBoard}
                style={{
                  background: '#20b97c',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '10px 14px',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === 'new' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setModal(null);
          }}
        >
          <div
            style={{
              background: 'var(--white,#fff)',
              color: 'var(--text-dark,#1f2937)',
              borderRadius: '16px',
              boxShadow: '0 20px 60px rgba(0,0,0,.35)',
              width: '92%',
              maxWidth: '520px',
              padding: '20px 20px 16px',
            }}
          >
            <h2 style={{ margin: '0 0 12px', color: 'inherit' }}>Create new board</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <label style={{ fontSize: '14px', color: 'var(--gray,#374151)' }}>
                Board Name
                <input
                  id="nb-name"
                  type="text"
                  placeholder="e.g. Sprint Planning"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  style={{
                    marginTop: '6px',
                    width: '100%',
                    padding: '10px 12px',
                    border: '1px solid var(--border,#e5e7eb)',
                    borderRadius: '10px',
                    fontSize: '14px',
                    background: 'var(--light-gray,#fff)',
                    color: 'inherit',
                  }}
                />
              </label>
              <div style={{ fontSize: '14px', color: 'var(--gray,#374151)' }}>Type</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <label
                  style={{
                    border: '1px solid var(--border,#e5e7eb)',
                    borderRadius: '10px',
                    padding: '10px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    cursor: 'pointer',
                    color: 'inherit',
                  }}
                >
                  <input
                    type="radio"
                    name="nb-type"
                    value="blank"
                    checked={newType === 'blank'}
                    onChange={() => setNewType('blank')}
                  />{' '}
                  Blank
                </label>
                <label
                  style={{
                    border: '1px solid var(--border,#e5e7eb)',
                    borderRadius: '10px',
                    padding: '10px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    cursor: 'pointer',
                    color: 'inherit',
                  }}
                >
                  <input
                    type="radio"
                    name="nb-type"
                    value="template"
                    checked={newType === 'template'}
                    onChange={() => setNewType('template')}
                  />{' '}
                  From template
                </label>
              </div>
              {newType === 'template' && (
                <div id="nb-template-row">
                  <label style={{ fontSize: '14px', color: 'var(--gray,#374151)' }}>
                    Template
                    <select
                      id="nb-template"
                      value={newTemplate}
                      onChange={(e) => setNewTemplate(e.target.value)}
                      style={{
                        marginTop: '6px',
                        width: '100%',
                        padding: '10px 12px',
                        border: '1px solid var(--border,#e5e7eb)',
                        borderRadius: '10px',
                        fontSize: '14px',
                        background: 'var(--light-gray,#fff)',
                        color: 'inherit',
                      }}
                    >
                      <option value="mindmap">Mind Map</option>
                      <option value="kanban">Kanban Board</option>
                      <option value="flowchart">Flowchart</option>
                    </select>
                  </label>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
              <button
                id="nb-cancel"
                onClick={() => {
                  setModal(null);
                  setNewName('');
                }}
                style={{
                  background: 'var(--light-gray,#e5e7eb)',
                  color: 'inherit',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '10px 14px',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                id="nb-create"
                onClick={createNewBoard}
                style={{
                  background: '#20b97c',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '10px 14px',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
