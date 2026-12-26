import { useState } from 'react';
import { useAuth } from './context.js';

export default function AccountMenu() {
  const { user, logout, busy } = useAuth();
  const [error, setError] = useState('');
  async function signOut() {
    setError('');
    try {
      await logout();
    } catch (failure) {
      setError(failure.message);
    }
  }
  return (
    <div className="account-menu">
      <div>
        <strong>{user.displayName}</strong>
        <span className="account-role">{user.role}</span>
      </div>
      <button type="button" onClick={() => void signOut()} disabled={busy}>
        {busy ? 'Signing out…' : 'Sign out'}
      </button>
      {error && (
        <span className="account-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
