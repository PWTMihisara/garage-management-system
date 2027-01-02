import { AuthError } from '../auth/errors.js';

const invalid = (message, fields) => {
  throw new AuthError(400, 'VALIDATION_ERROR', message, fields);
};

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalid('Send a JSON object.');
}

export function validateId(value, field = 'id') {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value))
    invalid(`Use a valid ${field}.`, { [field]: 'Invalid ID.' });
  return value.toLowerCase();
}

export function expectedVersion(value) {
  if (!Number.isSafeInteger(value) || value < 0)
    invalid('Provide the current job version.', {
      expectedVersion: 'Use the current version number.',
    });
  return value;
}

function note(value, field, required = false) {
  if (
    typeof value !== 'string' ||
    (required && !value.trim()) ||
    value.trim().length > 2000
  )
    invalid(`Enter ${field} using 1–2000 characters.`, {
      [field]: 'Use 1–2000 characters.',
    });
  return value.trim();
}

export function validateCreate(body) {
  object(body);
  const allowed = [
    'vehicleId',
    'appointmentId',
    'mechanicId',
    'summary',
    'customerNote',
    'internalNotes',
  ];
  if (Object.keys(body).some((key) => !allowed.includes(key)))
    invalid('The request contains unsupported fields.');
  return {
    vehicleId: validateId(body.vehicleId, 'vehicleId'),
    appointmentId:
      body.appointmentId === undefined || body.appointmentId === null
        ? null
        : validateId(body.appointmentId, 'appointmentId'),
    mechanicId: validateId(body.mechanicId, 'mechanicId'),
    summary: note(body.summary, 'summary', true),
    customerNote:
      body.customerNote === undefined
        ? ''
        : note(body.customerNote, 'customerNote'),
    internalNotes:
      body.internalNotes === undefined
        ? ''
        : note(body.internalNotes, 'internalNotes'),
  };
}

export function validateUpdate(body) {
  object(body);
  const allowed = [
    'expectedVersion',
    'mechanicId',
    'summary',
    'customerNote',
    'internalNotes',
    'status',
  ];
  if (Object.keys(body).some((key) => !allowed.includes(key)))
    invalid('The request contains unsupported fields.');
  if (Object.keys(body).length < 2) invalid('Provide at least one job change.');
  const result = { expectedVersion: expectedVersion(body.expectedVersion) };
  if (Object.hasOwn(body, 'mechanicId'))
    result.mechanicId = validateId(body.mechanicId, 'mechanicId');
  for (const field of ['summary', 'customerNote', 'internalNotes'])
    if (Object.hasOwn(body, field))
      result[field] = note(body[field], field, field === 'summary');
  if (Object.hasOwn(body, 'status')) {
    if (!['in_progress', 'completed', 'cancelled'].includes(body.status))
      invalid('Use in_progress, completed or cancelled status.');
    result.status = body.status;
  }
  return result;
}

export function validateArchive(body) {
  object(body);
  if (Object.keys(body).some((key) => key !== 'expectedVersion'))
    invalid('Archiving accepts only expectedVersion.');
  return expectedVersion(body.expectedVersion);
}

export function validateQuery(query = {}, { detail = false } = {}) {
  object(query);
  const allowed = detail
    ? ['includeArchived']
    : ['page', 'limit', 'vehicleId', 'mechanicId', 'status', 'includeArchived'];
  if (Object.keys(query).some((key) => !allowed.includes(key)))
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
  result.limit = Math.min(100, result.limit);
  if (query.vehicleId !== undefined)
    result.vehicleId = validateId(query.vehicleId, 'vehicleId');
  if (query.mechanicId !== undefined)
    result.mechanicId = validateId(query.mechanicId, 'mechanicId');
  if (query.status !== undefined) {
    if (
      !['waiting', 'in_progress', 'completed', 'cancelled'].includes(
        query.status,
      )
    )
      invalid('Invalid job status.');
    result.status = query.status;
  }
  return result;
}
