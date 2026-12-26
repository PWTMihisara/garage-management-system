import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const IDLE_MS = 30 * 60 * 1000;
export const ABSOLUTE_MS = 8 * 60 * 60 * 1000;
export const token = () => randomBytes(32).toString('hex');
export const tokenHash = (value) =>
  createHash('sha256').update(value).digest('hex');

export function equalToken(expected, received) {
  if (
    typeof expected !== 'string' ||
    typeof received !== 'string' ||
    !/^[a-f0-9]{64}$/.test(received) ||
    !/^[a-f0-9]{64}$/.test(expected)
  )
    return false;
  return timingSafeEqual(
    Buffer.from(expected, 'hex'),
    Buffer.from(received, 'hex'),
  );
}

export function sessionRecord(rawToken, now, userId) {
  return {
    _id: tokenHash(rawToken),
    ...(userId ? { userId } : {}),
    csrfToken: token(),
    createdAt: new Date(now),
    lastSeenAt: new Date(now),
    absoluteExpiresAt: new Date(now + ABSOLUTE_MS),
    expiresAt: new Date(now + IDLE_MS),
  };
}

export function isLiveSession(record, now) {
  return Boolean(
    record &&
    new Date(record.expiresAt).getTime() > now &&
    new Date(record.absoluteExpiresAt).getTime() > now,
  );
}

export function readCookie(header, name) {
  if (typeof header !== 'string' || header.length > 8192) return null;
  const matches = header
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`));
  if (matches.length !== 1) return null;
  const value = matches[0].slice(name.length + 1);
  return /^[a-f0-9]{64}$/.test(value) ? value : null;
}

export function cookieOptions(secure, expiresAt) {
  return {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    ...(expiresAt ? { expires: new Date(expiresAt) } : {}),
  };
}
