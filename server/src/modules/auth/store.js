import mongoose from 'mongoose';
import { authModels } from './model.js';
import { customerModel } from '../customers/model.js';
import { createRegisteredCustomer } from '../customers/service.js';
import { AuthError, unauthenticated } from './errors.js';

export function createMongoAuthStore(connection = mongoose.connection) {
  const { User, AuthSession, AuthLimit } = authModels(connection);
  const Customer = customerModel(connection);

  async function identity(userId, session = null) {
    const user = await User.findOne({ _id: userId, active: true })
      .session(session)
      .lean();
    if (!user || !['customer', 'mechanic', 'admin'].includes(user.role))
      return null;
    const result = {
      id: String(user._id),
      role: user.role,
      displayName: user.displayName,
    };
    if (user.role === 'customer') {
      const customer = await Customer.findOne({ userId, archivedAt: null })
        .session(session)
        .lean();
      if (!customer) return null;
      result.customerId = String(customer._id);
    }
    return result;
  }

  return {
    async initialize() {
      await Promise.all([
        User.init(),
        Customer.init(),
        AuthSession.init(),
        AuthLimit.init(),
      ]);
    },
    identity,
    async mechanics() {
      const users = await User.find({ active: true, role: 'mechanic' })
        .select('_id displayName')
        .sort({ displayName: 1, _id: 1 })
        .lean();
      return users.map((user) => ({
        id: String(user._id),
        displayName: user.displayName,
      }));
    },
    findUser: (email) => User.findOne({ email }).select('+passwordHash').lean(),
    getSession: (id) => AuthSession.findById(id).lean(),
    createSession: (record) => AuthSession.create(record),
    touchSession: (id, now, expiresAt) =>
      AuthSession.findOneAndUpdate(
        {
          _id: id,
          expiresAt: { $gt: new Date(now) },
          absoluteExpiresAt: { $gt: new Date(now) },
        },
        { $max: { lastSeenAt: new Date(now), expiresAt: new Date(expiresAt) } },
        { returnDocument: 'after' },
      ).lean(),
    async removeSession(id) {
      await AuthSession.deleteOne({ _id: id });
    },
    async revokeUserSessions(userId) {
      const records = await AuthSession.find({ userId }).select('_id').lean();
      await AuthSession.deleteMany({ userId });
      return records.map((record) => record._id);
    },
    async consumeLimit(id, expiresAt) {
      const update = {
        $inc: { count: 1 },
        $setOnInsert: { expiresAt: new Date(expiresAt) },
      };
      try {
        const record = await AuthLimit.findOneAndUpdate({ _id: id }, update, {
          upsert: true,
          returnDocument: 'after',
        }).lean();
        return record.count;
      } catch (error) {
        if (error.code !== 11000) throw error;
        const record = await AuthLimit.findOneAndUpdate(
          { _id: id },
          { $inc: { count: 1 } },
          { returnDocument: 'after' },
        ).lean();
        return record.count;
      }
    },
    async signIn({
      previousId,
      record,
      now,
      userId,
      expectedPasswordHash,
      registration,
    }) {
      try {
        return await connection.transaction(async (session) => {
          const previous = await AuthSession.deleteOne(
            {
              _id: previousId,
              expiresAt: { $gt: new Date(now) },
              absoluteExpiresAt: { $gt: new Date(now) },
            },
            { session },
          );
          if (previous.deletedCount !== 1) throw unauthenticated();

          let user;
          if (registration) {
            [user] = await User.create(
              [
                {
                  email: registration.email,
                  displayName: registration.fullName,
                  passwordHash: registration.passwordHash,
                  role: 'customer',
                  active: true,
                },
              ],
              { session },
            );
            await createRegisteredCustomer(
              Customer,
              { ...registration, userId: user._id },
              { session },
            );
          } else {
            // Serializes concurrent logins for this account before enforcing the cap.
            user = await User.findOneAndUpdate(
              { _id: userId, active: true, passwordHash: expectedPasswordHash },
              { $inc: { sessionVersion: 1 } },
              { session, returnDocument: 'after' },
            );
            if (!user) throw unauthenticated();
          }
          const currentIdentity = await identity(user._id, session);
          if (!currentIdentity) throw unauthenticated();
          const existing = await AuthSession.find({
            userId: user._id,
            expiresAt: { $gt: new Date(now) },
          })
            .sort({ createdAt: 1, _id: 1 })
            .session(session)
            .lean();
          const evicted = existing
            .slice(0, Math.max(0, existing.length - 4))
            .map((item) => item._id);
          if (evicted.length)
            await AuthSession.deleteMany(
              { _id: { $in: evicted } },
              { session },
            );
          await AuthSession.create([{ ...record, userId: user._id }], {
            session,
          });
          return { user: currentIdentity, revoked: [previousId, ...evicted] };
        });
      } catch (error) {
        if (error.code === 11000)
          throw new AuthError(
            409,
            'ACCOUNT_CONFLICT',
            'An account could not be created with these details.',
          );
        throw error;
      }
    },
  };
}
