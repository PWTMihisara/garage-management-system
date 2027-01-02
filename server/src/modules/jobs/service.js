import { EventEmitter } from 'node:events';
import { AuthError, unauthenticated } from '../auth/errors.js';
import { jobNotFound } from './errors.js';
import { planJobChange, assertCanArchive } from './rules.js';
import {
  validateArchive,
  validateCreate,
  validateId,
  validateQuery,
  validateUpdate,
} from './validation.js';

const iso = (value) => (value ? new Date(value).toISOString() : null);

export function jobResponse(value, role) {
  return {
    id: String(value._id),
    vehicleId: String(value.vehicleId),
    appointmentId: value.appointmentId ? String(value.appointmentId) : null,
    ...(role === 'customer' ? {} : { mechanicId: String(value.mechanicId) }),
    summary: value.summary,
    customerNote: value.customerNote || '',
    ...(role === 'customer'
      ? {}
      : { internalNotes: value.internalNotes || '' }),
    status: value.status,
    version: value.version,
    archivedAt: iso(value.archivedAt),
    createdAt: iso(value.createdAt),
    updatedAt: iso(value.updatedAt),
  };
}

function principal(actor, roles = ['admin', 'customer', 'mechanic']) {
  if (!actor) throw unauthenticated();
  if (!roles.includes(actor.role))
    throw new AuthError(
      403,
      'FORBIDDEN',
      'Your role cannot manage repair jobs.',
    );
}

function queryOptions(actor, query, mode) {
  const options = validateQuery(query, mode);
  if (options.includeArchived && actor.role !== 'admin')
    throw new AuthError(
      403,
      'FORBIDDEN',
      'Only administrators can view archived jobs.',
    );
  return options;
}

export function createJobService({ store }) {
  const events = new EventEmitter();
  return {
    events,
    async list(actor, query) {
      principal(actor);
      const options = queryOptions(actor, query);
      const { items, total } = await store.list(actor, options);
      return {
        data: items.map((item) => jobResponse(item, actor.role)),
        meta: { page: options.page, limit: options.limit, total },
      };
    },
    async get(actor, id, query) {
      principal(actor);
      const job = await store.findById(
        actor,
        validateId(id),
        queryOptions(actor, query, { detail: true }),
      );
      if (!job) throw jobNotFound();
      return jobResponse(job, actor.role);
    },
    async create(actor, body) {
      principal(actor, ['admin']);
      const values = validateCreate(body);
      return jobResponse(await store.create(actor, values), actor.role);
    },
    async update(actor, id, body) {
      principal(actor, ['admin', 'mechanic']);
      const jobId = validateId(id);
      const changes = validateUpdate(body);
      const current = await store.findById(actor, jobId, {});
      if (!current) throw jobNotFound();
      const fields = planJobChange(current, actor, changes);
      const updated = await store.change(
        actor,
        jobId,
        changes.expectedVersion,
        fields,
      );
      if (String(updated.mechanicId) !== String(current.mechanicId))
        events.emit('assignmentChanged', { jobId });
      if (updated.status !== current.status)
        events.emit('statusUpdated', {
          jobId,
          status: updated.status,
          version: updated.version,
          updatedAt: iso(updated.updatedAt),
        });
      return jobResponse(updated, actor.role);
    },
    async archive(actor, id, body) {
      principal(actor, ['admin']);
      const jobId = validateId(id);
      const version = validateArchive(body);
      const current = await store.findById(actor, jobId, {
        includeArchived: true,
      });
      assertCanArchive(current, actor);
      return jobResponse(
        await store.archive(actor, jobId, version),
        actor.role,
      );
    },
  };
}
