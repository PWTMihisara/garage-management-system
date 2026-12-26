import mongoose from 'mongoose';
import { appointmentModel } from './model.js';
import { vehicleModel } from '../vehicles/model.js';
import { customerModel } from '../customers/model.js';
import { authModels } from '../auth/model.js';
import { unauthenticated } from '../auth/errors.js';
import { lockActiveVehicle } from '../vehicles/references.js';
import { appointmentNotFound, versionConflict } from './errors.js';
import { validateSlot } from './schedule.js';
import { planChange } from './rules.js';
const objectId = (value) => new mongoose.Types.ObjectId(value);
export function createMongoAppointmentStore(connection = mongoose.connection) {
  const Appointment = appointmentModel(connection),
    Vehicle = vehicleModel(connection),
    Customer = customerModel(connection);
  const { User } = authModels(connection);
  async function scope(actor, options = {}, session) {
    const filter = { ...(options.includeArchived ? {} : { archivedAt: null }) };
    if (actor.role === 'customer') {
      const vehicles = await Vehicle.find({ customerId: actor.customerId })
        .select('_id')
        .session(session || null)
        .lean();
      const ids = vehicles.map((value) => value._id);
      filter.vehicleId = options.vehicleId
        ? { $in: ids.filter((id) => String(id) === options.vehicleId) }
        : { $in: ids };
    } else if (options.vehicleId)
      filter.vehicleId = objectId(options.vehicleId);
    if (options.status) filter.status = options.status;
    if (options.date) {
      const start = new Date(`${options.date}T00:00:00+05:30`);
      filter.slotStart = {
        $gte: start,
        $lt: new Date(start.getTime() + 86400000),
      };
    }
    return filter;
  }
  async function readable(actor, id, options, session) {
    return Appointment.findOne({
      ...(await scope(actor, options, session)),
      _id: id,
    })
      .session(session || null)
      .lean();
  }
  async function lockActor(actor, session) {
    const user = await User.findOneAndUpdate(
      { _id: actor.id, active: true, role: actor.role },
      { $inc: { sessionVersion: 1 } },
      { session },
    );
    if (!user) throw unauthenticated();
  }
  return {
    async initialize() {
      await Appointment.init();
    },
    async list(actor, options) {
      const filter = await scope(actor, options);
      const [items, total] = await Promise.all([
        Appointment.find(filter)
          .sort({ slotStart: 1, _id: 1 })
          .skip((options.page - 1) * options.limit)
          .limit(options.limit)
          .lean(),
        Appointment.countDocuments(filter),
      ]);
      return { items, total };
    },
    findById: readable,
    async reserved(starts) {
      return Appointment.find({
        slotStart: { $in: starts.map((value) => new Date(value)) },
        activeSlot: true,
      })
        .select('slotStart -_id')
        .lean();
    },
    async create(actor, values, clock) {
      return connection.transaction(async (session) => {
        await lockActor(actor, session);
        await lockActiveVehicle(Vehicle, Customer, values.vehicleId, {
          session,
          ...(actor.role === 'customer'
            ? { customerId: actor.customerId, userId: actor.id }
            : {}),
        });
        validateSlot(values.slotStart, clock());
        const [record] = await Appointment.create(
          [{ ...values, status: 'requested', activeSlot: true, version: 0 }],
          { session },
        );
        return record.toObject();
      });
    },
    async change(actor, id, changes, clock) {
      return connection.transaction(async (session) => {
        await lockActor(actor, session);
        const current = await readable(
          actor,
          id,
          { includeArchived: true },
          session,
        );
        if (!current) throw appointmentNotFound();
        const fields = planChange(current, actor, changes, clock());
        if (!fields) return current;
        await lockActiveVehicle(Vehicle, Customer, current.vehicleId, {
          session,
          ...(actor.role === 'customer'
            ? { customerId: actor.customerId, userId: actor.id }
            : {}),
        });
        // Recheck time after acquiring potentially contended reference locks.
        const finalFields = planChange(current, actor, changes, clock());
        const updated = await Appointment.findOneAndUpdate(
          {
            _id: id,
            version: changes.expectedVersion,
            status: current.status,
            archivedAt: null,
          },
          { $set: finalFields, $inc: { version: 1 } },
          { session, returnDocument: 'after', runValidators: true },
        ).lean();
        if (!updated) throw versionConflict();
        return updated;
      });
    },
  };
}
