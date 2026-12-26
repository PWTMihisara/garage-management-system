import { useAuth } from './context.js';
import AuthPage from './AuthPage.jsx';
import './auth.css';

export default function AuthGate({ children }) {
  const { user, status, error, retry } = useAuth();
  if (status === 'loading')
    return (
      <div className="auth-loading" role="status">
        <span className="brand-mark">g.</span>
        <p>Opening your workspace…</p>
      </div>
    );
  if (status === 'error')
    return (
      <div className="auth-loading">
        <span className="brand-mark">g.</span>
        <h1>Unable to connect</h1>
        <p role="alert">{error}</p>
        <button className="auth-submit" type="button" onClick={retry}>
          Try again
        </button>
      </div>
    );
  return user ? children : <AuthPage />;
}
