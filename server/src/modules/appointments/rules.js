import { AppointmentError, versionConflict } from './errors.js';
import { validateSlot } from './schedule.js';
export function planChange(current, actor, changes, now) {
  if (current.version !== changes.expectedVersion) throw versionConflict();
  if (current.status === 'cancelled' && changes.status === 'cancelled')
    return null;
  if (
    !['requested', 'confirmed'].includes(current.status) ||
    current.archivedAt ||
    new Date(current.slotStart).getTime() <= now
  )
    throw new AppointmentError(
      409,
      'APPOINTMENT_LOCKED',
      'Only eligible future bookings can be changed or cancelled. Converted and past bookings are retained read-only.',
    );
  if (changes.status === 'cancelled')
    return {
      status: 'cancelled',
      activeSlot: false,
      archivedAt: new Date(now),
    };
  if (
    actor.role === 'customer' &&
    (current.status !== 'requested' || changes.status)
  )
    throw new AppointmentError(
      403,
      'FORBIDDEN',
      'Customers can edit only requested bookings; confirmation requires an administrator.',
    );
  if (changes.status === 'confirmed' && current.status !== 'requested')
    throw new AppointmentError(
      409,
      'INVALID_TRANSITION',
      'Only requested appointments can be confirmed.',
    );
  const result = {};
  if (changes.slotStart !== undefined)
    result.slotStart = validateSlot(changes.slotStart, now);
  if (changes.serviceDescription !== undefined)
    result.serviceDescription = changes.serviceDescription;
  if (changes.status) result.status = changes.status;
  return result;
}
