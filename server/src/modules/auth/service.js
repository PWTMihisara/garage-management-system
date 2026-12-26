import { EventEmitter } from 'node:events';
import { AuthError, unauthenticated } from './errors.js';
import { hashPassword, verifyPassword, dummyHash } from './passwords.js';
import { validateCredentials, validateEmptyBody } from './validation.js';
import {
  token,
  tokenHash,
  sessionRecord,
  isLiveSession,
  readCookie,
  equalToken,
  cookieOptions,
  IDLE_MS,
} from './tokens.js';

export function createAuthService({
  store,
  config,
  clock = Date.now,
  passwords = { hashPassword, verifyPassword },
}) {
  const secure = config.nodeEnv === 'production';
  const cookieName = secure ? '__Host-garage.sid' : 'garage.sid';
  const events = new EventEmitter();
  const setCookie = (res, raw, record) =>
    res.cookie(
      cookieName,
      raw,
      cookieOptions(secure, record.absoluteExpiresAt),
    );
  const clearCookie = (res) =>
    res.clearCookie(cookieName, cookieOptions(secure));
  const revoke = async (id) => {
    await store.removeSession(id);
    events.emit('sessionRevoked', id);
  };

  async function limit(key, maximum, windowMs, res) {
    const now = clock();
    const bucket = Math.floor(now / windowMs);
    const expires = (bucket + 1) * windowMs;
    const count = await store.consumeLimit(
      tokenHash(`${key}:${bucket}`),
      expires,
    );
    if (count > maximum) {
      const wait = Math.max(1, Math.ceil((expires - now) / 1000));
      res?.set('Retry-After', String(wait));
      throw new AuthError(
        429,
        'RATE_LIMITED',
        'Too many attempts. Please try again later.',
        undefined,
        wait,
      );
    }
  }

  async function resolveSession(raw, { touch = true } = {}) {
    if (typeof raw !== 'string' || !/^[a-f0-9]{64}$/.test(raw)) return null;
    const id = tokenHash(raw);
    let record = await store.getSession(id);
    if (!isLiveSession(record, clock())) {
      if (record) await revoke(id);
      return null;
    }
    const user = record.userId ? await store.identity(record.userId) : null;
    if (record.userId && !user) {
      await revoke(id);
      return null;
    }
    if (touch) {
      record = await store.touchSession(
        id,
        clock(),
        Math.min(
          new Date(record.absoluteExpiresAt).getTime(),
          clock() + IDLE_MS,
        ),
      );
      if (!record) return null;
    }
    return { session: record, user };
  }

  const service = {
    cookieName,
    events,
    resolveSession,
    async sessionMiddleware(req, _res, next) {
      try {
        const raw = readCookie(req.headers.cookie, cookieName);
        req.auth = await resolveSession(raw);
        req.user = req.auth?.user || null;
        // Do not roll cookies on ordinary requests: a concurrent response carrying
        // an older token must not overwrite a freshly rotated login cookie.
        next();
      } catch (error) {
        next(error);
      }
    },
    protectMutation(req, _res, next) {
      if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method))
        return next();
      if (
        !config.appOrigins.includes(req.get('origin')) ||
        !equalToken(req.auth?.session.csrfToken, req.get('x-csrf-token'))
      ) {
        return next(
          new AuthError(
            403,
            'CSRF_INVALID',
            'The request could not be verified. Refresh the page and try again.',
          ),
        );
      }
      const hasBody =
        Boolean(req.get('transfer-encoding')) ||
        Number(req.get('content-length') || 0) > 0;
      if (hasBody && !req.is('application/json'))
        return next(
          new AuthError(415, 'JSON_REQUIRED', 'Send application/json.'),
        );
      next();
    },
    async csrf(req, res) {
      await limit(`csrf:${req.ip}`, 60, 15 * 60 * 1000, res);
      if (req.get('origin') && !config.appOrigins.includes(req.get('origin')))
        throw new AuthError(403, 'CSRF_INVALID', 'Origin is not permitted.');
      let record = req.auth?.session;
      if (!record) {
        const raw = token();
        record = sessionRecord(raw, clock());
        await store.createSession(record);
        setCookie(res, raw, record);
      }
      return { csrfToken: record.csrfToken };
    },
    async register(req, res) {
      await limit(`register:${req.ip}`, 10, 60 * 60 * 1000, res);
      if (req.user)
        throw new AuthError(
          409,
          'ALREADY_AUTHENTICATED',
          'Sign out before creating another account.',
        );
      const details = validateCredentials(req.body, true);
      const passwordHash = await passwords.hashPassword(details.password);
      const profile = {
        fullName: details.fullName,
        email: details.email,
        phone: details.phone,
      };
      const raw = token();
      const record = sessionRecord(raw, clock());
      if (!req.auth) throw unauthenticated();
      const result = await store.signIn({
        previousId: req.auth.session._id,
        record,
        now: clock(),
        registration: { ...profile, passwordHash },
      });
      for (const id of result.revoked) events.emit('sessionRevoked', id);
      setCookie(res, raw, record);
      return { user: result.user, csrfToken: record.csrfToken };
    },
    async login(req, res) {
      await limit(`login-ip:${req.ip}`, 30, 15 * 60 * 1000, res);
      const details = validateCredentials(req.body);
      await limit(`login-account:${details.email}`, 10, 15 * 60 * 1000, res);
      const user = await store.findUser(details.email);
      const valid = await passwords.verifyPassword(
        details.password,
        user?.passwordHash || dummyHash,
      );
      if (!valid || !user?.active || !(await store.identity(user._id))) {
        throw new AuthError(
          401,
          'INVALID_CREDENTIALS',
          'Email or password is incorrect.',
        );
      }
      const raw = token();
      const record = sessionRecord(raw, clock(), user._id);
      if (!req.auth) throw unauthenticated();
      const result = await store.signIn({
        previousId: req.auth.session._id,
        record,
        now: clock(),
        userId: user._id,
        expectedPasswordHash: user.passwordHash,
      });
      for (const id of result.revoked) events.emit('sessionRevoked', id);
      setCookie(res, raw, record);
      return { user: result.user, csrfToken: record.csrfToken };
    },
    async logout(req, res) {
      validateEmptyBody(req.body);
      if (!req.user) throw unauthenticated();
      await revoke(req.auth.session._id);
      clearCookie(res);
    },
    async revokeUserSessions(userId) {
      for (const id of await store.revokeUserSessions(userId))
        events.emit('sessionRevoked', id);
    },
    async mechanics() {
      return store.mechanics();
    },
  };
  return service;
}
