import { AuthError } from './errors.js';

function object(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AuthError(400, 'VALIDATION_ERROR', 'Send a JSON object.');
  }
  if (Object.keys(body).some((key) => !allowed.includes(key))) {
    throw new AuthError(
      400,
      'VALIDATION_ERROR',
      'The request contains unsupported fields.',
    );
  }
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function validateCredentials(body, registering = false) {
  object(
    body,
    registering
      ? ['fullName', 'email', 'phone', 'password']
      : ['email', 'password'],
  );
  const fields = {};
  const email = text(body.email).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fields.email = 'Enter a valid email address.';
  }
  if (password.length < (registering ? 12 : 1) || password.length > 128) {
    fields.password = registering
      ? 'Use between 12 and 128 characters.'
      : 'Enter your password (up to 128 characters).';
  }
  const result = { email, password };
  if (registering) {
    result.fullName = text(body.fullName);
    result.phone = text(body.phone).replace(/[\s().-]/g, '');
    if (!result.fullName || result.fullName.length > 120)
      fields.fullName = 'Enter your name (up to 120 characters).';
    if (!/^\+?\d{7,15}$/.test(result.phone))
      fields.phone = 'Enter a phone number with 7–15 digits.';
  }
  if (Object.keys(fields).length)
    throw new AuthError(
      400,
      'VALIDATION_ERROR',
      'Please check the highlighted fields.',
      fields,
    );
  return result;
}

export function validateEmptyBody(body) {
  object(body ?? {}, []);
}
