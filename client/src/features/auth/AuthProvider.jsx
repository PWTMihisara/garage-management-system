import { useEffect, useRef, useState } from 'react';
import { createAuthClient } from './client.js';
import { AuthContext } from './context.js';

export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const clientRef = useRef(null);
  const reloadRef = useRef(0);
  const [retry, setRetry] = useState(0);
  if (!clientRef.current)
    clientRef.current = createAuthClient(undefined, () => {
      setUser(null);
      setNotice('Your session has ended. Please sign in again.');
    });
  const client = clientRef.current;

  useEffect(() => {
    let active = true;
    const attempt = ++reloadRef.current;
    setStatus('loading');
    setError('');
    client
      .bootstrap()
      .then((identity) => {
        if (active && reloadRef.current === attempt) {
          setUser(identity);
          setStatus('ready');
        }
      })
      .catch((failure) => {
        if (active && reloadRef.current === attempt) {
          setError(failure.message);
          setStatus('error');
        }
      });
    return () => {
      active = false;
    };
  }, [client, retry]);

  async function authenticate(mode, details) {
    setBusy(true);
    try {
      const identity = await client[mode](details);
      setUser(identity);
      setNotice('');
    } catch (failure) {
      if (failure.code === 'CSRF_INVALID') await client.refreshCsrf();
      throw failure;
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      await client.logout();
      setUser(null);
      setNotice('You have signed out.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        status,
        error,
        notice,
        busy,
        login: (details) => authenticate('login', details),
        register: (details) => authenticate('register', details),
        logout,
        request: client.request,
        refreshIdentity: async () => {
          const result = await client.request('/auth/me');
          setUser(result.data);
        },
        profileArchived: () => {
          client.forgetSession();
          setUser(null);
          setNotice(
            'Your profile was archived and your login account was disabled. You have been signed out.',
          );
        },
        retry: () => setRetry((value) => value + 1),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
