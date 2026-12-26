import { AuthError, unauthenticated } from '../auth/errors.js';
import {
  validateAppointmentBody,
  validateCancellation,
  validateQuery,
  validateId,
} from './validation.js';
import { appointmentNotFound, slotConflict } from './errors.js';
import { eligibleSlots, TIME_ZONE, DURATION_MINUTES } from './schedule.js';
const iso = (value) => (value ? new Date(value).toISOString() : null);
export function appointmentResponse(value) {
  return {
    id: String(value._id),
    vehicleId: String(value.vehicleId),
    slotStart: iso(value.slotStart),
    durationMinutes: value.durationMinutes,
    serviceDescription: value.serviceDescription,
    status: value.status,
    version: value.version,
    archivedAt: iso(value.archivedAt),
    createdAt: iso(value.createdAt),
    updatedAt: iso(value.updatedAt),
  };
}
function principal(actor) {
  if (!actor) throw unauthenticated();
  if (!['admin', 'customer'].includes(actor.role))
    throw new AuthError(
      403,
      'FORBIDDEN',
      'Your role cannot manage appointments.',
    );
}
function options(actor, query, mode) {
  const result = validateQuery(query, mode);
  if (result.includeArchived && actor.role !== 'admin')
    throw new AuthError(
      403,
      'FORBIDDEN',
      'Only administrators can view archived bookings.',
    );
  return result;
}
async function write(operation) {
  try {
    return appointmentResponse(await operation());
  } catch (error) {
    if (error.code === 11000) throw slotConflict();
    throw error;
  }
}
export function createAppointmentService({ store, clock = Date.now }) {
  return {
    async list(actor, query) {
      principal(actor);
      const config = options(actor, query);
      const { items, total } = await store.list(actor, config);
      return {
        data: items.map(appointmentResponse),
        meta: { page: config.page, limit: config.limit, total },
      };
    },
    async get(actor, id, query) {
      principal(actor);
      const record = await store.findById(
        actor,
        validateId(id),
        options(actor, query, { detail: true }),
      );
      if (!record) throw appointmentNotFound();
      return appointmentResponse(record);
    },
    async availability(actor, query) {
      principal(actor);
      const { date } = validateQuery(query, { availability: true });
      const starts = eligibleSlots(date, clock());
      const busy = new Set(
        (await store.reserved(starts)).map((value) => iso(value.slotStart)),
      );
      return {
        date,
        timeZone: TIME_ZONE,
        durationMinutes: DURATION_MINUTES,
        slots: starts.filter((value) => !busy.has(value)),
      };
    },
    async create(actor, body) {
      principal(actor);
      const values = validateAppointmentBody(body, { now: clock() });
      return write(() => store.create(actor, values, clock));
    },
    async update(actor, id, body) {
      principal(actor);
      const values = validateAppointmentBody(body, {
        partial: true,
        now: clock(),
      });
      return write(() => store.change(actor, validateId(id), values, clock));
    },
    async cancel(actor, id, body) {
      principal(actor);
      await write(() =>
        store.change(actor, validateId(id), validateCancellation(body), clock),
      );
    },
  };
}
