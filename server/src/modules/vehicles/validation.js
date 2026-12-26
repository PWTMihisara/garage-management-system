import { VehicleError } from './errors.js';
const invalid = (message, fields) => {
  throw new VehicleError(400, 'VALIDATION_ERROR', message, fields);
};
export function validateId(value, field = 'id') {
  if (typeof value !== 'string' || !/^[a-fA-F0-9]{24}$/.test(value))
    invalid(`Use a valid ${field}.`, { [field]: 'Invalid ID.' });
  return value.toLowerCase();
}
export function normalizeRegistration(value) {
  return value.trim().toUpperCase().replace(/[\s-]/g, '');
}
export function validateVehicleBody(
  body,
  { partial = false, admin = false, year = new Date().getUTCFullYear() } = {},
) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    invalid('Send a JSON object.');
  const allowed = [
    'registrationNumber',
    'make',
    'model',
    'year',
    ...(!partial && admin ? ['customerId'] : []),
  ];
  if (Object.keys(body).some((key) => !allowed.includes(key)))
    invalid('The request contains unsupported fields.');
  if (partial && !Object.keys(body).length)
    invalid('Provide at least one vehicle field.');
  const result = {},
    fields = {};
  for (const key of ['registrationNumber', 'make', 'model']) {
    if (partial && !Object.hasOwn(body, key)) continue;
    if (typeof body[key] !== 'string') {
      fields[key] = 'Enter a text value.';
      continue;
    }
    const value =
      key === 'registrationNumber'
        ? normalizeRegistration(body[key])
        : body[key].trim();
    if (
      key === 'registrationNumber'
        ? !/^[A-Z0-9]{3,20}$/.test(value)
        : !value || value.length > 120
    )
      fields[key] =
        key === 'registrationNumber'
          ? 'Use 3–20 letters/digits; spaces and hyphens are ignored.'
          : 'Use 1–120 characters.';
    result[key] = value;
  }
  if (Object.hasOwn(body, 'year')) {
    if (
      body.year !== null &&
      (!Number.isInteger(body.year) || body.year < 1900 || body.year > year + 1)
    )
      fields.year = `Use a year from 1900 to ${year + 1}, or leave it blank.`;
    result.year = body.year;
  }
  if (Object.keys(fields).length)
    invalid('Please check the highlighted fields.', fields);
  if (!partial && admin)
    result.customerId = validateId(body.customerId, 'customerId');
  return result;
}
export function validateVehicleQuery(
  query = {},
  { detail = false, history = false } = {},
) {
  const allowed = detail
    ? ['includeArchived']
    : history
      ? ['page', 'limit', 'includeArchived']
      : ['page', 'limit', 'search', 'customerId', 'includeArchived'];
  if (
    !query ||
    typeof query !== 'object' ||
    Array.isArray(query) ||
    Object.keys(query).some((key) => !allowed.includes(key))
  )
    invalid('Unsupported query parameters.');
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
    const raw = query[key] ?? String(fallback);
    if (
      typeof raw !== 'string' ||
      !/^[1-9]\d*$/.test(raw) ||
      !Number.isSafeInteger(Number(raw))
    )
      invalid(`${key} must be a positive integer.`);
    result[key] = Number(raw);
  }
  if (result.page > 100000) invalid('The requested page is too large.');
  result.limit = Math.min(result.limit, 100);
  if (
    query.search !== undefined &&
    (typeof query.search !== 'string' || query.search.trim().length > 120)
  )
    invalid('Search must be text up to 120 characters.');
  result.search = query.search?.trim() || '';
  if (query.customerId !== undefined)
    result.customerId = validateId(query.customerId, 'customerId');
  return result;
}
export function validateArchiveBody(body) {
  if (
    body !== undefined &&
    (!body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length)
  )
    invalid('Archival does not accept update fields.');
}
