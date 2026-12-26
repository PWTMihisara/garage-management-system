import { AuthError } from '../auth/errors.js';

export class CustomerError extends AuthError {}

export function customerNotFound() {
  return new CustomerError(
    404,
    'NOT_FOUND',
    'The requested customer was not found.',
  );
}
