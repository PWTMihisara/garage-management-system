import { AuthError, unauthenticated } from '../modules/auth/errors.js';

export function requireAuth(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(unauthenticated());
    if (roles.length && !roles.includes(req.user.role)) {
      return next(
        new AuthError(
          403,
          'FORBIDDEN',
          'You do not have permission to perform this action.',
        ),
      );
    }
    next();
  };
}

export function assertCustomerScope(user, customerId) {
  if (!user) throw unauthenticated();
  if (user.role === 'admin') return;
  if (
    user.role !== 'customer' ||
    !user.customerId ||
    user.customerId !== String(customerId)
  ) {
    throw new AuthError(
      404,
      'NOT_FOUND',
      'The requested record was not found.',
    );
  }
}

export function assertMechanicAssignment(user, mechanicId) {
  if (!user) throw unauthenticated();
  if (user.role === 'admin') return;
  if (user.role !== 'mechanic' || user.id !== String(mechanicId)) {
    throw new AuthError(
      404,
      'NOT_FOUND',
      'The requested record was not found.',
    );
  }
}
