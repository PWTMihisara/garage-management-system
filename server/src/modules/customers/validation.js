import { CustomerError } from './errors.js';

const contactFields = ['fullName', 'email', 'phone', 'address'];

function invalid(message, fields) {
  throw new CustomerError(400, 'VALIDATION_ERROR', message, fields);
}

export function validateCustomerId(id) {
  if (typeof id !== 'string' || !/^[a-fA-F0-9]{24}$/.test(id))
    invalid('Use a valid customer ID.', { id: 'Invalid customer ID.' });
  return id.toLowerCase();
}

export function validateCustomerBody(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    invalid('Send a JSON object.');
  const keys = Object.keys(body);
  if (keys.some((key) => !contactFields.includes(key)))
    invalid('The request contains unsupported fields.');
  if (partial && !keys.length) invalid('Provide at least one contact field.');
  const fields = {};
  const result = {};
  for (const key of contactFields) {
    if (!Object.hasOwn(body, key) && (partial || key === 'address')) continue;
    if (typeof body[key] !== 'string') {
      fields[key] = 'Enter a text value.';
      continue;
    }
    let value = body[key].trim();
    if (key === 'fullName' && (!value || value.length > 120))
      fields[key] = 'Enter a name (up to 120 characters).';
    if (key === 'email') {
      value = value.toLowerCase();
      if (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
        fields[key] = 'Enter a valid contact email.';
    }
    if (key === 'phone') {
      value = value.replace(/[\s().-]/g, '');
      if (!/^\+?\d{7,15}$/.test(value))
        fields[key] = 'Enter a phone number with 7–15 digits.';
    }
    if (key === 'address' && value.length > 500)
      fields[key] = 'Use up to 500 characters.';
    result[key] = value;
  }
  if (Object.keys(fields).length)
    invalid('Please check the highlighted fields.', fields);
  return result;
}

export function validateCustomerQuery(query = {}, { detail = false } = {}) {
  const allowed = detail
    ? ['includeArchived']
    : ['page', 'limit', 'search', 'includeArchived'];
  if (
    !query ||
    typeof query !== 'object' ||
    Array.isArray(query) ||
    Object.keys(query).some((key) => !allowed.includes(key))
  )
    invalid('The request contains unsupported query parameters.');
  const result = { includeArchived: false };
  if (query.includeArchived !== undefined) {
    if (!['true', 'false'].includes(query.includeArchived))
      invalid('includeArchived must be true or false.');
    result.includeArchived = query.includeArchived === 'true';
  }
  if (detail) return result;
  for (const [key, fallback] of [
    ['page', 1],
    ['limit', 20],
  ]) {
    const value = query[key] ?? String(fallback);
    if (
      typeof value !== 'string' ||
      !/^[1-9]\d*$/.test(value) ||
      !Number.isSafeInteger(Number(value))
    )
      invalid(`${key} must be a positive integer.`);
    result[key] = Number(value);
  }
  if (result.page > 100000) invalid('The requested page is too large.');
  result.limit = Math.min(result.limit, 100);
  if (
    query.search !== undefined &&
    (typeof query.search !== 'string' || query.search.trim().length > 120)
  )
    invalid('Search must be text up to 120 characters.');
  result.search = query.search?.trim() || '';
  return result;
}

export function validateArchiveBody(body) {
  if (body === undefined) return;
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length
  )
    invalid('Archival does not accept update fields.');
}
