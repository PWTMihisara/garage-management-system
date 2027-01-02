import mongoose from 'mongoose';
import { appointmentModel } from '../appointments/model.js';
import { convertConfirmedAppointment } from '../appointments/references.js';
import { AuthError } from '../auth/errors.js';
import { authModels } from '../auth/model.js';
import { customerModel } from '../customers/model.js';
import { vehicleModel } from '../vehicles/model.js';
import { lockActiveVehicle } from '../vehicles/references.js';
import { jobModel } from './model.js';
import { jobNotFound, versionConflict } from './errors.js';

const objectId = (value) => new mongoose.Types.ObjectId(value);

export function createMongoJobStore(connection = mongoose.connection) {
  const Job = jobModel(connection);
  const Vehicle = vehicleModel(connection);
  const Customer = customerModel(connection);
  const Appointment = appointmentModel(connection);
  const { User } = authModels(connection);

  async function scope(actor, options = {}) {
    const filter = {
      ...(options.includeArchived ? {} : { archivedAt: null }),
      ...(options.status ? { status: options.status } : {}),
      ...(options.mechanicId
        ? { mechanicId: objectId(options.mechanicId) }
        : {}),
    };
    if (actor.role === 'customer') {
      const vehicles = await Vehicle.find({
        customerId: objectId(actor.customerId),
      })
        .select('_id')
        .lean();
      const ids = vehicles.map((item) => item._id);
      filter.vehicleId = options.vehicleId
        ? { $in: ids.filter((id) => String(id) === options.vehicleId) }
        : { $in: ids };
    } else if (actor.role === 'mechanic') {
      filter.mechanicId = objectId(actor.id);
      if (options.vehicleId) filter.vehicleId = objectId(options.vehicleId);
    } else if (options.vehicleId)
      filter.vehicleId = objectId(options.vehicleId);
    return filter;
  }

  async function readable(actor, id, options = {}) {
    return Job.findOne({ ...(await scope(actor, options)), _id: id }).lean();
  }

  async function lockActor(actor, session) {
    const user = await User.findOneAndUpdate(
      { _id: actor.id, active: true, role: actor.role },
      { $inc: { sessionVersion: 1 } },
      { session },
    );
    if (!user) throw jobNotFound();
  }

  async function activeMechanic(id, session) {
    const mechanic = await User.findOne({
      _id: id,
      active: true,
      role: 'mechanic',
    })
      .session(session)
      .select('_id')
      .lean();
    if (!mechanic)
      throw new AuthError(
        400,
        'VALIDATION_ERROR',
        'Choose an active mechanic.',
        { mechanicId: 'Choose an active mechanic.' },
      );
  }

  return {
    async initialize() {
      await Job.init();
    },
    async list(actor, options) {
      const filter = await scope(actor, options);
      const [items, total] = await Promise.all([
        Job.find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .skip((options.page - 1) * options.limit)
          .limit(options.limit)
          .lean(),
        Job.countDocuments(filter),
      ]);
      return { items, total };
    },
    findById: readable,
    async realtimeAudience(id) {
      const job = await Job.findById(id).select('vehicleId mechanicId').lean();
      if (!job) return null;
      const vehicle = await Vehicle.findById(job.vehicleId)
        .select('customerId')
        .lean();
      if (!vehicle) return null;
      const customer = await Customer.findById(vehicle.customerId)
        .select('_id archivedAt')
        .lean();
      if (!customer || customer.archivedAt) return null;
      return {
        customerId: String(customer._id),
        mechanicId: String(job.mechanicId),
      };
    },
    async create(actor, values) {
      return connection.transaction(async (session) => {
        await lockActor(actor, session);
        await activeMechanic(objectId(values.mechanicId), session);
        let vehicleId = objectId(values.vehicleId);
        if (values.appointmentId) {
          const appointment = await Appointment.findById(values.appointmentId)
            .session(session)
            .lean();
          if (!appointment) throw jobNotFound();
          const converted = await convertConfirmedAppointment(
            Appointment,
            Vehicle,
            Customer,
            values.appointmentId,
            { session, version: appointment.version },
          );
          if (String(converted.vehicleId) !== values.vehicleId)
            throw jobNotFound();
          vehicleId = converted.vehicleId;
        } else {
          await lockActiveVehicle(Vehicle, Customer, vehicleId, { session });
        }
        const [job] = await Job.create(
          [
            {
              ...values,
              vehicleId,
              appointmentId: values.appointmentId
                ? objectId(values.appointmentId)
                : null,
              mechanicId: objectId(values.mechanicId),
              status: 'waiting',
              version: 0,
              archivedAt: null,
            },
          ],
          { session },
        );
        return job.toObject();
      });
    },
    async change(actor, id, expected, fields) {
      return connection.transaction(async (session) => {
        await lockActor(actor, session);
        const current = await readable(actor, id, { includeArchived: true });
        if (!current || current.archivedAt) throw jobNotFound();
        await lockActiveVehicle(Vehicle, Customer, current.vehicleId, {
          session,
        });
        if (fields.mechanicId)
          await activeMechanic(objectId(fields.mechanicId), session);
        const updated = await Job.findOneAndUpdate(
          { _id: id, version: expected, archivedAt: null },
          { $set: fields, $inc: { version: 1 } },
          { session, returnDocument: 'after', runValidators: true },
        ).lean();
        if (!updated) throw versionConflict();
        return updated;
      });
    },
    async archive(actor, id, expected) {
      return connection.transaction(async (session) => {
        await lockActor(actor, session);
        const updated = await Job.findOneAndUpdate(
          {
            _id: id,
            version: expected,
            archivedAt: null,
            status: { $in: ['completed', 'cancelled'] },
          },
          { $set: { archivedAt: new Date() }, $inc: { version: 1 } },
          { session, returnDocument: 'after' },
        ).lean();
        if (!updated) {
          const current = await Job.findById(id).session(session).lean();
          if (!current || current.archivedAt) throw jobNotFound();
          if (current.version !== expected) throw versionConflict();
          throw new AuthError(
            409,
            'JOB_ACTIVE',
            'Only completed or cancelled jobs can be archived.',
          );
        }
        return updated;
      });
    },
  };
}
