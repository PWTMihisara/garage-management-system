import mongoose from 'mongoose';
import { customerNotFound, CustomerError } from './errors.js';

// Every vehicle/appointment/job writer must touch this customer in the SAME
// transaction as its dependent write. Archival uses the same serialization lock.
export async function lockActiveCustomer(
  Customer,
  id,
  { session, userId } = {},
) {
  if (!session?.inTransaction())
    throw new TypeError(
      'Customer references require an active MongoDB transaction.',
    );
  const customer = await Customer.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(id),
      archivedAt: null,
      ...(userId ? { userId: new mongoose.Types.ObjectId(userId) } : {}),
    },
    { $inc: { referenceVersion: 1 } },
    { session, returnDocument: 'after' },
  ).lean();
  if (!customer) throw customerNotFound();
  return customer;
}

export async function assertNoActiveCustomerWork(
  connection,
  customerId,
  now,
  session,
) {
  const matches = await connection.db
    .collection('vehicles')
    .aggregate(
      [
        { $match: { customerId: new mongoose.Types.ObjectId(customerId) } },
        {
          $lookup: {
            from: 'appointments',
            localField: '_id',
            foreignField: 'vehicleId',
            pipeline: [
              {
                $match: {
                  slotStart: { $gte: new Date(now) },
                  status: { $ne: 'cancelled' },
                },
              },
              { $limit: 1 },
            ],
            as: 'futureAppointments',
          },
        },
        {
          $lookup: {
            from: 'jobs',
            localField: '_id',
            foreignField: 'vehicleId',
            pipeline: [
              { $match: { status: { $nin: ['completed', 'cancelled'] } } },
              { $limit: 1 },
            ],
            as: 'activeJobs',
          },
        },
        {
          $match: {
            $or: [
              { 'futureAppointments.0': { $exists: true } },
              { 'activeJobs.0': { $exists: true } },
            ],
          },
        },
        { $limit: 1 },
        { $project: { _id: 1 } },
      ],
      { session },
    )
    .toArray();
  if (matches.length)
    throw new CustomerError(
      409,
      'RECORD_IN_USE',
      'Resolve future appointments and active repair jobs before archiving this customer.',
    );
}
