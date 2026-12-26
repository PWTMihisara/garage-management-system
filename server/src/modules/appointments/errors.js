import { AuthError } from '../auth/errors.js';
export class AppointmentError extends AuthError {}
export const appointmentNotFound = () =>
  new AppointmentError(
    404,
    'NOT_FOUND',
    'The requested appointment was not found.',
  );
export const versionConflict = () =>
  new AppointmentError(
    409,
    'VERSION_CONFLICT',
    'This appointment changed. Reload its latest details before trying again.',
  );
export const slotConflict = () =>
  new AppointmentError(
    409,
    'SLOT_CONFLICT',
    'This appointment slot is no longer available. Choose another time.',
  );
