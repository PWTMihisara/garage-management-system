import {
  CustomerError,
  customerNotFound,
} from '../../src/modules/customers/errors.js';

export function memoryCustomerStore(authStore) {
  const records = new Map();
  const blocked = new Set();
  let sequence = 500;
  const id = () => String(++sequence).padStart(24, '0');
  function visible(actor, record, includeArchived = false) {
    return (
      record &&
      (includeArchived || !record.archivedAt) &&
      (actor.role === 'admin' ||
        (record.userId === actor.id && record._id === actor.customerId))
    );
  }
  const store = {
    records,
    blocked,
    async initialize() {},
    add(details = {}) {
      const record = {
        _id: id(),
        fullName: 'Fictional Customer',
        email: 'contact@example.test',
        phone: '+94710000000',
        address: '',
        archivedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...details,
      };
      records.set(record._id, record);
      return record;
    },
    async list(actor, { page, limit, search, includeArchived }) {
      const items = [...records.values()]
        .filter(
          (record) =>
            visible(actor, record, includeArchived) &&
            (!search ||
              ['fullName', 'email', 'phone'].some((field) =>
                record[field].toLowerCase().includes(search.toLowerCase()),
              )),
        )
        .sort(
          (a, b) =>
            a.fullName.localeCompare(b.fullName) || a._id.localeCompare(b._id),
        );
      return {
        items: items.slice((page - 1) * limit, page * limit),
        total: items.length,
      };
    },
    async findById(actor, customerId, { includeArchived }) {
      const record = records.get(customerId);
      return visible(actor, record, includeArchived) ? { ...record } : null;
    },
    async create(_actor, details) {
      return store.add(details);
    },
    async update(actor, customerId, details) {
      const record = records.get(customerId);
      if (!visible(actor, record)) throw customerNotFound();
      Object.assign(record, details, { updatedAt: new Date() });
      if (details.fullName && record.userId && authStore)
        authStore.users.get(record.userId).displayName = details.fullName;
      return { ...record };
    },
    async archive(actor, customerId, now) {
      const record = records.get(customerId);
      if (actor.role === 'admin' && record?.archivedAt) return { revoked: [] };
      if (!visible(actor, record)) throw customerNotFound();
      if (blocked.has(customerId))
        throw new CustomerError(
          409,
          'RECORD_IN_USE',
          'Resolve future appointments and active repair jobs before archiving this customer.',
        );
      record.archivedAt = new Date(now);
      const revoked = [];
      if (record.userId && authStore) {
        authStore.users.get(record.userId).active = false;
        for (const session of authStore.sessions.values())
          if (session.userId === record.userId) {
            revoked.push(session._id);
            authStore.sessions.delete(session._id);
          }
      }
      return { revoked };
    },
  };
  return store;
}

export const admin = {
  id: '000000000000000000000001',
  role: 'admin',
  displayName: 'Fictional Admin',
};
export const owner = {
  id: '000000000000000000000002',
  role: 'customer',
  customerId: '000000000000000000000102',
  displayName: 'Fictional Owner',
};
export const other = {
  id: '000000000000000000000003',
  role: 'customer',
  customerId: '000000000000000000000103',
  displayName: 'Fictional Other',
};
export const contact = {
  fullName: ' New Customer ',
  email: 'CONTACT@Example.test ',
  phone: '+94 (71) 234-5678',
  address: '  Fictional address  ',
};
