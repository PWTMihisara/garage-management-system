import { api } from '../../lib/api.js';

export function createAuthClient(request = api, onSessionEnded = () => {}) {
  let csrfToken;
  let csrfPending;
  let bootstrapPending;

  async function csrf() {
    if (!csrfPending) {
      csrfPending = request('/auth/csrf')
        .then((result) => {
          csrfToken = result.data.csrfToken;
          return csrfToken;
        })
        .finally(() => {
          csrfPending = null;
        });
    }
    return csrfPending;
  }

  async function signIn(path, body) {
    if (!csrfToken) await csrf();
    const result = await request(path, { method: 'POST', body, csrfToken });
    csrfToken = result.data.csrfToken;
    return result.data.user;
  }

  return {
    async bootstrap() {
      if (!bootstrapPending) {
        bootstrapPending = (async () => {
          await csrf();
          try {
            return (await request('/auth/me')).data;
          } catch (error) {
            if (error.status === 401) return null;
            throw error;
          }
        })().finally(() => {
          bootstrapPending = null;
        });
      }
      return bootstrapPending;
    },
    login: (body) => signIn('/auth/login', body),
    register: (body) => signIn('/auth/register', body),
    async logout() {
      if (!csrfToken) await csrf();
      try {
        try {
          await request('/auth/logout', {
            method: 'POST',
            body: {},
            csrfToken,
          });
        } catch (error) {
          if (error.code !== 'CSRF_INVALID') throw error;
          // Logout is safe to retry once after another tab rotates the session.
          await csrf();
          await request('/auth/logout', {
            method: 'POST',
            body: {},
            csrfToken,
          });
        }
      } catch (error) {
        if (error.status !== 401) throw error;
      }
      csrfToken = undefined;
    },
    async request(path, options = {}) {
      const writing = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(
        (options.method || 'GET').toUpperCase(),
      );
      if (writing && !csrfToken) await csrf();
      try {
        return await request(path, {
          ...options,
          ...(writing ? { csrfToken } : {}),
        });
      } catch (error) {
        if (error.status === 401) {
          csrfToken = undefined;
          onSessionEnded();
        }
        if (error.code === 'CSRF_INVALID') csrfToken = undefined;
        throw error;
      }
    },
    refreshCsrf: csrf,
    forgetSession: () => {
      csrfToken = undefined;
    },
  };
}
