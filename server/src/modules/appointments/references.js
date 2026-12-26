import { lockActiveVehicle } from '../vehicles/references.js';
import {
  appointmentNotFound,
  versionConflict,
  AppointmentError,
} from './errors.js';
import { expectedVersion, validateId } from './validation.js';

// Trusted issue #4 integration helper, not an HTTP endpoint. Its caller must
// authorize an active administrator and create the job in this same transaction.
export async function convertConfirmedAppointment(
  Appointment,
  Vehicle,
  Customer,
  id,
  { session, version } = {},
) {
  if (!session?.inTransaction())
    throw new TypeError(
      'Appointment conversion requires an active MongoDB transaction.',
    );
  id = validateId(id);
  expectedVersion(version);
  const current = await Appointment.findById(id).session(session).lean();
  if (!current) throw appointmentNotFound();
  if (current.version !== version) throw versionConflict();
  if (
    current.status !== 'confirmed' ||
    current.archivedAt ||
    !current.activeSlot
  )
    throw new AppointmentError(
      409,
      'INVALID_TRANSITION',
      'Only a confirmed active booking can be converted to a repair job.',
    );
  await lockActiveVehicle(Vehicle, Customer, current.vehicleId, { session });
  const updated = await Appointment.findOneAndUpdate(
    {
      _id: id,
      version,
      status: 'confirmed',
      activeSlot: true,
      archivedAt: null,
    },
    { $set: { status: 'converted' }, $inc: { version: 1 } },
    { session, returnDocument: 'after' },
  ).lean();
  if (!updated) throw versionConflict();
  return updated;
}
