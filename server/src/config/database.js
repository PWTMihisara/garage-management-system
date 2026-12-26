import mongoose from 'mongoose';

mongoose.set('bufferCommands', false);

export async function connectDatabase(config) {
  try {
    await mongoose.connect(config.mongoUri, {
      serverSelectionTimeoutMS: config.mongoTimeoutMs,
      connectTimeoutMS: config.mongoTimeoutMs,
      maxPoolSize: 10,
    });
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (!hello.setName || !hello.isWritablePrimary) {
      throw new Error('A writable MongoDB replica-set member is required.');
    }
  } catch {
    await mongoose.disconnect();
    // Driver errors can contain credentials and hostnames; keep startup output safe.
    throw new Error(
      'Database connection failed. Check MONGODB_URI and the writable replica set.',
    );
  }
}

export async function checkDatabase() {
  if (mongoose.connection.readyState !== 1) return false;
  try {
    const result = await mongoose.connection.db
      .admin()
      .command({ hello: 1 }, { timeoutMS: 2000 });
    return Boolean(result.setName && result.isWritablePrimary);
  } catch {
    return false;
  }
}

export function disconnectDatabase() {
  return mongoose.disconnect();
}
