import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import { applyTheme, fetchAuthMe, initialsOf } from '../lib/api';
import { usePageStyles } from '../lib/usePageStyles';
import { NotificationBell } from '../whiteboard/notificationBell';
import CollaboSocket from '../whiteboard/stompSocket';

function escapeHtml(value: unknown) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRelativeTime(raw: any) {
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return String(raw);
  const sec = Math.max(1, Math.floor((Date.now() - ms) / 1000));
  if (sec < 60) return sec + 's ago';
  const min = Math.floor(sec / 60);
  if (min < 60) return min + 'm ago';
  const hr = Math.floor(min / 60);
  if (hr < 24) return hr + 'h ago';
  return Math.floor(hr / 24) + 'd ago';
}

export default function SettingsPage() {
  usePageStyles(['settings']);
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [section, setSection] = useState('profile');
  const [profile, setProfile] = useState({ username: '', displayName: '', email: '', description: '', bio: '' });
  const [advanced, setAdvanced] = useState({
    theme: 'system',
    language: 'en',
    timezone: 'UTC',
    twoFactorEnabled: false,
  });
  const [notifPrefs, setNotifPrefs] = useState({
    emailNotifications: false,
    pushNotifications: false,
    boardUpdates: false,
    mentions: false,
    marketingEmails: false,
  });
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [inviteForm, setInviteForm] = useState({ email: '', username: '', role: 'member' });
  const csvImportRef = useRef<HTMLInputElement | null>(null);
  const csvBtnRef = useRef<HTMLButtonElement | null>(null);
  const collabRefs = useRef({ boardInput: null as HTMLInputElement | null, participants: null as HTMLDivElement | null, summary: null as HTMLDivElement | null });

  const applyPayload = useCallback((payload: any) => {
    if (!payload || !payload.success) return;
    setData(payload);
    const profileData = payload.profile || {};
    const cu = payload.currentUser || {};
    setProfile({
      username: profileData.username || cu.username || '',
      displayName: profileData.displayName || cu.username || '',
      email: profileData.email || cu.email || '',
      description: profileData.description || '',
      bio: profileData.bio || '',
    });
    const prefs = payload.userSettings || {};
    setAdvanced({
      theme: prefs.theme || 'system',
      language: prefs.language || 'en',
      timezone: prefs.timezone || 'UTC',
      twoFactorEnabled: !!prefs.twoFactorEnabled,
    });
    setNotifPrefs({
      emailNotifications: !!prefs.emailNotifications,
      pushNotifications: !!prefs.pushNotifications,
      boardUpdates: !!prefs.boardUpdates,
      mentions: !!prefs.mentions,
      marketingEmails: !!prefs.marketingEmails,
    });
    if (payload.pageTheme) applyTheme(payload.pageTheme);
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/settings', { credentials: 'include' });
      if (!res.ok) return;
      applyPayload(await res.json());
    } catch (_) {}
  }, [applyPayload]);

  useEffect(() => {
    document.title = 'CollaboDraw - Settings';
    NotificationBell.init('settingsNotifBtn', 'settingsNotifDropdown', 'settingsNotifList', 'settingsNotifBadge');
    let active = true;
    (async () => {
      try {
        const me = await fetchAuthMe();
        if (!active) return;
        if (!me.authenticated) {
          navigate('/auth', { replace: true });
          return;
        }
      } catch (_) {}
      await refreshSettings();
    })();

    // Avatar upload
    const avatarEl = document.getElementById('profileAvatar');
    const onAvatarClick = () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = (e: any) => {
        const file = e.target.files[0];
        if (!file) return;
        if (!file.type.startsWith('image/')) {
          alert('Please choose an image file.');
          return;
        }
        const reader = new FileReader();
        reader.onload = (ev: any) => {
          const img = new Image();
          img.onload = async () => {
            const size = 200;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d')!;
            const scale = Math.max(size / img.width, size / img.height);
            const dw = img.width * scale;
            const dh = img.height * scale;
            ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
            try {
              const res = await fetch('/api/settings/avatar', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ dataUrl }),
              });
              const resData = await res.json();
              if (!res.ok || !resData.success) {
                alert(resData.message || 'Failed to update profile picture');
                return;
              }
              const avatarHost = document.getElementById('profileAvatar');
              let imgEl = document.getElementById('profileAvatarImg') as HTMLImageElement | null;
              const initialsEl = document.getElementById('profileAvatarInitials');
              if (initialsEl) initialsEl.style.display = 'none';
              if (!imgEl && avatarHost) {
                imgEl = document.createElement('img');
                imgEl.id = 'profileAvatarImg';
                imgEl.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover;';
                imgEl.alt = 'Profile picture';
                avatarHost.insertBefore(imgEl, avatarHost.firstChild);
              }
              if (imgEl) imgEl.src = resData.avatarData;
            } catch (err) {
              console.error('Failed to upload avatar:', err);
              alert('Failed to update profile picture. Please try again.');
            }
          };
          img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
      };
      input.click();
    };
    avatarEl?.addEventListener('click', onAvatarClick);

    // Collaboration via WebSockets (STOMP)
    const boardInput = document.getElementById('collabBoardId') as HTMLInputElement | null;
    const btnJoin = document.getElementById('btnJoin');
    const btnLeave = document.getElementById('btnLeave');
    const btnCursor = document.getElementById('btnCursor');
    const btnInviteBoard = document.getElementById('btnInviteBoard');
    const participantsDiv = document.getElementById('participants') as HTMLDivElement | null;
    collabRefs.current = { boardInput, participants: participantsDiv, summary: document.getElementById('collabSummary') as HTMLDivElement | null };

    let subs: any = { participants: null, cursors: null };
    let activeBoardId: any = null;
    let summaryInterval: any = null;

    const normalizeBoardId = (raw: any) => {
      if (raw == null) return null;
      const text = String(raw).trim();
      if (!text) return null;
      const stripped = text.toLowerCase().startsWith('board-') ? text.slice(6) : text;
      const n = Number.parseInt(stripped, 10);
      return Number.isFinite(n) && n > 0 ? n : null;
    };

    const resolveBoardIdFromInput = async (rawInput: any) => {
      const normalized = normalizeBoardId(rawInput);
      if (normalized) return normalized;
      const code = (rawInput || '').trim();
      if (!code) return null;
      const res = await fetch('/api/boards/session', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      if (!res.ok) {
        let msg = 'Failed to resolve session code';
        try {
          const err = await res.json();
          if (err && err.message) msg = err.message;
        } catch (_) {}
        throw new Error(msg);
      }
      const resData = await res.json();
      return normalizeBoardId(resData && resData.id ? resData.id : null);
    };

    const refreshCollabSummary = async (boardId: any) => {
      const host = collabRefs.current.summary;
      if (!host || !boardId) return;
      try {
        const res = await fetch(`/api/settings/collaboration/${boardId}`, { credentials: 'include' });
        const summaryData = await res.json();
        if (!res.ok || !summaryData || !summaryData.success) {
          host.textContent = summaryData && summaryData.message ? summaryData.message : 'Unable to fetch live summary.';
          return;
        }
        const last = summaryData.lastModified ? formatRelativeTime(summaryData.lastModified) : 'No updates yet';
        host.innerHTML = `
          <div><strong>Board:</strong> ${escapeHtml(summaryData.boardName || String(boardId))}</div>
          <div><strong>Active Connections:</strong> ${Number(summaryData.activeConnections) || 0}</div>
          <div><strong>Activity (24h):</strong> ${Number(summaryData.activity24h) || 0} events</div>
          <div><strong>Latest:</strong> ${escapeHtml(summaryData.latestActivity || 'No recent activity')}</div>
          <div><strong>Last Modified:</strong> ${escapeHtml(last)}</div>
        `;
      } catch (_) {
        host.textContent = 'Unable to fetch live summary.';
      }
    };

    const onJoin = async () => {
      if (!(window as any).CollaboSocket) {
        alert('Realtime client is not loaded. Please refresh and try again.');
        return;
      }
      const raw = boardInput?.value;
      if (!raw || !raw.trim()) {
        alert('Enter a session code or board ID');
        return;
      }
      let boardId;
      try {
        boardId = await resolveBoardIdFromInput(raw);
      } catch (e: any) {
        alert(e && e.message ? e.message : 'Failed to resolve board/session');
        return;
      }
      if (!boardId) {
        alert('Invalid room code or board ID');
        return;
      }
      activeBoardId = boardId;
      if (boardInput) boardInput.value = String(boardId);
      CollaboSocket.connect(() => {
        subs.participants = CollaboSocket.subscribeParticipants(boardId, (items: any[]) => {
          if (!participantsDiv) return;
          if (!Array.isArray(items) || items.length === 0) {
            participantsDiv.textContent = 'No participants yet.';
          } else {
            participantsDiv.innerHTML = items
              .map(
                (p) =>
                  `<span style='display:inline-block; padding:4px 8px; border:1px solid var(--border); border-radius:12px; margin:2px;'>${escapeHtml(p.username)}</span>`,
              )
              .join('');
          }
        });
        subs.cursors = CollaboSocket.subscribeCursors(boardId, () => {});
        CollaboSocket.joinBoard(boardId);
        CollaboSocket.startHeartbeat(boardId, 15000);
        refreshCollabSummary(boardId);
        if (summaryInterval) clearInterval(summaryInterval);
        summaryInterval = setInterval(() => refreshCollabSummary(boardId), 15000);
      });
    };

    const onLeave = async () => {
      const boardId = activeBoardId || normalizeBoardId(boardInput?.value);
      if (!boardId) {
        alert('Enter a board ID');
        return;
      }
      CollaboSocket.leaveBoard(boardId);
      if (subs.participants) {
        subs.participants.unsubscribe();
        subs.participants = null;
      }
      if (subs.cursors) {
        subs.cursors.unsubscribe();
        subs.cursors = null;
      }
      CollaboSocket.disconnect();
      activeBoardId = null;
      if (summaryInterval) {
        clearInterval(summaryInterval);
        summaryInterval = null;
      }
      if (participantsDiv) participantsDiv.textContent = 'No participants yet.';
      const sum = collabRefs.current.summary;
      if (sum) sum.textContent = 'Join a board to view live stats.';
    };

    const onCursor = async () => {
      const boardId = activeBoardId || normalizeBoardId(boardInput?.value);
      const x = (document.getElementById('cursorX') as HTMLInputElement | null)?.value || 0;
      const y = (document.getElementById('cursorY') as HTMLInputElement | null)?.value || 0;
      if (!boardId) {
        alert('Enter a board ID');
        return;
      }
      CollaboSocket.updateCursor(boardId, x, y);
    };

    const onInviteBoard = async () => {
      const boardId = activeBoardId || normalizeBoardId(boardInput?.value);
      if (!boardId) {
        alert('Join or enter a valid board first');
        return;
      }
      const username = ((document.getElementById('inviteUsername') as HTMLInputElement | null)?.value || '').trim();
      const email = ((document.getElementById('inviteEmail') as HTMLInputElement | null)?.value || '').trim();
      const role = ((document.getElementById('inviteRole') as HTMLSelectElement | null)?.value || 'viewer').trim();
      if (!username && !email) {
        alert('Enter username or email for invite');
        return;
      }
      try {
        const body = new URLSearchParams();
        body.set('boardId', String(boardId));
        if (username) body.set('username', username);
        if (email) body.set('email', email);
        body.set('role', role);
        const res = await fetch('/api/shared/invite', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        });
        const inviteData = await res.json();
        if (!res.ok || !inviteData.success) {
          alert(inviteData.message || 'Failed to send invite');
          return;
        }
        alert('Invite sent successfully');
        const iu = document.getElementById('inviteUsername') as HTMLInputElement | null;
        const ie = document.getElementById('inviteEmail') as HTMLInputElement | null;
        if (iu) iu.value = '';
        if (ie) ie.value = '';
      } catch (_) {
        alert('Failed to send invite');
      }
    };

    btnJoin?.addEventListener('click', onJoin);
    btnLeave?.addEventListener('click', onLeave);
    btnCursor?.addEventListener('click', onCursor);
    btnInviteBoard?.addEventListener('click', onInviteBoard);

    return () => {
      active = false;
      avatarEl?.removeEventListener('click', onAvatarClick);
      btnJoin?.removeEventListener('click', onJoin);
      btnLeave?.removeEventListener('click', onLeave);
      btnCursor?.removeEventListener('click', onCursor);
      btnInviteBoard?.removeEventListener('click', onInviteBoard);
      if (summaryInterval) clearInterval(summaryInterval);
    };
  }, []);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessMessage('');
    setErrorMessage('');
    try {
      const res = await fetch('/api/settings/profile', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile),
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) {
        setErrorMessage(payload.message || 'Error updating profile');
        return;
      }
      applyPayload(payload);
      setSuccessMessage(payload.message || 'Profile updated successfully!');
    } catch (_) {
      setErrorMessage('Error updating profile');
    }
  };

  const saveAdvanced = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessMessage('');
    setErrorMessage('');
    try {
      const res = await fetch('/api/settings/advanced', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(advanced),
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) {
        setErrorMessage(payload.message || 'Error updating advanced settings');
        return;
      }
      applyPayload(payload);
      setSuccessMessage(payload.message || 'Advanced settings updated');
    } catch (_) {
      setErrorMessage('Error updating advanced settings');
    }
  };

  const savePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessMessage('');
    setErrorMessage('');
    try {
      const res = await fetch('/api/settings/preferences', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(notifPrefs),
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) {
        setErrorMessage(payload.message || 'Error updating preferences');
        return;
      }
      applyPayload(payload);
      setSuccessMessage(payload.message || 'Preferences updated');
    } catch (_) {
      setErrorMessage('Error updating preferences');
    }
  };

  const markNotificationRead = async (id: any) => {
    try {
      await fetch(`/api/settings/notifications/${id}/read`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      refreshSettings();
    } catch (_) {}
  };

  const submitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/settings/team/invite', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inviteForm),
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) {
        alert(payload.message || 'Failed to invite member');
        return;
      }
      alert(payload.message || 'Invite sent');
      setInviteForm({ email: '', username: '', role: 'member' });
      refreshSettings();
    } catch (_) {
      alert('Failed to invite member');
    }
  };

  const removeMember = async (userId: any) => {
    try {
      const res = await fetch(`/api/settings/team/${userId}/remove`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) {
        alert(payload.message || 'Failed to remove member');
        return;
      }
      refreshSettings();
    } catch (_) {
      alert('Failed to remove member');
    }
  };

  const importCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const text = await file.text();
    const validRoles = ['member', 'admin', 'viewer'];
    const rows = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line) => {
        const parts = line.split(',').map((p) => p.trim());
        return {
          email: parts[0],
          role: validRoles.includes((parts[1] || '').toLowerCase()) ? parts[1].toLowerCase() : 'member',
        };
      })
      .filter((row) => row.email && row.email.includes('@') && row.email.toLowerCase() !== 'email');
    if (!rows.length) {
      alert('No valid email addresses found in that file.');
      e.target.value = '';
      return;
    }
    const btn = csvBtnRef.current;
    if (btn) {
      btn.disabled = true;
      btn.textContent = `Importing 0/${rows.length}...`;
    }
    let succeeded = 0;
    for (let i = 0; i < rows.length; i++) {
      try {
        const res = await fetch('/api/settings/team/invite', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: rows[i].email, role: rows[i].role }),
        });
        if (res.ok) succeeded++;
      } catch (_) {}
      if (btn) btn.textContent = `Importing ${i + 1}/${rows.length}...`;
    }
    e.target.value = '';
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Import from CSV';
    }
    alert(
      `Imported ${succeeded} of ${rows.length} team invites.` +
        (succeeded < rows.length ? ' Some rows failed - check the emails/usernames and try again.' : ''),
    );
    if (succeeded > 0) refreshSettings();
  };

  const logout = async () => {
    try {
      const res = await fetch('/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      const payload = await res.json().catch(() => null);
      if (res.ok) {
        navigate('/auth', { replace: true });
        return;
      }
      if (payload && payload.redirect) window.location.href = payload.redirect;
      else navigate('/auth', { replace: true });
    } catch (_) {
      navigate('/auth', { replace: true });
    }
  };

  const cu = data?.currentUser || {};
  const prefs = data?.userSettings || {};
  const teamMembers: any[] = data?.teamMembers || [];
  const notifications: any[] = data?.notifications || [];
  const currentInitials = cu.initials || initialsOf(cu.username || profile.username);

  return (
    <>
      <Sidebar active="settings" />
      <div className="main-content" role="main">
        <header className="header">
          <div className="header-left">
            <h1 className="page-title">Settings</h1>
          </div>
          <div className="header-right">
            <button className="notification-btn" id="settingsNotifBtn" style={{ position: 'relative' }}>
              <svg className="icon" style={{ width: '18px', height: '18px' }} aria-hidden="true">
                <use href="#icon-bell"></use>
              </svg>
              <span
                id="settingsNotifBadge"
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
              id="settingsNotifDropdown"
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
              <div id="settingsNotifList"></div>
            </div>
            <div className="avatar">{currentInitials}</div>
          </div>
        </header>

        <main className="settings-content">
          <nav className="breadcrumb">
            <a href="/home">Home</a>
            <span>›</span>
            <span>Settings</span>
          </nav>

          <div className="settings-grid">
            <div className="settings-sidebar">
              <ul className="settings-nav">
                {[
                  ['profile', 'Profile', 'user'],
                  ['account', 'Advanced Settings', 'settings'],
                  ['notifications', 'Notifications', 'bell'],
                  ['team', 'Team Management', 'users'],
                  ['collab', 'Collaboration', 'users'],
                ].map(([id, label, icon]) => (
                  <li key={id}>
                    <a
                      href={`#${id}`}
                      className={section === id ? 'active' : undefined}
                      onClick={(e) => {
                        e.preventDefault();
                        setSection(id);
                      }}
                    >
                      <span className="settings-nav-icon">
                        <svg className="icon" aria-hidden="true">
                          <use href={`#icon-${icon}`}></use>
                        </svg>
                      </span>
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div className="settings-sections">
              {/* Profile Section */}
              <section className="settings-section" id="profile" style={{ display: section === 'profile' ? undefined : 'none' }}>
                <h2 className="section-title">Profile</h2>
                <p className="section-description">Manage your personal information and preferences</p>

                {successMessage && <div className="alert alert-success">{successMessage}</div>}
                {errorMessage && <div className="alert alert-error">{errorMessage}</div>}

                <div className="profile-header">
                  <div className="profile-avatar" id="profileAvatar">
                    {prefs.avatarData && (
                      <img
                        id="profileAvatarImg"
                        src={prefs.avatarData}
                        style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }}
                        alt="Profile picture"
                      />
                    )}
                    <span id="profileAvatarInitials" style={prefs.avatarData ? { display: 'none' } : undefined}>
                      {currentInitials}
                    </span>
                    <div className="avatar-overlay">Change</div>
                  </div>
                  <div className="profile-info">
                    <h2>{cu.username || 'John Doe'}</h2>
                    <p>{cu.email || 'UX Designer'}</p>
                  </div>
                </div>

                <form onSubmit={saveProfile}>
                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Username</label>
                      <input
                        type="text"
                        className="form-input"
                        name="username"
                        value={profile.username}
                        onChange={(e) => setProfile({ ...profile, username: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Display Name</label>
                      <input
                        type="text"
                        className="form-input"
                        name="displayName"
                        value={profile.displayName}
                        onChange={(e) => setProfile({ ...profile, displayName: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label">Email Address</label>
                    <input
                      type="email"
                      className="form-input"
                      name="email"
                      value={profile.email}
                      onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Description</label>
                    <input
                      type="text"
                      className="form-input"
                      name="description"
                      value={profile.description}
                      onChange={(e) => setProfile({ ...profile, description: e.target.value })}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Bio</label>
                    <textarea
                      className="form-textarea"
                      name="bio"
                      placeholder={cu.username || 'Tell us about yourself...'}
                      value={profile.bio}
                      onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
                    ></textarea>
                  </div>
                  <div className="btn-group">
                    <button type="submit" className="btn btn-primary">
                      Save Changes
                    </button>
                    <button
                      type="reset"
                      className="btn btn-secondary"
                      onClick={() =>
                        setProfile({
                          username: data?.profile?.username || cu.username || '',
                          displayName: data?.profile?.displayName || cu.username || '',
                          email: data?.profile?.email || cu.email || '',
                          description: data?.profile?.description || '',
                          bio: data?.profile?.bio || '',
                        })
                      }
                    >
                      Cancel
                    </button>
                    <button type="button" className="btn btn-danger" onClick={logout}>
                      Sign Out
                    </button>
                  </div>
                </form>
              </section>

              {/* Account Security Section */}
              <section className="settings-section" id="account" style={{ display: section === 'account' ? 'block' : 'none' }}>
                <h2 className="section-title">Advanced Settings</h2>
                <p className="section-description">Control workspace behavior, locale, and security defaults.</p>
                <form onSubmit={saveAdvanced}>
                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Theme</label>
                      <select
                        className="form-input"
                        name="theme"
                        value={advanced.theme}
                        onChange={(e) => setAdvanced({ ...advanced, theme: e.target.value })}
                      >
                        <option value="system">System</option>
                        <option value="light">Light</option>
                        <option value="dark">Dark</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Language</label>
                      <select
                        className="form-input"
                        name="language"
                        value={advanced.language}
                        onChange={(e) => setAdvanced({ ...advanced, language: e.target.value })}
                      >
                        <option value="en">English</option>
                      </select>
                      <small style={{ color: 'var(--gray)' }}>More languages coming soon.</small>
                    </div>
                  </div>
                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Timezone</label>
                      <select
                        className="form-input"
                        name="timezone"
                        value={advanced.timezone}
                        onChange={(e) => setAdvanced({ ...advanced, timezone: e.target.value })}
                      >
                        <option value="UTC">UTC</option>
                        <option value="Asia/Kolkata">Asia/Kolkata</option>
                        <option value="Europe/London">Europe/London</option>
                        <option value="America/New_York">America/New_York</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Two-Factor Authentication</label>
                      <label className="toggle-switch" style={{ marginTop: '10px', display: 'inline-block' }}>
                        <input
                          type="checkbox"
                          name="twoFactorEnabled"
                          checked={advanced.twoFactorEnabled}
                          onChange={(e) => setAdvanced({ ...advanced, twoFactorEnabled: e.target.checked })}
                        />
                        <span className="toggle-slider"></span>
                      </label>
                    </div>
                  </div>
                  <button type="submit" className="btn btn-primary">
                    Save advanced settings
                  </button>
                </form>
              </section>

              {/* Notifications Section */}
              <section className="settings-section" id="notifications" style={{ display: section === 'notifications' ? 'block' : 'none' }}>
                <h2 className="section-title">Notifications</h2>
                <p className="section-description">Control what updates you receive and review recent notifications</p>
                <form onSubmit={savePreferences}>
                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Email Notifications</label>
                      <label className="toggle-switch">
                        <input
                          type="checkbox"
                          name="emailNotifications"
                          checked={notifPrefs.emailNotifications}
                          onChange={(e) => setNotifPrefs({ ...notifPrefs, emailNotifications: e.target.checked })}
                        />
                        <span className="toggle-slider"></span>
                      </label>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Push Notifications</label>
                      <label className="toggle-switch">
                        <input
                          type="checkbox"
                          name="pushNotifications"
                          checked={notifPrefs.pushNotifications}
                          onChange={(e) => setNotifPrefs({ ...notifPrefs, pushNotifications: e.target.checked })}
                        />
                        <span className="toggle-slider"></span>
                      </label>
                    </div>
                  </div>
                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Board Updates</label>
                      <label className="toggle-switch">
                        <input
                          type="checkbox"
                          name="boardUpdates"
                          checked={notifPrefs.boardUpdates}
                          onChange={(e) => setNotifPrefs({ ...notifPrefs, boardUpdates: e.target.checked })}
                        />
                        <span className="toggle-slider"></span>
                      </label>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Mentions</label>
                      <label className="toggle-switch">
                        <input
                          type="checkbox"
                          name="mentions"
                          checked={notifPrefs.mentions}
                          onChange={(e) => setNotifPrefs({ ...notifPrefs, mentions: e.target.checked })}
                        />
                        <span className="toggle-slider"></span>
                      </label>
                    </div>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Marketing Emails</label>
                    <label className="toggle-switch">
                      <input
                        type="checkbox"
                        name="marketingEmails"
                        checked={notifPrefs.marketingEmails}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, marketingEmails: e.target.checked })}
                      />
                      <span className="toggle-slider"></span>
                    </label>
                  </div>
                  <button type="submit" className="btn btn-primary">
                    Save notification preferences
                  </button>
                </form>

                <div style={{ marginTop: '24px' }}>
                  <h3 style={{ margin: '0 0 8px' }}>Recent</h3>
                  {notifications.length > 0 ? (
                    <div>
                      {notifications.map((n) => (
                        <div className="security-item" key={n.id}>
                          <div className="security-info">
                            <h3>{n.title}</h3>
                            <p>{n.message}</p>
                          </div>
                          <div className="btn-group">
                            {n.linkUrl && (
                              <a className="btn btn-secondary btn-small" href={n.linkUrl}>
                                Open
                              </a>
                            )}
                            <button
                              className="btn btn-primary btn-small"
                              disabled={!!n.read}
                              onClick={() => markNotificationRead(n.id)}
                            >
                              {n.read ? 'Read' : 'Mark as read'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="alert">No notifications yet.</div>
                  )}
                </div>
              </section>

              {/* Team Management Section */}
              <section className="settings-section" id="team" style={{ display: section === 'team' ? 'block' : 'none' }}>
                <h2 className="section-title">Team Management</h2>
                <p className="section-description">Manage team members and collaboration settings</p>

                <div className="btn-group" style={{ marginBottom: '24px', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <form onSubmit={submitInvite} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      className="form-input"
                      type="email"
                      name="email"
                      placeholder="member@email.com"
                      style={{ width: '240px' }}
                      value={inviteForm.email}
                      onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                    />
                    <span style={{ color: '#6b7280' }}>or</span>
                    <input
                      className="form-input"
                      type="text"
                      name="username"
                      placeholder="username"
                      style={{ width: '180px' }}
                      value={inviteForm.username}
                      onChange={(e) => setInviteForm({ ...inviteForm, username: e.target.value })}
                    />
                    <select
                      className="form-input"
                      name="role"
                      style={{ width: '140px' }}
                      value={inviteForm.role}
                      onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value })}
                    >
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    <button className="btn btn-primary" type="submit">
                      Invite
                    </button>
                  </form>
                  <button
                    className="btn btn-secondary"
                    type="button"
                    id="csvImportBtn"
                    ref={csvBtnRef}
                    onClick={() => csvImportRef.current?.click()}
                  >
                    Import from CSV
                  </button>
                  <input
                    ref={csvImportRef}
                    type="file"
                    id="csvImportInput"
                    accept=".csv,text/csv"
                    style={{ display: 'none' }}
                    onChange={importCsv}
                  />
                </div>
                {teamMembers.length > 0 ? (
                  <div className="team-members">
                    {teamMembers.map((member) => (
                      <div className="team-member" key={member.userId}>
                        <div className="member-info">
                          <div className="member-avatar">{member.initials || initialsOf(member.username)}</div>
                          <div className="member-details">
                            <h4>{member.username}</h4>
                            <p>{member.email}</p>
                          </div>
                        </div>
                        <div className="member-role">{member.role}</div>
                        <div className="member-actions">
                          <button className="btn btn-danger btn-small" onClick={() => removeMember(member.userId)}>
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div>
                    <p>No team members yet.</p>
                  </div>
                )}
              </section>

              {/* Collaboration Section */}
              <section className="settings-section" id="collab" style={{ display: section === 'collab' ? 'block' : 'none' }}>
                <h2 className="section-title">Collaboration</h2>
                <p className="section-description">Join a whiteboard session (room) to collaborate in real-time.</p>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Room Code or Board ID</label>
                    <input
                      type="text"
                      className="form-input"
                      id="collabBoardId"
                      placeholder="Enter session code (e.g. team123) or board id (e.g. 1)"
                    />
                  </div>
                </div>
                <div className="btn-group" style={{ marginBottom: '16px' }}>
                  <button className="btn btn-primary" type="button" id="btnJoin">
                    Join Session
                  </button>
                  <button className="btn btn-secondary" type="button" id="btnLeave">
                    Leave Session
                  </button>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Invite By Username</label>
                    <input type="text" className="form-input" id="inviteUsername" placeholder="username" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Invite By Email</label>
                    <input type="email" className="form-input" id="inviteEmail" placeholder="email@example.com" />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Invite Role</label>
                    <select className="form-input" id="inviteRole">
                      <option value="viewer">Viewer</option>
                      <option value="editor">Editor</option>
                    </select>
                  </div>
                  <div className="form-group" style={{ display: 'flex', alignItems: 'flex-end' }}>
                    <button className="btn btn-primary" type="button" id="btnInviteBoard">
                      Send Board Invite
                    </button>
                  </div>
                </div>
                <div id="participants">
                  <p>No active participants</p>
                </div>
                <div id="collabSummary">
                  <p>Live data will appear after joining a board</p>
                </div>
                <div className="form-group">
                  <label className="form-label">Live Board Summary</label>
                  <div
                    id="collabSummary"
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: '8px',
                      padding: '12px',
                      background: '#f9fafb',
                      fontSize: '14px',
                      color: '#374151',
                    }}
                  >
                    Join a board to view live stats.
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Cursor X</label>
                    <input type="number" className="form-input" id="cursorX" placeholder="x" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Cursor Y</label>
                    <input type="number" className="form-input" id="cursorY" placeholder="y" />
                  </div>
                </div>
                <button className="btn btn-secondary" type="button" id="btnCursor">
                  Update Cursor
                </button>
              </section>
              {teamMembers.length > 0 ? (
                <div className="team-members">
                  {teamMembers.map((member) => (
                    <div className="team-member" key={member.userId}>
                      <div className="member-info">
                        <div className="member-avatar">{member.initials || initialsOf(member.username)}</div>
                        <div className="member-details">
                          <h4>{member.username}</h4>
                          <p>{member.email}</p>
                        </div>
                      </div>
                      <div className="member-role">{member.role}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div>
                  <p>No team members yet.</p>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    </>
  );
}
