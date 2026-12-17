import { ReactNode, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { fetchAuthMe } from '../lib/api';

type AuthStatus = 'checking' | 'authed' | 'unauthed';

export default function RequireAuth({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('checking');

  useEffect(() => {
    let active = true;
    fetchAuthMe()
      .then((me) => {
        if (!active) return;
        setStatus(me && me.authenticated ? 'authed' : 'unauthed');
      })
      .catch(() => {
        if (!active) return;
        setStatus('unauthed');
      });
    return () => {
      active = false;
    };
  }, []);

  if (status === 'checking') {
    return null;
  }
  if (status === 'unauthed') {
    return <Navigate to="/auth" replace />;
  }
  return <>{children}</>;
}
