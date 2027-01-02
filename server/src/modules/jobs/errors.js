import { AuthError } from '../auth/errors.js';

export const jobNotFound = () =>
  new AuthError(404, 'NOT_FOUND', 'The requested job was not found.');

export const versionConflict = () =>
  new AuthError(
    409,
    'VERSION_CONFLICT',
    'This job changed since it was loaded. Reload it and try again.',
  );

export const jobConflict = (code, message) => new AuthError(409, code, message);
