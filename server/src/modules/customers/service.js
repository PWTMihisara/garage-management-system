import { assertCustomerScope } from '../../middleware/auth.js';
import { AuthError, unauthenticated } from '../auth/errors.js';
import { customerNotFound } from './errors.js';
import {
  validateCustomerBody,
  validateCustomerId,
  validateCustomerQuery,
  validateArchiveBody,
} from './validation.js';

export async function createRegisteredCustomer(Customer, details, { session }) {
  // Explicit new profile: matching a walk-in email never links that record.
  const [customer] = await Customer.create(
    [
      {
        userId: details.userId,
        fullName: details.fullName,
        email: details.email,
        phone: details.phone,
      },
    ],
    { session },
  );
  return customer;
}

export function customerResponse(customer) {
  const iso = (value) => (value ? new Date(value).toISOString() : null);
  return {
    id: String(customer._id),
    fullName: customer.fullName,
    email: customer.email,
    phone: customer.phone,
    address: customer.address || '',
    hasAccount: Boolean(customer.userId),
    archivedAt: iso(customer.archivedAt),
    createdAt: iso(customer.createdAt),
    updatedAt: iso(customer.updatedAt),
  };
}

function principal(actor, { admin = false } = {}) {
  if (!actor) throw unauthenticated();
  if (
    !['admin', 'customer'].includes(actor.role) ||
    (admin && actor.role !== 'admin')
  )
    throw new AuthError(
      403,
      'FORBIDDEN',
      'You do not have permission to manage these customer records.',
    );
}

function archiveScope(actor, options) {
  if (options.includeArchived && actor.role !== 'admin')
    throw new AuthError(
      403,
      'FORBIDDEN',
      'Only administrators can view archived records.',
    );
}

export function createCustomerService({
  store,
  clock = Date.now,
  onSessionsRevoked = () => {},
}) {
  return {
    async list(actor, query) {
      principal(actor);
      const options = validateCustomerQuery(query);
      archiveScope(actor, options);
      const result = await store.list(actor, options);
      return {
        data: result.items.map(customerResponse),
        meta: { page: options.page, limit: options.limit, total: result.total },
      };
    },
    async get(actor, id, query) {
      principal(actor);
      id = validateCustomerId(id);
      assertCustomerScope(actor, id);
      const options = validateCustomerQuery(query, { detail: true });
      archiveScope(actor, options);
      const customer = await store.findById(actor, id, options);
      if (!customer) throw customerNotFound();
      return customerResponse(customer);
    },
    async create(actor, body) {
      principal(actor, { admin: true });
      return customerResponse(
        await store.create(actor, validateCustomerBody(body)),
      );
    },
    async update(actor, id, body) {
      principal(actor);
      id = validateCustomerId(id);
      assertCustomerScope(actor, id);
      const details = validateCustomerBody(body, { partial: true });
      const customer = await store.update(actor, id, details);
      if (!customer) throw customerNotFound();
      return customerResponse(customer);
    },
    async archive(actor, id, body) {
      principal(actor);
      id = validateCustomerId(id);
      assertCustomerScope(actor, id);
      validateArchiveBody(body);
      const result = await store.archive(actor, id, clock());
      onSessionsRevoked(result.revoked);
    },
  };
}
