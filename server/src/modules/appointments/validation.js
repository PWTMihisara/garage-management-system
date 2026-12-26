import { AppointmentError } from './errors.js';
import { validateSlot, validateDate } from './schedule.js';
const invalid = (message, fields) => {
  throw new AppointmentError(400, 'VALIDATION_ERROR', message, fields);
};
export function validateId(value, field = 'id') {
  if (typeof value !== 'string' || !/^[a-fA-F0-9]{24}$/.test(value))
    invalid(`Use a valid ${field}.`, { [field]: 'Invalid ID.' });
  return value.toLowerCase();
}
function object(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    invalid('Send a JSON object.');
}
export function expectedVersion(value) {
  if (!Number.isSafeInteger(value) || value < 0)
    invalid('Provide the current appointment version.', {
      expectedVersion: 'Use the current version number.',
    });
  return value;
}
export function validateAppointmentBody(
  body,
  { partial = false, now = Date.now() } = {},
) {
  object(body);
  const allowed = partial
    ? ['expectedVersion', 'slotStart', 'serviceDescription', 'status']
    : ['vehicleId', 'slotStart', 'serviceDescription'];
  if (Object.keys(body).some((key) => !allowed.includes(key)))
    invalid('The request contains unsupported fields.');
  const result = {};
  if (partial) {
    result.expectedVersion = expectedVersion(body.expectedVersion);
    if (Object.keys(body).length < 2)
      invalid('Provide at least one appointment change.');
  } else result.vehicleId = validateId(body.vehicleId, 'vehicleId');
  if (!partial || Object.hasOwn(body, 'slotStart'))
    result.slotStart = validateSlot(body.slotStart, now);
  if (!partial || Object.hasOwn(body, 'serviceDescription')) {
    if (
      typeof body.serviceDescription !== 'string' ||
      !body.serviceDescription.trim() ||
      body.serviceDescription.trim().length > 2000
    )
      invalid('Enter a service description (1–2000 characters).', {
        serviceDescription: 'Enter 1–2000 characters.',
      });
    result.serviceDescription = body.serviceDescription.trim();
  }
  if (Object.hasOwn(body, 'status')) {
    if (!['confirmed', 'cancelled'].includes(body.status))
      invalid('Use confirmed or cancelled status.');
    if (
      body.status === 'cancelled' &&
      (Object.hasOwn(body, 'slotStart') ||
        Object.hasOwn(body, 'serviceDescription'))
    )
      invalid('Cancel separately from appointment edits.');
    result.status = body.status;
  }
  return result;
}
export function validateCancellation(body) {
  object(body);
  if (Object.keys(body).some((key) => key !== 'expectedVersion'))
    invalid('Cancellation accepts only expectedVersion.');
  return {
    expectedVersion: expectedVersion(body.expectedVersion),
    status: 'cancelled',
  };
}
export function validateQuery(
  query = {},
  { detail = false, availability = false } = {},
) {
  const allowed = availability
    ? ['date']
    : detail
      ? ['includeArchived']
      : ['page', 'limit', 'vehicleId', 'status', 'date', 'includeArchived'];
  object(query);
  if (Object.keys(query).some((key) => !allowed.includes(key)))
    invalid('Unsupported query parameters.');
  if (availability) return { date: validateDate(query.date) };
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
  result.limit = Math.min(100, result.limit);
  if (query.vehicleId !== undefined)
    result.vehicleId = validateId(query.vehicleId, 'vehicleId');
  if (query.date !== undefined) result.date = validateDate(query.date);
  if (query.status !== undefined) {
    if (
      !['requested', 'confirmed', 'converted', 'cancelled'].includes(
        query.status,
      )
    )
      invalid('Invalid appointment status.');
    result.status = query.status;
  }
  return result;
}
