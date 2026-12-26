import mongoose from 'mongoose';
import { loadConfig } from '../../config/env.js';
import { connectDatabase, disconnectDatabase } from '../../config/database.js';
import { createMongoAuthStore } from './store.js';
import { authModels } from './model.js';
import { validateCredentials } from './validation.js';
import { hashPassword } from './passwords.js';

async function seed() {
  const accounts = [];
  for (const role of ['admin', 'mechanic']) {
    const prefix = `SEED_${role.toUpperCase()}`;
    const values = ['EMAIL', 'NAME', 'PASSWORD'].map(
      (key) => process.env[`${prefix}_${key}`],
    );
    if (values.every((value) => !value)) continue;
    if (values.some((value) => !value))
      throw new Error(
        `Set all ${prefix}_EMAIL, ${prefix}_NAME and ${prefix}_PASSWORD inputs.`,
      );
    const details = validateCredentials(
      {
        email: values[0],
        fullName: values[1],
        password: values[2],
        phone: '0700000000',
      },
      true,
    );
    accounts.push({
      email: details.email,
      displayName: details.fullName,
      passwordHash: await hashPassword(details.password),
      role,
      active: true,
    });
  }
  if (!accounts.length)
    throw new Error(
      'No demo account inputs provided. See server/.env.example.',
    );
  await connectDatabase(loadConfig());
  const store = createMongoAuthStore();
  await store.initialize();
  const { User } = authModels();
  await mongoose.connection.transaction(async (session) => {
    for (const account of accounts) {
      // Insert only: never promote an existing customer or overwrite credentials.
      await User.create([account], { session });
    }
  });
  console.log(
    `Created ${accounts.length} demo staff account(s). No existing accounts were changed.`,
  );
}

seed()
  .catch((error) => {
    if (error.code === 11000)
      console.error(
        'A seed email is already registered. No seed accounts were changed.',
      );
    else if (error.name === 'MongoServerError')
      console.error('Demo seed database operation failed.');
    else console.error(error.message);
    process.exitCode = 1;
  })
  .finally(disconnectDatabase);
