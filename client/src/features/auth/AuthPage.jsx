import { useState } from 'react';
import { useAuth } from './context.js';

const empty = {
  fullName: '',
  email: '',
  phone: '',
  password: '',
  confirmation: '',
};

export default function AuthPage() {
  const { login, register, busy, notice } = useAuth();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});
  const [showPassword, setShowPassword] = useState(false);
  const registering = mode === 'register';

  function changeMode(next) {
    setMode(next);
    setError('');
    setFields({});
    setShowPassword(false);
    setForm({ ...empty, email: form.email });
  }

  function input(name) {
    return {
      id: `auth-${name}`,
      name,
      value: form[name],
      onChange: (event) =>
        setForm((value) => ({ ...value, [name]: event.target.value })),
      'aria-invalid': Boolean(fields[name]),
      'aria-describedby': fields[name] ? `error-${name}` : undefined,
    };
  }

  function fieldError(name) {
    return fields[name] ? (
      <p className="auth-field-error" id={`error-${name}`}>
        {fields[name]}
      </p>
    ) : null;
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    setFields({});
    if (registering && form.password !== form.confirmation) {
      setFields({ confirmation: 'The passwords do not match.' });
      return;
    }
    try {
      if (registering)
        await register({
          fullName: form.fullName,
          email: form.email,
          phone: form.phone,
          password: form.password,
        });
      else await login({ email: form.email, password: form.password });
    } catch (failure) {
      setError(failure.message);
      setFields(failure.fields || {});
    }
  }

  return (
    <div className="auth-page">
      <aside className="auth-story">
        <a className="brand" href="/" aria-label="Garage home">
          <span className="brand-mark">g.</span>
          <span>
            garage<span className="brand-caption">MANAGEMENT SYSTEM</span>
          </span>
        </a>
        <div className="auth-story-copy">
          <p className="auth-kicker">YOUR WORKSHOP, CONNECTED</p>
          <h1>
            Better service.
            <br />
            Every step of
            <br />
            <em>the way.</em>
          </h1>
          <p>
            Keep your garage records, bookings and service progress together in
            one workspace.
          </p>
          <div className="auth-story-line" />
          <span>One workspace. A clearer day ahead.</span>
        </div>
        <span className="auth-story-footer">GARAGE MANAGEMENT SYSTEM</span>
      </aside>
      <main className="auth-main" id="main">
        <div className="auth-form-wrap">
          <p className="eyebrow">
            {registering ? 'LET’S GET STARTED' : 'WELCOME BACK'}
          </p>
          <h2>
            {registering
              ? 'Create your account.'
              : 'Sign in to your workspace.'}
          </h2>
          <p className="auth-description">
            {registering
              ? 'Register as a customer to get started with your garage.'
              : 'Use your account to continue where you left off.'}
          </p>
          <div className="auth-mode" role="group" aria-label="Account access">
            <button
              type="button"
              aria-pressed={!registering}
              onClick={() => changeMode('login')}
              disabled={busy}
            >
              Sign in
            </button>
            <button
              type="button"
              aria-pressed={registering}
              onClick={() => changeMode('register')}
              disabled={busy}
            >
              Create account
            </button>
          </div>
          {notice && (
            <p className="auth-notice" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          <form onSubmit={submit}>
            <fieldset disabled={busy}>
              {registering && (
                <div className="auth-field">
                  <label htmlFor="auth-fullName">Full name</label>
                  <input
                    {...input('fullName')}
                    autoComplete="name"
                    required
                    maxLength={120}
                    placeholder="Your full name"
                  />
                  {fieldError('fullName')}
                </div>
              )}
              <div className="auth-field">
                <label htmlFor="auth-email">Email address</label>
                <input
                  {...input('email')}
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  placeholder="you@example.com"
                />
                {fieldError('email')}
              </div>
              {registering && (
                <div className="auth-field">
                  <label htmlFor="auth-phone">Phone number</label>
                  <input
                    {...input('phone')}
                    type="tel"
                    autoComplete="tel"
                    required
                    maxLength={30}
                    placeholder="Your contact number"
                  />
                  {fieldError('phone')}
                </div>
              )}
              <div className="auth-field">
                <label htmlFor="auth-password">Password</label>
                <div className="auth-password">
                  <input
                    {...input('password')}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={
                      registering ? 'new-password' : 'current-password'
                    }
                    required
                    minLength={registering ? 12 : 1}
                    maxLength={128}
                    placeholder={
                      registering ? 'At least 12 characters' : 'Your password'
                    }
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={
                      showPassword ? 'Hide password' : 'Show password'
                    }
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                {fieldError('password')}
              </div>
              {registering && (
                <div className="auth-field">
                  <label htmlFor="auth-confirmation">Confirm password</label>
                  <input
                    {...input('confirmation')}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    maxLength={128}
                    placeholder="Re-enter your password"
                  />
                  {fieldError('confirmation')}
                </div>
              )}
              <button className="auth-submit" type="submit">
                {busy
                  ? 'Please wait…'
                  : registering
                    ? 'Create account'
                    : 'Sign in'}
                <span aria-hidden="true">↗</span>
              </button>
            </fieldset>
          </form>
          <p className="auth-switch">
            {registering ? 'Already have an account?' : 'New to the garage?'}{' '}
            <button
              type="button"
              disabled={busy}
              onClick={() => changeMode(registering ? 'login' : 'register')}
            >
              {registering ? 'Sign in' : 'Create an account'}
            </button>
          </p>
          <p className="auth-help">
            Admin and mechanic accounts are provided by your garage
            administrator.
          </p>
        </div>
        <footer className="auth-footer">
          Built for a better workshop day.
        </footer>
      </main>
    </div>
  );
}
