import { useEffect } from 'react';

const HOME_ICON = (
  <svg viewBox="0 0 24 24" width="20" height="20">
    <path fill="currentColor" d="M12 4.354l-7 5.688V20h4v-5h6v5h4V10.042z" />
  </svg>
);
const CREATE_ICON = (
  <svg viewBox="0 0 24 24" width="20" height="20">
    <path fill="currentColor" d="M19 13H13V19H11V13H5V11H11V5H13V11H19V13Z" />
  </svg>
);
const CONTENT_ICON = (
  <svg viewBox="0 0 24 24" width="20" height="20">
    <path fill="currentColor" d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM13 9V3.5L18.5 9z" />
  </svg>
);
const SHARED_ICON = (
  <svg viewBox="0 0 24 24" width="20" height="20">
    <path fill="currentColor" d="M16,11A4,4 0 1,1 12,7A4,4 0 0,1 16,11M6,12A2,2 0 1,1 4,10A2,2 0 0,1 6,12M6,14A6,6 0 0,1 12,16C14.67,16 16,15.33 16,14V13C16,11.67 14.67,11 12,11A6,6 0 0,1 6,14Z" />
  </svg>
);
const SETTINGS_ICON = (
  <svg viewBox="0 0 24 24" width="20" height="20">
    <path fill="currentColor" d="M12,15.5A3.5,3.5 0 0,1 8.5,12A3.5,3.5 0 0,1 12,8.5A3.5,3.5 0 0,1 15.5,12A3.5,3.5 0 0,1 12,15.5M19.43,12.97C19.47,12.65 19.5,12.33 19.5,12C19.5,11.67 19.47,11.34 19.43,11L21.54,9.37C21.73,9.22 21.78,8.95 21.66,8.73L19.66,5.27C19.54,5.05 19.27,4.96 19.05,5.05L16.56,6.05C16.04,5.66 15.5,5.32 14.87,5.07L14.5,2.42C14.46,2.18 14.25,2 14,2H10C9.75,2 9.54,2.18 9.5,2.42L9.13,5.07C8.5,5.32 7.96,5.66 7.44,6.05L4.95,5.05C4.73,4.96 4.46,5.05 4.34,5.27L2.34,8.73C2.22,8.95 2.27,9.22 2.46,9.37L4.57,11C4.53,11.34 4.5,11.67 4.5,12C4.5,12.33 4.53,12.65 4.57,12.97L2.46,14.63C2.27,14.78 2.22,15.05 2.34,15.27L4.34,18.73C4.46,18.95 4.73,19.03 4.95,18.95L7.44,17.94C7.96,18.34 8.5,18.68 9.13,18.93L9.5,21.58C9.54,21.82 9.75,22 10,22H14C14.25,22 14.46,21.82 14.5,21.58L14.87,18.93C15.5,18.68 16.04,18.34 16.56,17.94L19.05,18.95C19.27,19.03 19.54,18.95 19.66,18.73L21.66,15.27C21.78,15.05 21.73,14.78 21.54,14.63L19.43,12.97Z" />
  </svg>
);

export default function Sidebar({ active }: { active: string }) {
  useEffect(() => {
    const sidebar = document.getElementById('sidebar');
    const toggleBtn = document.getElementById('toggleBtn');
    if (!sidebar || !toggleBtn) return;
    const setChevron = () => {
      toggleBtn.innerHTML = sidebar.classList.contains('collapsed') ? '›' : '‹';
      toggleBtn.setAttribute(
        'aria-label',
        sidebar.classList.contains('collapsed') ? 'Expand sidebar' : 'Collapse sidebar',
      );
    };
    const toggle = () => {
      sidebar.classList.toggle('collapsed');
      setChevron();
    };
    const onClick = (e: Event) => {
      e.preventDefault();
      toggle();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        toggle();
      }
    };
    toggleBtn.addEventListener('click', onClick);
    toggleBtn.addEventListener('keydown', onKey);
    const checkMobile = () => {
      if (window.innerWidth <= 700) {
        if (!sidebar.classList.contains('collapsed')) sidebar.classList.add('collapsed');
      } else {
        if (sidebar.classList.contains('collapsed')) sidebar.classList.remove('collapsed');
      }
      setChevron();
    };
    window.addEventListener('resize', checkMobile);
    checkMobile();
    return () => {
      toggleBtn.removeEventListener('click', onClick);
      toggleBtn.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', checkMobile);
    };
  }, []);

  return (
    <div className="sidebar" id="sidebar" role="navigation" aria-label="Main sidebar navigation">
      <div
        className="logo"
        id="sidebar-logo"
        tabIndex={0}
        aria-label="CollaboDraw logo"
        onClick={() => (window.location.href = '/home')}
      >
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <rect x="2.5" y="4" width="19" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
          <path d="M8 20h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M12 17v3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M6.5 13.5l3.5-5 2.5 3 4-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="logo-text">CollaboDraw</span>
      </div>
      <nav className="sidebar-nav" role="menu" aria-label="Main menu">
        <ul>
          <li>
            <a href="/home" className={active === 'home' ? 'active' : undefined}>
              <span className="nav-icon">{HOME_ICON}</span>
              <span className="nav-text">Home</span>
            </a>
          </li>
          <li>
            <a href="/mainscreen?new=1">
              <span className="nav-icon">{CREATE_ICON}</span>
              <span className="nav-text">Create</span>
            </a>
          </li>
          <li>
            <a href="/my-content" className={active === 'my-content' ? 'active' : undefined}>
              <span className="nav-icon">{CONTENT_ICON}</span>
              <span className="nav-text">My Content</span>
            </a>
          </li>
          <li>
            <a href="/shared" className={active === 'shared' ? 'active' : undefined}>
              <span className="nav-icon">{SHARED_ICON}</span>
              <span className="nav-text">Shared with Me</span>
            </a>
          </li>
          <li>
            <a href="/settings" className={active === 'settings' ? 'active' : undefined}>
              <span className="nav-icon">{SETTINGS_ICON}</span>
              <span className="nav-text">Settings</span>
            </a>
          </li>
        </ul>
      </nav>
      <button className="sidebar-toggle" id="toggleBtn" aria-label="Toggle sidebar">
        ‹
      </button>
    </div>
  );
}
