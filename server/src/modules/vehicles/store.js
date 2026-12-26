import mongoose from 'mongoose';
import { vehicleModel } from './model.js';
import { customerModel } from '../customers/model.js';
import { authModels } from '../auth/model.js';
import { lockActiveCustomer } from '../customers/references.js';
import { unauthenticated } from '../auth/errors.js';
import { vehicleNotFound } from './errors.js';
import { lockActiveVehicle, assertNoActiveVehicleWork } from './references.js';
import { normalizeRegistration } from './validation.js';
const objectId = (value) => new mongoose.Types.ObjectId(value);
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function createMongoVehicleStore(connection = mongoose.connection) {
  const Vehicle = vehicleModel(connection),
    Customer = customerModel(connection);
  const { User } = authModels(connection);
  function scope(actor, { includeArchived = false, customerId } = {}) {
    return {
      ...(includeArchived ? {} : { archivedAt: null }),
      ...(actor.role === 'customer'
        ? { customerId: objectId(actor.customerId) }
        : customerId
          ? { customerId: objectId(customerId) }
          : {}),
    };
  }
  async function lockActor(actor, session) {
    const user = await User.findOneAndUpdate(
      { _id: actor.id, active: true, role: actor.role },
      { $inc: { sessionVersion: 1 } },
      { session },
    );
    if (!user) throw unauthenticated();
  }
  async function readable(actor, id, options, session) {
    const vehicle = await Vehicle.findOne({
      ...scope(actor, options),
      _id: objectId(id),
    })
      .session(session || null)
      .lean();
    if (!vehicle) return null;
    if (actor.role === 'mechanic') {
      const assignment = await connection.db
        .collection('jobs')
        .findOne(
          { vehicleId: vehicle._id, mechanicId: objectId(actor.id) },
          { projection: { _id: 1 } },
        );
      if (!assignment) return null;
    }
    return vehicle;
  }
  const store = {
    async initialize() {
      await Vehicle.init();
    },
    async list(actor, options) {
      const filter = scope(actor, options);
      if (options.search) {
        const text = new RegExp(escapeRegex(options.search), 'i');
        const registration = normalizeRegistration(options.search);
        filter.$or = [
          { make: text },
          { model: text },
          {
            registrationNumber: new RegExp(
              escapeRegex(registration || options.search),
              'i',
            ),
          },
        ];
      }
      const [items, total] = await Promise.all([
        Vehicle.find(filter)
          .sort({ registrationNumber: 1, _id: 1 })
          .skip((options.page - 1) * options.limit)
          .limit(options.limit)
          .lean(),
        Vehicle.countDocuments(filter),
      ]);
      return { items, total };
    },
    findById: (actor, id, options) => readable(actor, id, options),
    async create(actor, details) {
      return connection.transaction(async (session) => {
        await lockActor(actor, session);
        await lockActiveCustomer(Customer, details.customerId, {
          session,
          ...(actor.role === 'customer' ? { userId: actor.id } : {}),
        });
        const [vehicle] = await Vehicle.create([details], { session });
        return vehicle.toObject();
      });
    },
    async update(actor, id, details) {
      return connection.transaction(async (session) => {
        await lockActor(actor, session);
        await lockActiveVehicle(Vehicle, Customer, id, {
          session,
          ...(actor.role === 'customer'
            ? { customerId: actor.customerId, userId: actor.id }
            : {}),
        });
        return Vehicle.findOneAndUpdate(
          { _id: id, archivedAt: null },
          { $set: details },
          { session, returnDocument: 'after', runValidators: true },
        ).lean();
      });
    },
    async archive(actor, id, now) {
      return connection.transaction(async (session) => {
        await lockActor(actor, session);
        const current = await readable(
          actor,
          id,
          { includeArchived: actor.role === 'admin' },
          session,
        );
        if (!current) throw vehicleNotFound();
        if (current.archivedAt) return;
        // Archival may still tidy up an active vehicle of an archived customer.
        const owner = await Customer.findOneAndUpdate(
          {
            _id: current.customerId,
            ...(actor.role === 'customer'
              ? { userId: actor.id, archivedAt: null }
              : {}),
          },
          { $inc: { referenceVersion: 1 } },
          { session },
        );
        if (!owner) throw vehicleNotFound();
        const locked = await Vehicle.findOneAndUpdate(
          { _id: id, archivedAt: null },
          { $inc: { referenceVersion: 1 } },
          { session },
        );
        if (!locked) throw vehicleNotFound();
        await assertNoActiveVehicleWork(connection, id, now, session);
        await Vehicle.updateOne(
          { _id: id },
          { $set: { archivedAt: new Date(now) } },
          { session },
        );
      });
    },
    async history(actor, id, options) {
      if (!(await readable(actor, id, options))) throw vehicleNotFound();
      const filter = {
        vehicleId: objectId(id),
        ...(actor.role === 'mechanic'
          ? { mechanicId: objectId(actor.id) }
          : {}),
      };
      const jobs = connection.db.collection('jobs');
      const projection = {
        _id: 1,
        vehicleId: 1,
        summary: 1,
        status: 1,
        customerNote: 1,
        createdAt: 1,
        updatedAt: 1,
        archivedAt: 1,
        ...(actor.role === 'customer'
          ? {}
          : { internalNotes: 1, mechanicId: 1 }),
      };
      const [items, total] = await Promise.all([
        jobs
          .find(filter, { projection })
          .sort({ createdAt: -1, _id: -1 })
          .skip((options.page - 1) * options.limit)
          .limit(options.limit)
          .toArray(),
        jobs.countDocuments(filter),
      ]);
      return { items, total };
    },
  };
  return store;
}
