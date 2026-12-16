import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { API_BASE, applyTheme, fetchAuthMe } from '../lib/api';
import { usePageStyles } from '../lib/usePageStyles';

export default function AuthPage() {
  usePageStyles(['auth']);
  const navigate = useNavigate();
  const location = useLocation();
  const [tab, setTab] = useState<'login' | 'signup'>('login');
  const [config, setConfig] = useState<any>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = 'CollaboDraw - Auth';
    const params = new URLSearchParams(location.search);
    const activeTab = params.get('tab');
    if (activeTab === 'signup') setTab('signup');

    let cancelled = false;
    fetchAuthMe()
      .then((data) => {
        if (cancelled) return;
        setConfig(data);
        applyTheme(data.theme);

        const err = params.get('error');
        const msg = params.get('message');
        const currentUser = params.get('currentUser');
        if (!data.databaseAvailable && !err) {
          setError('Aiven/MySQL is currently unavailable. ' + (data.databaseReason || ''));
        }
        if (msg) setMessage(msg);
        if (data.authenticated) {
          setMessage(
            'You are already logged in as ' + (data.username || data.user?.username || '') +
              '. Logout first to use another account in this browser.',
          );
        }
        if (err) {
          if (err === 'dbUnavailable') {
            setError('Aiven/MySQL is currently unavailable. ' + (data.databaseReason || ''));
          } else if (err === 'alreadyLoggedIn') {
            const user = currentUser || 'another account';
            setError('Already logged in as ' + user + ' in this browser session. Please logout first to switch users.');
          } else {
            setError('Invalid username or password. Please try again.');
          }
        }
      })
      .catch(() => {
        if (!cancelled) setConfig({ databaseAvailable: true, googleOAuthEnabled: true });
      });
    return () => {
      cancelled = true;
    };
  }, [location.search]);

  const databaseAvailable = config ? config.databaseAvailable !== false : true;
  const googleOAuthEnabled = config ? config.googleOAuthEnabled !== false : true;

  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const form = e.currentTarget;
    const fd = new FormData(form);
    const body = new URLSearchParams();
    body.set('username', String(fd.get('username') || ''));
    body.set('password', String(fd.get('password') || ''));
    try {
      const res = await fetch('/login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: body.toString(),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.success) {
        try {
          await fetchAuthMe();
        } catch (_) {}
        navigate('/home', { replace: true });
      } else {
        setError((data && data.message) || 'Invalid username or password. Please try again.');
      }
    } catch (_) {
      setError('Login failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const fd = new FormData(e.currentTarget);
    const payload = {
      username: String(fd.get('username') || ''),
      email: String(fd.get('email') || ''),
      password: String(fd.get('password') || ''),
    };
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.success) {
        setMessage(data.message || 'Registration successful! Please log in.');
        setTab('login');
        e.currentTarget.reset();
      } else {
        setError((data && data.message) || 'Registration failed. Please try again.');
        setTab('signup');
      }
    } catch (_) {
      setError('Registration failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center-container">
      <div className="auth-card">
        {/* Logo Panel */}
        <div className="logo-panel" aria-label="CollabDraw brand logo">
          <img src="/images/Preview.png" alt="CollabDraw Logo" className="logo-image" />
          <div className="logo-title">CollaboDraw</div>
        </div>
        {/* Auth glass card */}
        <div className="glass-form" aria-live="polite">
          <div className="tabs" role="tablist" aria-label="Switch between login and sign up forms">
            <button
              className={'tab-btn' + (tab === 'login' ? ' active' : '')}
              id="tab-login"
              role="tab"
              aria-selected={tab === 'login'}
              aria-controls="login-form"
              tabIndex={tab === 'login' ? 0 : -1}
              onClick={() => setTab('login')}
              type="button"
            >
              Login
            </button>
            <button
              className={'tab-btn' + (tab === 'signup' ? ' active' : '')}
              id="tab-signup"
              role="tab"
              aria-selected={tab === 'signup'}
              aria-controls="signup-form"
              tabIndex={tab === 'signup' ? 0 : -1}
              onClick={() => setTab('signup')}
              type="button"
            >
              Sign Up
            </button>
          </div>

          {!databaseAvailable && (
            <div
              className="alert alert-warning"
              style={{ background: '#fff3cd', color: '#856404', padding: '10px', borderRadius: '5px', marginBottom: '15px', border: '1px solid #ffeeba' }}
            >
              <span>{config?.databaseMessage || 'Aiven/MySQL is currently offline.'}</span>
              {config?.databaseReason && (
                <div style={{ marginTop: '6px', fontSize: '0.95rem' }}>
                  <strong>Reason:</strong> <span>{config.databaseReason}</span>
                </div>
              )}
            </div>
          )}
          {message && (
            <div
              className="alert alert-success"
              style={{ background: '#d4edda', color: '#155724', padding: '10px', borderRadius: '5px', marginBottom: '15px', border: '1px solid #c3e6cb' }}
            >
              <span>{message}</span>
            </div>
          )}
          {error && (
            <div
              className="alert alert-danger"
              style={{ background: '#f8d7da', color: '#721c24', padding: '10px', borderRadius: '5px', marginBottom: '15px', border: '1px solid #f5c6cb' }}
            >
              <span>{error}</span>
            </div>
          )}

          <div style={databaseAvailable ? undefined : { pointerEvents: 'none', opacity: 0.55 }}>
            {/* Login form */}
            <form
              id="login-form"
              method="post"
              action="/login"
              autoComplete="on"
              role="tabpanel"
              aria-labelledby="tab-login"
              onSubmit={handleLogin}
              style={{ display: tab === 'login' ? undefined : 'none' }}
            >
              <div className="input-field">
                <label htmlFor="username">Username</label>
                <input
                  type="text"
                  id="username"
                  name="username"
                  placeholder="Enter your username"
                  autoComplete="username"
                  required
                  disabled={!databaseAvailable}
                />
              </div>
              <div className="input-field">
                <label htmlFor="password">Password</label>
                <input
                  type="password"
                  id="password"
                  name="password"
                  placeholder="Password"
                  autoComplete="current-password"
                  required
                  disabled={!databaseAvailable}
                />
              </div>
              <div className="forgot-link" tabIndex={0} role="link">
                Forgot Password?
              </div>
              <button type="submit" className="form-btn" disabled={!databaseAvailable || busy}>
                Sign in
              </button>
              <div className="social-row">
                {googleOAuthEnabled && (
                  <a
                    href={`${API_BASE}/oauth2/authorization/google`}
                    className={'social-btn' + (!databaseAvailable ? ' disabled-login' : '')}
                    aria-label="Google login"
                    aria-disabled={!databaseAvailable}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="20" height="20" focusable="false" aria-hidden="true">
                      <path
                        fill="#fbc02d"
                        d="M43.611 20.083h-1.429v-.021h-18.712v7.851h11.076c-1.425 3.697-5.727 7.529-11.076 7.529-6.714 0-12.167-5.458-12.167-12.168s5.453-12.168 12.167-12.168c3.395 0 6.565 1.29 8.957 3.4l5.987-5.986C32.732 6.333 27.815 4.616 22.899 4.616 11.49 4.616 2.6 13.506 2.6 24.916c0 11.41 8.89 20.3 20.299 20.3 11.411 0 20.3-8.89 20.3-20.3 0-1.373-.153-2.71-.429-3.833z"
                      />
                    </svg>
                  </a>
                )}
                <button type="button" className="social-btn" aria-label="LinkedIn login">
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 448 512" width="20" height="20" fill="#0077B5" focusable="false" aria-hidden="true">
                    <path d="M100.28 448H7.4V148.9h92.88zm-46.46-348a53.76 53.76 0 11.07-107.52 53.76 53.76 0 01-.07 107.52zm394.6 348h-92.68V302.4c0-34.7-12.47-58.3-43.65-58.3-23.8 0-38 16-44.3 31.4-2.27 5.5-2.83 13.2-2.83 21v151.2h-92.68s1.22-245.3 0-270.8h92.68v38.4c12.32-19 34.3-46 83.36-46 60.9 0 106.64 39.8 106.64 125.5z" />
                  </svg>
                </button>
                <button type="button" className="social-btn" aria-label="GitHub login">
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" focusable="false" aria-hidden="true">
                    <path d="M12 0a12 12 0 00-3.79 23.41c.6.11.82-.26.82-.58v-2.17c-3.34.73-4.04-1.61-4.04-1.61a3.18 3.18 0 00-1.33-1.75c-1.09-.74.09-.73.09-.73a2.51 2.51 0 011.83 1.23 2.55 2.55 0 003.48 1 2.54 2.54 0 01.76-1.6c-2.67-.31-5.47-1.33-5.47-5.92a4.63 4.63 0 011.23-3.22 4.3 4.3 0 01.12-3.18s1-.32 3.28 1.22a11.4 11.4 0 015.98 0c2.28-1.54 3.28-1.22 3.28-1.22a4.3 4.3 0 01.12 3.18 4.63 4.63 0 011.23 3.22c0 4.6-2.79 5.6-5.47 5.91a2.85 2.85 0 01.82 2.21v3.27c0 .32.21.7.83.58A12 12 0 0012 0z" />
                  </svg>
                </button>
              </div>
              <div className="alt-link">
                Don't have an account?{' '}
                <a
                  id="show-signup"
                  onClick={(e) => {
                    e.preventDefault();
                    setTab('signup');
                  }}
                >
                  Register
                </a>
              </div>
            </form>

            {/* Signup form */}
            <form
              id="signup-form"
              style={{ display: tab === 'signup' ? undefined : 'none' }}
              method="post"
              action="/register"
              autoComplete="on"
              role="tabpanel"
              aria-labelledby="tab-signup"
              onSubmit={handleRegister}
            >
              <div className="input-field">
                <label htmlFor="signup-name">Username</label>
                <input
                  type="text"
                  id="signup-name"
                  name="username"
                  placeholder="Your username"
                  autoComplete="username"
                  required
                  disabled={!databaseAvailable}
                />
              </div>
              <div className="input-field">
                <label htmlFor="signup-email">Email</label>
                <input
                  type="email"
                  id="signup-email"
                  name="email"
                  placeholder="username@gmail.com"
                  autoComplete="email"
                  required
                  disabled={!databaseAvailable}
                />
              </div>
              <div className="input-field">
                <label htmlFor="signup-password">Create Password</label>
                <input
                  type="password"
                  id="signup-password"
                  name="password"
                  placeholder="Choose a password"
                  autoComplete="new-password"
                  required
                  disabled={!databaseAvailable}
                />
              </div>
              <button type="submit" className="form-btn" disabled={!databaseAvailable || busy}>
                Register
              </button>
              <div className="alt-link">
                Already have an account?{' '}
                <a
                  id="show-login"
                  onClick={(e) => {
                    e.preventDefault();
                    setTab('login');
                  }}
                >
                  Login
                </a>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
