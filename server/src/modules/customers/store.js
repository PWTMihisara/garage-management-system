import mongoose from 'mongoose';
import { customerModel } from './model.js';
import { authModels } from '../auth/model.js';
import {
  lockActiveCustomer,
  assertNoActiveCustomerWork,
} from './references.js';
import { customerNotFound, CustomerError } from './errors.js';
import { unauthenticated } from '../auth/errors.js';

function scope(actor, includeArchived) {
  return {
    ...(includeArchived ? {} : { archivedAt: null }),
    ...(actor.role === 'admin'
      ? {}
      : {
          _id: new mongoose.Types.ObjectId(actor.customerId),
          userId: new mongoose.Types.ObjectId(actor.id),
        }),
  };
}

export function createMongoCustomerStore(connection = mongoose.connection) {
  const Customer = customerModel(connection);
  const { User, AuthSession } = authModels(connection);

  async function lockActor(actor, session) {
    const user = await User.findOneAndUpdate(
      { _id: actor.id, active: true, role: actor.role },
      { $inc: { sessionVersion: 1 } },
      { session, returnDocument: 'after' },
    );
    if (!user) throw unauthenticated();
  }

  async function lockTarget(actor, id, session) {
    return lockActiveCustomer(Customer, id, {
      session,
      ...(actor.role === 'customer' ? { userId: actor.id } : {}),
    });
  }

  return {
    async initialize() {
      await Customer.init();
    },
    async list(actor, { page, limit, search, includeArchived }) {
      const filter = scope(actor, includeArchived);
      if (search) {
        const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(escaped, 'i');
        filter.$or = ['fullName', 'email', 'phone'].map((field) => ({
          [field]: pattern,
        }));
      }
      const [items, total] = await Promise.all([
        Customer.find(filter)
          .sort({ fullName: 1, _id: 1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        Customer.countDocuments(filter),
      ]);
      return { items, total };
    },
    findById: (actor, id, { includeArchived }) =>
      Customer.findOne({
        ...scope(actor, includeArchived),
        _id: new mongoose.Types.ObjectId(id),
      }).lean(),
    async create(actor, details) {
      return connection.transaction(async (session) => {
        await lockActor(actor, session);
        const [customer] = await Customer.create([details], { session });
        return customer.toObject();
      });
    },
    async update(actor, id, details) {
      return connection.transaction(async (session) => {
        await lockActor(actor, session);
        const current = await lockTarget(actor, id, session);
        if (current.userId && details.fullName) {
          const account = await User.updateOne(
            { _id: current.userId, role: 'customer' },
            { $set: { displayName: details.fullName } },
            { session },
          );
          if (!account.matchedCount)
            throw new CustomerError(
              409,
              'ACCOUNT_LINK_INVALID',
              'The linked account needs administrator attention.',
            );
        }
        return Customer.findOneAndUpdate(
          { _id: id, archivedAt: null },
          { $set: details },
          { session, returnDocument: 'after', runValidators: true },
        ).lean();
      });
    },
    async archive(actor, id, now) {
      return connection.transaction(async (session) => {
        await lockActor(actor, session);
        const existing = await Customer.findById(id).session(session).lean();
        if (actor.role === 'admin' && existing?.archivedAt)
          return { revoked: [] };
        const current = await lockTarget(actor, id, session);
        await assertNoActiveCustomerWork(connection, id, now, session);
        const archived = await Customer.updateOne(
          { _id: id, archivedAt: null },
          { $set: { archivedAt: new Date(now) } },
          { session },
        );
        if (!archived.matchedCount) throw customerNotFound();
        const revoked = [];
        if (current.userId) {
          const account = await User.updateOne(
            { _id: current.userId, role: 'customer' },
            { $set: { active: false }, $inc: { sessionVersion: 1 } },
            { session },
          );
          if (!account.matchedCount)
            throw new CustomerError(
              409,
              'ACCOUNT_LINK_INVALID',
              'The linked account needs administrator attention.',
            );
          const sessions = await AuthSession.find({ userId: current.userId })
            .select('_id')
            .session(session)
            .lean();
          revoked.push(...sessions.map((item) => item._id));
          await AuthSession.deleteMany({ userId: current.userId }, { session });
        }
        return { revoked };
      });
    },
  };
}
