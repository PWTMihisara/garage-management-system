import { AuthError, unauthenticated } from '../auth/errors.js';
import {
  validateId,
  validateVehicleBody,
  validateVehicleQuery,
  validateArchiveBody,
} from './validation.js';
import { vehicleNotFound, registrationConflict } from './errors.js';
const iso = (value) => (value ? new Date(value).toISOString() : null);
export function vehicleResponse(value) {
  return {
    id: String(value._id),
    customerId: String(value.customerId),
    registrationNumber: value.registrationNumber,
    make: value.make,
    model: value.model,
    year: value.year ?? null,
    archivedAt: iso(value.archivedAt),
    createdAt: iso(value.createdAt),
    updatedAt: iso(value.updatedAt),
  };
}
function principal(actor, mechanic = false) {
  if (!actor) throw unauthenticated();
  if (
    !(
      mechanic ? ['admin', 'customer', 'mechanic'] : ['admin', 'customer']
    ).includes(actor.role)
  )
    throw new AuthError(403, 'FORBIDDEN', 'Your role cannot manage vehicles.');
}
function queryOptions(actor, query, mode = {}) {
  const options = validateVehicleQuery(query, mode);
  if (options.includeArchived && actor.role !== 'admin')
    throw new AuthError(
      403,
      'FORBIDDEN',
      'Only administrators can view archived vehicles.',
    );
  if (options.customerId && actor.role !== 'admin')
    throw new AuthError(
      403,
      'FORBIDDEN',
      'Customer filters are available only to administrators.',
    );
  return options;
}
async function uniqueWrite(operation) {
  try {
    return vehicleResponse(await operation());
  } catch (error) {
    if (error.code === 11000) throw registrationConflict();
    throw error;
  }
}
export function createVehicleService({ store, clock = Date.now }) {
  return {
    async list(actor, query) {
      principal(actor);
      const options = queryOptions(actor, query);
      const result = await store.list(actor, options);
      return {
        data: result.items.map(vehicleResponse),
        meta: { page: options.page, limit: options.limit, total: result.total },
      };
    },
    async get(actor, id, query) {
      principal(actor, true);
      id = validateId(id);
      const vehicle = await store.findById(
        actor,
        id,
        queryOptions(actor, query, { detail: true }),
      );
      if (!vehicle) throw vehicleNotFound();
      return vehicleResponse(vehicle);
    },
    async create(actor, body) {
      principal(actor);
      const values = validateVehicleBody(body, {
        admin: actor.role === 'admin',
      });
      const customerId =
        values.customerId || validateId(actor.customerId, 'customerId');
      return uniqueWrite(() => store.create(actor, { ...values, customerId }));
    },
    async update(actor, id, body) {
      principal(actor);
      id = validateId(id);
      const values = validateVehicleBody(body, { partial: true });
      return uniqueWrite(() => store.update(actor, id, values));
    },
    async archive(actor, id, body) {
      principal(actor);
      id = validateId(id);
      validateArchiveBody(body);
      await store.archive(actor, id, clock());
    },
    async history(actor, id, query) {
      principal(actor, true);
      id = validateId(id);
      const options = queryOptions(actor, query, { history: true });
      const result = await store.history(actor, id, options);
      return {
        data: result.items.map((job) => ({
          id: String(job._id),
          vehicleId: String(job.vehicleId),
          summary: job.summary,
          status: job.status,
          customerNote: job.customerNote || '',
          createdAt: iso(job.createdAt),
          updatedAt: iso(job.updatedAt),
          archivedAt: iso(job.archivedAt),
          ...(actor.role === 'customer'
            ? {}
            : {
                internalNotes: job.internalNotes || '',
                mechanicId: job.mechanicId ? String(job.mechanicId) : null,
              }),
        })),
        meta: { page: options.page, limit: options.limit, total: result.total },
      };
    },
  };
}
