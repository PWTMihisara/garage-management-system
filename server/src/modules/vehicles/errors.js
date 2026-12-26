import { AuthError } from '../auth/errors.js';
export class VehicleError extends AuthError {}
export const vehicleNotFound = () =>
  new VehicleError(404, 'NOT_FOUND', 'The requested vehicle was not found.');
export const registrationConflict = () =>
  new VehicleError(
    409,
    'REGISTRATION_CONFLICT',
    'That registration is already recorded. Contact an administrator if it belongs to an archived vehicle.',
  );
