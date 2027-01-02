import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { test } from 'node:test';
import { loadConfig } from '../../src/config/env.js';
import { createMongoAuthStore } from '../../src/modules/auth/store.js';
import { authModels } from '../../src/modules/auth/model.js';
import { customerModel } from '../../src/modules/customers/model.js';
import { vehicleModel } from '../../src/modules/vehicles/model.js';
import { createMongoVehicleStore } from '../../src/modules/vehicles/store.js';
import { createMongoAppointmentStore } from '../../src/modules/appointments/store.js';
import { createAppointmentService } from '../../src/modules/appointments/service.js';
import { createMongoJobStore } from '../../src/modules/jobs/store.js';
import { createJobService } from '../../src/modules/jobs/service.js';

const NOW = Date.parse('2030-01-07T02:30:00.000Z');
const SLOT = '2030-01-07T03:30:00.000Z';

test(
  'Mongo job persistence enforces role scope, versions, atomic appointment conversion and archival',
  {
    skip: process.env.MONGODB_URI
      ? false
      : 'MONGODB_URI is required for replica-set transaction tests.',
  },
  async (t) => {
    const config = loadConfig();
    const dbName = `garage_jobs_test_${randomUUID().replaceAll('-', '')}`;
    const connection = mongoose.createConnection(config.mongoUri, {
      dbName,
      serverSelectionTimeoutMS: config.mongoTimeoutMs,
    });
    t.after(async () => {
      try {
        if (connection.readyState === 1) {
          assert.equal(connection.name, dbName);
          assert.ok(connection.name.startsWith('garage_jobs_test_'));
          await connection.dropDatabase();
        }
      } finally {
        await connection.close();
      }
    });
    await connection.asPromise();
    await createMongoAuthStore(connection).initialize();
    const { User } = authModels(connection);
    const Customer = customerModel(connection);
    const Vehicle = vehicleModel(connection);
    const vehicleStore = createMongoVehicleStore(connection);
    const appointmentStore = createMongoAppointmentStore(connection);
    const jobStore = createMongoJobStore(connection);
    await vehicleStore.initialize();
    await appointmentStore.initialize();
    await jobStore.initialize();
    const appointments = createAppointmentService({
      store: appointmentStore,
      clock: () => NOW,
    });
    const jobs = createJobService({ store: jobStore });

    async function user(name, role) {
      return User.create({
        email: `${name}-${randomUUID()}@example.test`,
        displayName: `Fictional ${name}`,
        passwordHash: 'test-only-password-hash',
        role,
        active: true,
      });
    }
    async function customer(name) {
      const account = await user(name, 'customer');
      const profile = await Customer.create({
        userId: account._id,
        fullName: account.displayName,
        email: account.email,
        phone: '+94710000000',
      });
      return {
        id: String(account._id),
        role: 'customer',
        customerId: String(profile._id),
      };
    }
    async function vehicle(actor, registration) {
      return Vehicle.create({
        customerId: actor.customerId,
        registrationNumber: registration,
        make: 'Toyota',
        model: 'Corolla',
      });
    }

    const adminAccount = await user('admin', 'admin');
    const admin = { id: String(adminAccount._id), role: 'admin' };
    const mechanicAccount = await user('mechanic', 'mechanic');
    const secondMechanicAccount = await user('second-mechanic', 'mechanic');
    const mechanic = { id: String(mechanicAccount._id), role: 'mechanic' };
    const secondMechanic = {
      id: String(secondMechanicAccount._id),
      role: 'mechanic',
    };
    const owner = await customer('owner');
    const unrelated = await customer('unrelated');
    const ownerVehicle = await vehicle(
      owner,
      `JOB${randomUUID().slice(0, 8).toUpperCase()}`,
    );
    const unrelatedVehicle = await vehicle(
      unrelated,
      `JOB${randomUUID().slice(0, 8).toUpperCase()}`,
    );

    const walkIn = await jobs.create(admin, {
      vehicleId: String(ownerVehicle._id),
      mechanicId: mechanic.id,
      summary: 'Walk-in brake inspection',
      customerNote: 'The workshop will send an estimate.',
    });
    assert.equal(walkIn.status, 'waiting');
    const customerView = await jobs.get(owner, walkIn.id, {});
    assert.equal(Object.hasOwn(customerView, 'internalNotes'), false);
    assert.equal(Object.hasOwn(customerView, 'mechanicId'), false);
    await assert.rejects(jobs.get(unrelated, walkIn.id, {}), { status: 404 });
    await assert.rejects(jobs.get(secondMechanic, walkIn.id, {}), {
      status: 404,
    });
    await assert.rejects(
      jobs.update(admin, walkIn.id, {
        expectedVersion: 0,
        status: 'completed',
      }),
      { status: 409, code: 'INVALID_TRANSITION' },
    );

    const reassigned = await jobs.update(admin, walkIn.id, {
      expectedVersion: 0,
      mechanicId: secondMechanic.id,
    });
    assert.equal(reassigned.mechanicId, secondMechanic.id);
    await assert.rejects(
      jobs.update(mechanic, walkIn.id, {
        expectedVersion: 1,
        status: 'in_progress',
      }),
      { status: 404 },
    );
    const started = await jobs.update(secondMechanic, walkIn.id, {
      expectedVersion: 1,
      status: 'in_progress',
    });
    assert.equal(started.version, 2);
    await assert.rejects(
      jobs.update(secondMechanic, walkIn.id, {
        expectedVersion: 1,
        internalNotes: 'stale write',
      }),
      { status: 409, code: 'VERSION_CONFLICT' },
    );
    const concurrent = await Promise.allSettled([
      jobs.update(secondMechanic, walkIn.id, {
        expectedVersion: 2,
        status: 'completed',
      }),
      jobs.update(admin, walkIn.id, {
        expectedVersion: 2,
        customerNote: 'Ready for collection.',
      }),
    ]);
    assert.equal(
      concurrent.filter((result) => result.status === 'fulfilled').length,
      1,
    );
    assert.equal(
      concurrent.filter((result) => result.status === 'rejected').length,
      1,
    );
    const latest = await jobs.get(admin, walkIn.id, {});
    const completed =
      latest.status === 'completed'
        ? latest
        : await jobs.update(admin, walkIn.id, {
            expectedVersion: latest.version,
            status: 'completed',
          });
    await jobs.archive(admin, walkIn.id, {
      expectedVersion: completed.version,
    });

    const confirmed = await appointments.create(admin, {
      vehicleId: String(ownerVehicle._id),
      slotStart: SLOT,
      serviceDescription: 'Scheduled service',
    });
    await appointments.update(admin, confirmed.id, {
      expectedVersion: confirmed.version,
      status: 'confirmed',
    });
    await assert.rejects(
      jobs.create(admin, {
        vehicleId: String(unrelatedVehicle._id),
        appointmentId: confirmed.id,
        mechanicId: mechanic.id,
        summary: 'Must roll back',
      }),
      { status: 404 },
    );
    assert.equal(
      (
        await appointmentStore.findById(admin, confirmed.id, {
          includeArchived: true,
        })
      ).status,
      'confirmed',
    );
    assert.equal(
      await connection.db.collection('jobs').countDocuments({
        appointmentId: new mongoose.Types.ObjectId(confirmed.id),
      }),
      0,
    );

    const converted = await jobs.create(admin, {
      vehicleId: String(ownerVehicle._id),
      appointmentId: confirmed.id,
      mechanicId: mechanic.id,
      summary: 'Scheduled brake service',
    });
    assert.equal(converted.appointmentId, confirmed.id);
    assert.equal(
      (
        await appointmentStore.findById(admin, confirmed.id, {
          includeArchived: true,
        })
      ).status,
      'converted',
    );
    await assert.rejects(
      jobs.create(admin, {
        vehicleId: String(ownerVehicle._id),
        appointmentId: confirmed.id,
        mechanicId: mechanic.id,
        summary: 'Duplicate conversion',
      }),
      { status: 409 },
    );
    assert.equal(
      await connection.db.collection('jobs').countDocuments({
        appointmentId: new mongoose.Types.ObjectId(confirmed.id),
      }),
      1,
    );
  },
);
