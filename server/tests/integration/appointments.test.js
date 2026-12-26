import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { loadConfig } from '../../src/config/env.js';
import { createMongoAuthStore } from '../../src/modules/auth/store.js';
import { authModels } from '../../src/modules/auth/model.js';
import { customerModel } from '../../src/modules/customers/model.js';
import { createCustomerService } from '../../src/modules/customers/service.js';
import { createMongoCustomerStore } from '../../src/modules/customers/store.js';
import { vehicleModel } from '../../src/modules/vehicles/model.js';
import { createMongoVehicleStore } from '../../src/modules/vehicles/store.js';
import { createVehicleService } from '../../src/modules/vehicles/service.js';
import { appointmentModel } from '../../src/modules/appointments/model.js';
import { createMongoAppointmentStore } from '../../src/modules/appointments/store.js';
import { createAppointmentService } from '../../src/modules/appointments/service.js';
import { convertConfirmedAppointment } from '../../src/modules/appointments/references.js';
import { NOW, SLOT } from '../appointments/helpers.js';
test('real appointment uniqueness, lifecycle, version races and archive/conversion transactions', async (t) => {
  const config = loadConfig(),
    dbName = `garage_appointments_test_${randomUUID().replaceAll('-', '')}`;
  const connection = mongoose.createConnection(config.mongoUri, {
    dbName,
    serverSelectionTimeoutMS: config.mongoTimeoutMs,
  });
  t.after(async () => {
    try {
      if (connection.readyState === 1) {
        assert.equal(connection.name, dbName);
        assert.ok(connection.name.startsWith('garage_appointments_test_'));
        await connection.dropDatabase();
      }
    } finally {
      await connection.close();
    }
  });
  await connection.asPromise();
  await createMongoAuthStore(connection).initialize();
  const { User } = authModels(connection),
    Customer = customerModel(connection),
    Vehicle = vehicleModel(connection),
    Appointment = appointmentModel(connection);
  const vehicleStore = createMongoVehicleStore(connection);
  await vehicleStore.initialize();
  const store = createMongoAppointmentStore(connection);
  await store.initialize();
  const service = createAppointmentService({ store, clock: () => NOW });
  const customerStore = createMongoCustomerStore(connection);
  await customerStore.initialize();
  const customerService = createCustomerService({
    store: customerStore,
    clock: () => NOW,
  });
  const vehicleService = createVehicleService({
    store: vehicleStore,
    clock: () => NOW,
  });
  await connection.db.createCollection('jobs');
  const jobs = connection.db.collection('jobs');
  await jobs.createIndex(
    { appointmentId: 1 },
    {
      unique: true,
      partialFilterExpression: { appointmentId: { $type: 'objectId' } },
    },
  );
  const account = await User.create({
    email: 'admin@example.test',
    displayName: 'Fictional Admin',
    role: 'admin',
    passwordHash: 'test-only-no-login',
  });
  const admin = { id: account.id, role: 'admin' };
  let serial = 4000,
    slotCounter = 0;
  const nextSlot = () => {
    const n = slotCounter++;
    return new Date(
      Date.parse(SLOT) + Math.floor(n / 8) * 86400000 + (n % 8) * 3600000,
    ).toISOString();
  };
  async function customer() {
    const user = await User.create({
      email: `${randomUUID()}@example.test`,
      displayName: 'Fictional Customer',
      role: 'customer',
      passwordHash: 'test-only-no-login',
    });
    const profile = await Customer.create({
      userId: user._id,
      fullName: user.displayName,
      email: user.email,
      phone: '+94710000000',
    });
    return { id: user.id, role: 'customer', customerId: profile.id };
  }
  async function car(actor) {
    return Vehicle.create({
      customerId: actor.customerId,
      registrationNumber: `TEST${++serial}`,
      make: 'Toyota',
      model: 'Corolla',
    });
  }
  const owner = await customer(),
    other = await customer(),
    vehicle = await car(owner),
    otherVehicle = await car(other);
  const input = (vehicleId, slotStart = nextSlot()) => ({
    vehicleId: String(vehicleId),
    slotStart,
    serviceDescription: 'Fictional service',
  });
  let first, occupied;
  await t.test(
    'real references and ownership are checked before booking and list reads stay scoped',
    async () => {
      first = await service.create(owner, input(vehicle.id));
      assert.equal(first.version, 0);
      assert.equal(first.durationMinutes, 60);
      await assert.rejects(service.create(other, input(vehicle.id)), {
        status: 404,
      });
      await assert.rejects(service.create(admin, input('f'.repeat(24))), {
        status: 404,
      });
      const archived = await car(owner);
      await Vehicle.updateOne(
        { _id: archived._id },
        { $set: { archivedAt: new Date(NOW) } },
      );
      await assert.rejects(service.create(owner, input(archived.id)), {
        status: 404,
      });
      assert.equal((await service.list(other, {})).meta.total, 0);
      for (const run of [
        () => service.get(other, first.id, {}),
        () =>
          service.update(other, first.id, {
            expectedVersion: 0,
            serviceDescription: 'Forbidden',
          }),
        () => service.cancel(other, first.id, { expectedVersion: 0 }),
      ])
        await assert.rejects(run(), { status: 404 });
    },
  );
  await t.test(
    'concurrent customers receive one reservation and one slot conflict',
    async () => {
      const slot = nextSlot();
      const results = await Promise.allSettled([
        service.create(owner, input(vehicle.id, slot)),
        service.create(other, input(otherVehicle.id, slot)),
      ]);
      assert.equal(
        results.filter((value) => value.status === 'fulfilled').length,
        1,
      );
      assert.equal(
        results.find((value) => value.status === 'rejected').reason.code,
        'SLOT_CONFLICT',
      );
      occupied = slot;
      assert.equal(
        await Appointment.countDocuments({
          slotStart: new Date(slot),
          activeSlot: true,
        }),
        1,
      );
      const availability = await service.availability(owner, {
        date: slot.slice(0, 10),
      });
      assert.equal(availability.slots.includes(slot), false);
    },
  );
  await t.test(
    'approval and optimistic versions prevent lost updates, and conflicting moves roll back',
    async () => {
      first = await service.update(owner, first.id, {
        expectedVersion: 0,
        serviceDescription: 'Latest service',
      });
      await assert.rejects(
        service.cancel(owner, first.id, { expectedVersion: 0 }),
        { code: 'VERSION_CONFLICT' },
      );
      first = await service.update(admin, first.id, {
        expectedVersion: 1,
        status: 'confirmed',
      });
      await assert.rejects(
        service.update(owner, first.id, {
          expectedVersion: 2,
          serviceDescription: 'No customer edit after approval',
        }),
        { status: 403 },
      );
      await assert.rejects(
        service.update(admin, first.id, {
          expectedVersion: 2,
          slotStart: occupied,
        }),
        { code: 'SLOT_CONFLICT' },
      );
      const saved = await service.get(owner, first.id, {});
      assert.equal(saved.version, 2);
      assert.equal(saved.slotStart, first.slotStart);
      const slot = nextSlot();
      first = await service.update(admin, first.id, {
        expectedVersion: 2,
        slotStart: slot,
      });
      assert.equal(first.version, 3);
    },
  );
  await t.test(
    'cancellation retains the record, releases the slot and permits rebooking',
    async () => {
      await service.cancel(owner, first.id, { expectedVersion: first.version });
      const saved = await Appointment.findById(first.id);
      assert.equal(saved.activeSlot, false);
      assert.equal(saved.status, 'cancelled');
      assert.ok(saved.archivedAt);
      assert.equal(
        (await service.get(admin, first.id, { includeArchived: 'true' }))
          .version,
        first.version + 1,
      );
      await assert.rejects(service.get(owner, first.id, {}), { status: 404 });
      const replacement = await service.create(
        other,
        input(otherVehicle.id, first.slotStart),
      );
      assert.notEqual(replacement.id, first.id);
    },
  );
  await t.test(
    'simultaneous edits with the same expected version cannot both succeed',
    async () => {
      const created = await service.create(owner, input(vehicle.id));
      const results = await Promise.allSettled(
        ['A', 'B'].map((description) =>
          service.update(owner, created.id, {
            expectedVersion: 0,
            serviceDescription: description,
          }),
        ),
      );
      assert.equal(
        results.filter((value) => value.status === 'fulfilled').length,
        1,
      );
      assert.equal(
        results.find((value) => value.status === 'rejected').reason.code,
        'VERSION_CONFLICT',
      );
      assert.equal((await Appointment.findById(created.id)).version, 1);
    },
  );
  await t.test(
    'conversion and job insertion are atomic; converted slots stay reserved and cannot be cancelled',
    async () => {
      let booking = await service.create(owner, input(vehicle.id));
      booking = await service.update(admin, booking.id, {
        expectedVersion: 0,
        status: 'confirmed',
      });
      const appointmentId = new mongoose.Types.ObjectId(booking.id);
      await assert.rejects(
        connection.transaction(async (session) => {
          await convertConfirmedAppointment(
            Appointment,
            Vehicle,
            Customer,
            booking.id,
            { session, version: booking.version },
          );
          await jobs.insertOne(
            { appointmentId, vehicleId: vehicle._id, status: 'waiting' },
            { session },
          );
          throw new Error('fixture rollback');
        }),
        /fixture rollback/,
      );
      assert.equal(
        (await Appointment.findById(booking.id)).status,
        'confirmed',
      );
      assert.equal(await jobs.countDocuments({ appointmentId }), 0);
      await connection.transaction(async (session) => {
        const converted = await convertConfirmedAppointment(
          Appointment,
          Vehicle,
          Customer,
          booking.id,
          { session, version: booking.version },
        );
        await jobs.insertOne(
          { appointmentId, vehicleId: converted.vehicleId, status: 'waiting' },
          { session },
        );
      });
      const converted = await service.get(owner, booking.id, {});
      assert.equal(converted.status, 'converted');
      assert.equal(converted.version, 2);
      assert.equal((await Appointment.findById(booking.id)).activeSlot, true);
      await assert.rejects(
        service.cancel(admin, booking.id, { expectedVersion: 2 }),
        { code: 'APPOINTMENT_LOCKED' },
      );
      await assert.rejects(
        service.create(other, input(otherVehicle.id, booking.slotStart)),
        { code: 'SLOT_CONFLICT' },
      );
    },
  );
  await t.test(
    'vehicle archival racing with booking creation cannot commit incompatible outcomes',
    async () => {
      const isolated = await customer(),
        isolatedVehicle = await car(isolated),
        slot = nextSlot();
      const results = await Promise.allSettled([
        service.create(isolated, input(isolatedVehicle.id, slot)),
        vehicleService.archive(admin, isolatedVehicle.id),
      ]);
      assert.equal(
        results.filter((value) => value.status === 'fulfilled').length,
        1,
      );
      assert.ok(
        [404, 409].includes(
          results.find((value) => value.status === 'rejected').reason.status,
        ),
      );
      assert.equal(
        Boolean((await Vehicle.findById(isolatedVehicle.id)).archivedAt) &&
          (await Appointment.countDocuments({
            vehicleId: isolatedVehicle._id,
            activeSlot: true,
          })) > 0,
        false,
      );
    },
  );
  await t.test(
    'customer archival racing with booking creation cannot commit incompatible outcomes',
    async () => {
      const isolated = await customer(),
        isolatedVehicle = await car(isolated),
        slot = nextSlot();
      const results = await Promise.allSettled([
        service.create(isolated, input(isolatedVehicle.id, slot)),
        customerService.archive(admin, isolated.customerId),
      ]);
      assert.equal(
        results.filter((value) => value.status === 'fulfilled').length,
        1,
      );
      assert.ok(
        [401, 404, 409].includes(
          results.find((value) => value.status === 'rejected').reason.status,
        ),
      );
      assert.equal(
        Boolean((await Customer.findById(isolated.customerId)).archivedAt) &&
          (await Appointment.countDocuments({
            vehicleId: isolatedVehicle._id,
            activeSlot: true,
          })) > 0,
        false,
      );
    },
  );
  await t.test(
    'conversion racing with cancellation commits only one lifecycle transition',
    async () => {
      let booking = await service.create(owner, input(vehicle.id));
      booking = await service.update(admin, booking.id, {
        expectedVersion: 0,
        status: 'confirmed',
      });
      const appointmentId = new mongoose.Types.ObjectId(booking.id);
      const results = await Promise.allSettled([
        service.cancel(owner, booking.id, { expectedVersion: 1 }),
        connection.transaction(async (session) => {
          const converted = await convertConfirmedAppointment(
            Appointment,
            Vehicle,
            Customer,
            booking.id,
            { session, version: 1 },
          );
          await jobs.insertOne(
            {
              appointmentId,
              vehicleId: converted.vehicleId,
              status: 'waiting',
            },
            { session },
          );
        }),
      ]);
      assert.equal(
        results.filter((value) => value.status === 'fulfilled').length,
        1,
      );
      const saved = await Appointment.findById(booking.id);
      assert.equal(saved.version, 2);
      assert.equal(saved.activeSlot, saved.status === 'converted');
      assert.equal(
        await jobs.countDocuments({ appointmentId }),
        saved.status === 'converted' ? 1 : 0,
      );
    },
  );
});
