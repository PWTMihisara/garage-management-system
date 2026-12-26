import {
  vehicleNotFound,
  VehicleError,
} from '../../src/modules/vehicles/errors.js';
import { normalizeRegistration } from '../../src/modules/vehicles/validation.js';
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
export const mechanic = { id: '000000000000000000000004', role: 'mechanic' };
export const vehicleInput = {
  registrationNumber: ' caa - 1234 ',
  make: ' Toyota ',
  model: ' Corolla ',
  year: 2020,
};
export function memoryVehicleStore() {
  const records = new Map(),
    customers = new Map(),
    jobs = new Map(),
    blocked = new Set();
  let sequence = 700;
  function readable(actor, value, { includeArchived = false } = {}) {
    return (
      value &&
      (includeArchived || !value.archivedAt) &&
      (actor.role === 'admin' ||
        (actor.role === 'customer' && value.customerId === actor.customerId) ||
        (actor.role === 'mechanic' &&
          [...jobs.values()].some(
            (job) => job.vehicleId === value._id && job.mechanicId === actor.id,
          )))
    );
  }
  function requireOwner(actor, customerId) {
    const customer = customers.get(customerId);
    if (
      !customer ||
      customer.archivedAt ||
      (actor.role === 'customer' && customer.userId !== actor.id)
    )
      throw vehicleNotFound();
  }
  function unique(registrationNumber, except) {
    if (
      [...records.values()].some(
        (value) =>
          value.registrationNumber === registrationNumber &&
          value._id !== except,
      )
    )
      throw Object.assign(new Error('duplicate'), { code: 11000 });
  }
  const store = {
    records,
    customers,
    jobs,
    blocked,
    add(details = {}) {
      const now = new Date();
      const value = {
        _id: String(++sequence).padStart(24, '0'),
        customerId: owner.customerId,
        registrationNumber: 'CAA1234',
        make: 'Toyota',
        model: 'Corolla',
        year: null,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
        ...details,
      };
      records.set(value._id, value);
      return value;
    },
    async initialize() {},
    async list(actor, options) {
      const values = [...records.values()]
        .filter(
          (value) =>
            readable(actor, value, options) &&
            (!options.customerId || value.customerId === options.customerId) &&
            (!options.search ||
              value.make.toLowerCase().includes(options.search.toLowerCase()) ||
              value.model
                .toLowerCase()
                .includes(options.search.toLowerCase()) ||
              value.registrationNumber.includes(
                normalizeRegistration(options.search),
              )),
        )
        .sort((a, b) =>
          a.registrationNumber.localeCompare(b.registrationNumber),
        );
      return {
        items: values.slice(
          (options.page - 1) * options.limit,
          options.page * options.limit,
        ),
        total: values.length,
      };
    },
    async findById(actor, id, options) {
      const value = records.get(id);
      return readable(actor, value, options) ? value : null;
    },
    async create(actor, details) {
      requireOwner(actor, details.customerId);
      unique(details.registrationNumber);
      return store.add(details);
    },
    async update(actor, id, details) {
      const value = records.get(id);
      if (!readable(actor, value)) throw vehicleNotFound();
      requireOwner(actor, value.customerId);
      if (details.registrationNumber) unique(details.registrationNumber, id);
      Object.assign(value, details, { updatedAt: new Date() });
      return value;
    },
    async archive(actor, id, now) {
      const value = records.get(id);
      if (!readable(actor, value, { includeArchived: actor.role === 'admin' }))
        throw vehicleNotFound();
      if (value.archivedAt) return;
      if (blocked.has(id))
        throw new VehicleError(
          409,
          'RECORD_IN_USE',
          'Resolve active work first.',
        );
      value.archivedAt = new Date(now);
    },
    async history(actor, id, options) {
      if (!(await store.findById(actor, id, options))) throw vehicleNotFound();
      const values = [...jobs.values()].filter(
        (job) =>
          job.vehicleId === id &&
          (actor.role !== 'mechanic' || job.mechanicId === actor.id),
      );
      return {
        items: values.slice(
          (options.page - 1) * options.limit,
          options.page * options.limit,
        ),
        total: values.length,
      };
    },
  };
  customers.set(owner.customerId, { _id: owner.customerId, userId: owner.id });
  customers.set(other.customerId, { _id: other.customerId, userId: other.id });
  return store;
}
