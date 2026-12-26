import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { loadConfig } from '../../src/config/env.js';
import {
  connectDatabase,
  checkDatabase,
  disconnectDatabase,
} from '../../src/config/database.js';

test('a real replica set persists committed writes and rolls back aborted writes', async (t) => {
  let collection;
  t.after(async () => {
    try {
      if (collection) await collection.drop();
    } finally {
      await disconnectDatabase();
    }
  });
  await connectDatabase(loadConfig());
  assert.equal(await checkDatabase(), true);
  // Only this generated collection is ever removed; existing app records are untouched.
  const name = `foundation_test_${randomUUID().replaceAll('-', '')}`;
  collection = await mongoose.connection.db.createCollection(name);
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await collection.insertOne({ marker: 'committed' }, { session });
    });
    session.startTransaction();
    await collection.insertOne({ marker: 'aborted' }, { session });
    await session.abortTransaction();
    assert.equal(await collection.countDocuments({ marker: 'committed' }), 1);
    assert.equal(await collection.countDocuments({ marker: 'aborted' }), 0);
  } finally {
    await session.endSession();
  }
});
