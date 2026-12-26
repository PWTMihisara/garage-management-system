import { AuthError, unauthenticated } from '../../src/modules/auth/errors.js';
import { isLiveSession } from '../../src/modules/auth/tokens.js';

// Test-only repository: HTTP tests exercise the real middleware/service/router.
// MongoDB atomicity and indexes are checked separately against a real replica set.
export function memoryStore() {
  const users = new Map();
  const sessions = new Map();
  const limits = new Map();
  let sequence = 0;
  const nextId = () => String(++sequence).padStart(24, '0');
  const store = {
    users,
    sessions,
    limits,
    async initialize() {},
    async identity(userId) {
      const user = users.get(String(userId));
      if (!user?.active || user.archived) return null;
      return {
        id: user._id,
        role: user.role,
        displayName: user.displayName,
        ...(user.role === 'customer' ? { customerId: user.customerId } : {}),
      };
    },
    async findUser(email) {
      return [...users.values()].find((user) => user.email === email) || null;
    },
    async getSession(id) {
      return sessions.get(id) || null;
    },
    async createSession(record) {
      sessions.set(record._id, { ...record });
    },
    async touchSession(id, now, expiresAt) {
      const record = sessions.get(id);
      if (!isLiveSession(record, now)) return null;
      record.expiresAt = new Date(
        Math.max(new Date(record.expiresAt).getTime(), expiresAt),
      );
      return { ...record };
    },
    async removeSession(id) {
      sessions.delete(id);
    },
    async revokeUserSessions(userId) {
      const ids = [...sessions.values()]
        .filter((record) => record.userId === userId)
        .map((record) => record._id);
      for (const id of ids) sessions.delete(id);
      return ids;
    },
    async consumeLimit(id) {
      const count = (limits.get(id) || 0) + 1;
      limits.set(id, count);
      return count;
    },
    async mechanics() {
      return [...users.values()]
        .filter((user) => user.active && user.role === 'mechanic')
        .map((user) => ({ id: user._id, displayName: user.displayName }));
    },
    async addUser({
      email = 'customer@example.test',
      password = 'a-long-test-password',
      role = 'customer',
      active = true,
    } = {}) {
      const user = {
        _id: nextId(),
        email,
        passwordHash: await fakePasswords.hashPassword(password),
        role,
        active,
        displayName: `Test ${role}`,
        ...(role === 'customer' ? { customerId: nextId() } : {}),
      };
      users.set(user._id, user);
      return user;
    },
    async signIn({
      previousId,
      record,
      now,
      userId,
      expectedPasswordHash,
      registration,
    }) {
      if (!isLiveSession(sessions.get(previousId), now))
        throw unauthenticated();
      let user;
      if (registration) {
        if (await store.findUser(registration.email))
          throw new AuthError(
            409,
            'ACCOUNT_CONFLICT',
            'An account could not be created with these details.',
          );
        user = {
          _id: nextId(),
          email: registration.email,
          passwordHash: registration.passwordHash,
          role: 'customer',
          active: true,
          displayName: registration.fullName,
          customerId: nextId(),
        };
        users.set(user._id, user);
      } else {
        user = users.get(userId);
        if (!user?.active || user.passwordHash !== expectedPasswordHash)
          throw unauthenticated();
      }
      const identity = await store.identity(user._id);
      if (!identity) throw unauthenticated();
      sessions.delete(previousId);
      const existing = [...sessions.values()]
        .filter((item) => item.userId === user._id && isLiveSession(item, now))
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      const evicted = existing
        .slice(0, Math.max(0, existing.length - 4))
        .map((item) => item._id);
      for (const id of evicted) sessions.delete(id);
      sessions.set(record._id, { ...record, userId: user._id });
      return { user: identity, revoked: [previousId, ...evicted] };
    },
  };
  return store;
}

export const fakePasswords = {
  hashPassword: async (password) => `test-only:${password}`,
  verifyPassword: async (password, hash) => hash === `test-only:${password}`,
};

export const testConfig = {
  nodeEnv: 'test',
  appOrigins: ['http://localhost:5173'],
};

export function responseDouble() {
  return {
    cookies: [],
    headers: {},
    cookie(name, value, options) {
      this.cookies.push({ name, value, options });
    },
    clearCookie(name, options) {
      this.cookies.push({ name, value: '', options });
    },
    set(name, value) {
      this.headers[name] = value;
    },
  };
}
