import mongoose from 'mongoose';
import { lockActiveCustomer } from '../customers/references.js';
import { vehicleNotFound, VehicleError } from './errors.js';

// Booking/job writers must use this helper and the same transaction session for their
// dependent writes. Lock order is always customer, then vehicle.
export async function lockActiveVehicle(
  Vehicle,
  Customer,
  id,
  { session, customerId, userId } = {},
) {
  if (!session?.inTransaction())
    throw new TypeError(
      'Vehicle references require an active MongoDB transaction.',
    );
  const vehicle = await Vehicle.findOne({
    _id: id,
    archivedAt: null,
    ...(customerId ? { customerId } : {}),
  })
    .session(session)
    .lean();
  if (!vehicle) throw vehicleNotFound();
  await lockActiveCustomer(Customer, vehicle.customerId, { session, userId });
  const locked = await Vehicle.findOneAndUpdate(
    { _id: id, customerId: vehicle.customerId, archivedAt: null },
    { $inc: { referenceVersion: 1 } },
    { session, returnDocument: 'after' },
  ).lean();
  if (!locked) throw vehicleNotFound();
  return locked;
}
export async function assertNoActiveVehicleWork(connection, id, now, session) {
  const vehicleId = new mongoose.Types.ObjectId(id);
  const booking = await connection.db.collection('appointments').findOne(
    {
      vehicleId,
      slotStart: { $gte: new Date(now) },
      status: { $ne: 'cancelled' },
    },
    { session, projection: { _id: 1 } },
  );
  const job = await connection.db
    .collection('jobs')
    .findOne(
      { vehicleId, status: { $nin: ['completed', 'cancelled'] } },
      { session, projection: { _id: 1 } },
    );
  if (booking || job)
    throw new VehicleError(
      409,
      'RECORD_IN_USE',
      'Resolve future appointments and active repair jobs before archiving this vehicle.',
    );
}
