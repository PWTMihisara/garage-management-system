import { appointmentNotFound } from '../../src/modules/appointments/errors.js';
import { planChange } from '../../src/modules/appointments/rules.js';
import {
  localDate,
  validateSlot,
} from '../../src/modules/appointments/schedule.js';
export const NOW = Date.parse('2030-01-07T02:30:00.000Z');
export const SLOT = '2030-01-07T03:30:00.000Z';
export const NEXT_SLOT = '2030-01-07T04:30:00.000Z';
export const admin = { id: '000000000000000000000001', role: 'admin' };
export const owner = {
  id: '000000000000000000000002',
  role: 'customer',
  customerId: '000000000000000000000102',
};
export const other = {
  id: '000000000000000000000003',
  role: 'customer',
  customerId: '000000000000000000000103',
};
export const VEHICLE = '000000000000000000000201';
export const OTHER_VEHICLE = '000000000000000000000202';
export const details = {
  vehicleId: VEHICLE,
  slotStart: SLOT,
  serviceDescription: ' Fictional oil service ',
};
export function memoryAppointmentStore() {
  const records = new Map(),
    vehicles = new Map();
  let sequence = 900;
  function visible(actor, record, options = {}) {
    return (
      record &&
      (options.includeArchived || !record.archivedAt) &&
      (actor.role === 'admin' ||
        vehicles.get(record.vehicleId)?.customerId === actor.customerId)
    );
  }
  function activeVehicle(actor, id) {
    const vehicle = vehicles.get(id);
    if (
      !vehicle ||
      vehicle.archivedAt ||
      vehicle.customerArchived ||
      (actor.role === 'customer' &&
        (vehicle.customerId !== actor.customerId ||
          vehicle.userId !== actor.id))
    )
      throw appointmentNotFound();
  }
  function unique(slot, except) {
    if (
      [...records.values()].some(
        (record) =>
          record.activeSlot &&
          record._id !== except &&
          new Date(record.slotStart).getTime() === new Date(slot).getTime(),
      )
    )
      throw Object.assign(new Error('duplicate'), { code: 11000 });
  }
  const store = {
    records,
    vehicles,
    async initialize() {},
    add(values = {}) {
      const record = {
        _id: String(++sequence).padStart(24, '0'),
        vehicleId: VEHICLE,
        slotStart: SLOT,
        serviceDescription: 'Oil service',
        durationMinutes: 60,
        status: 'requested',
        activeSlot: true,
        version: 0,
        archivedAt: null,
        createdAt: new Date(NOW),
        updatedAt: new Date(NOW),
        ...values,
      };
      records.set(record._id, record);
      return record;
    },
    async list(actor, options) {
      const result = [...records.values()]
        .filter(
          (record) =>
            visible(actor, record, options) &&
            (!options.vehicleId || record.vehicleId === options.vehicleId) &&
            (!options.status || record.status === options.status) &&
            (!options.date || localDate(record.slotStart) === options.date),
        )
        .sort((a, b) => new Date(a.slotStart) - new Date(b.slotStart));
      return {
        items: result.slice(
          (options.page - 1) * options.limit,
          options.page * options.limit,
        ),
        total: result.length,
      };
    },
    async findById(actor, id, options) {
      const value = records.get(id);
      return visible(actor, value, options) ? { ...value } : null;
    },
    async reserved(starts) {
      return [...records.values()].filter(
        (record) =>
          record.activeSlot &&
          starts.includes(new Date(record.slotStart).toISOString()),
      );
    },
    async create(actor, values, clock) {
      activeVehicle(actor, values.vehicleId);
      validateSlot(values.slotStart, clock());
      unique(values.slotStart);
      return store.add(values);
    },
    async change(actor, id, changes, clock) {
      const record = records.get(id);
      if (!visible(actor, record, { includeArchived: true }))
        throw appointmentNotFound();
      const fields = planChange(record, actor, changes, clock());
      if (!fields) return { ...record };
      activeVehicle(actor, record.vehicleId);
      if (fields.slotStart) unique(fields.slotStart, id);
      Object.assign(record, fields, {
        version: record.version + 1,
        updatedAt: new Date(clock()),
      });
      return { ...record };
    },
  };
  vehicles.set(VEHICLE, { customerId: owner.customerId, userId: owner.id });
  vehicles.set(OTHER_VEHICLE, {
    customerId: other.customerId,
    userId: other.id,
  });
  return store;
}
