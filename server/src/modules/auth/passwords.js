import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AuthError } from './errors.js';

const derive = promisify(scrypt);
const options = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
let active = 0;

async function digest(password, salt) {
  if (active >= 2)
    throw new AuthError(
      429,
      'AUTH_BUSY',
      'Sign-in is busy. Please try again shortly.',
      undefined,
      2,
    );
  active++;
  try {
    return await derive(password, salt, 64, options);
  } finally {
    active--;
  }
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await digest(password, salt);
  return `scrypt$131072$8$1$${salt}$${key.toString('hex')}`;
}

export const dummyHash = `scrypt$131072$8$1$${'0'.repeat(32)}$${'0'.repeat(128)}`;

export async function verifyPassword(password, encoded) {
  if (
    typeof password !== 'string' ||
    password.length > 128 ||
    typeof encoded !== 'string'
  )
    return false;
  const match = /^scrypt\$131072\$8\$1\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(
    encoded,
  );
  if (!match) return false;
  const key = await digest(password, match[1]);
  return timingSafeEqual(key, Buffer.from(match[2], 'hex'));
}
