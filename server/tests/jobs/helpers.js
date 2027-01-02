import { AuthError } from '../../src/modules/auth/errors.js';

const id = (value) => value.toLowerCase().padStart(24, '0');
export const jobIds = {
  ownerVehicle: id('201'),
  otherVehicle: id('202'),
  appointment: id('301'),
};

const missing = () =>
  new AuthError(404, 'NOT_FOUND', 'The requested job was not found.');
const conflict = () =>
  new AuthError(
    409,
    'VERSION_CONFLICT',
    'This job changed since it was loaded.',
  );

export function memoryJobStore(users) {
  const records = new Map();
  const vehicles = new Map([
    [jobIds.ownerVehicle, users.owner.customerId],
    [jobIds.otherVehicle, users.other.customerId],
  ]);
  const appointments = new Map([
    [
      jobIds.appointment,
      { vehicleId: jobIds.ownerVehicle, status: 'confirmed' },
    ],
  ]);
  let serial = 900;

  function canRead(actor, job, includeArchived = false) {
    if (!job || (!includeArchived && job.archivedAt)) return false;
    if (actor.role === 'admin') return true;
    if (actor.role === 'mechanic') return job.mechanicId === actor.id;
    return vehicles.get(job.vehicleId) === actor.customerId;
  }

  return {
    records,
    appointments,
    async initialize() {},
    async list(actor, options) {
      const items = [...records.values()]
        .filter((job) => canRead(actor, job, options.includeArchived))
        .filter(
          (job) => !options.vehicleId || job.vehicleId === options.vehicleId,
        )
        .filter((job) => !options.status || job.status === options.status)
        .filter(
          (job) => !options.mechanicId || job.mechanicId === options.mechanicId,
        )
        .sort((a, b) => b.createdAt - a.createdAt);
      return {
        items: items.slice(
          (options.page - 1) * options.limit,
          options.page * options.limit,
        ),
        total: items.length,
      };
    },
    async findById(actor, recordId, options) {
      const job = records.get(recordId);
      return canRead(actor, job, options.includeArchived) ? { ...job } : null;
    },
    async create(_actor, values) {
      if (!vehicles.has(values.vehicleId)) throw missing();
      if (!users.mechanics.has(values.mechanicId))
        throw new AuthError(
          400,
          'VALIDATION_ERROR',
          'Choose an active mechanic.',
        );
      if (values.appointmentId) {
        const appointment = appointments.get(values.appointmentId);
        if (!appointment || appointment.status !== 'confirmed')
          throw new AuthError(
            409,
            'INVALID_TRANSITION',
            'Only confirmed appointments can convert.',
          );
        if (appointment.vehicleId !== values.vehicleId) throw missing();
        if (
          [...records.values()].some(
            (item) => item.appointmentId === values.appointmentId,
          )
        )
          throw new AuthError(
            409,
            'INVALID_TRANSITION',
            'Appointment already converted.',
          );
        appointment.status = 'converted';
      }
      const now = new Date();
      const job = {
        _id: id(String(++serial)),
        ...values,
        status: 'waiting',
        version: 0,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      records.set(job._id, job);
      return { ...job };
    },
    async change(actor, recordId, expectedVersion, fields) {
      const job = records.get(recordId);
      if (!canRead(actor, job)) throw missing();
      if (job.version !== expectedVersion) throw conflict();
      Object.assign(job, fields, {
        version: job.version + 1,
        updatedAt: new Date(),
      });
      return { ...job };
    },
    async archive(_actor, recordId, expectedVersion) {
      const job = records.get(recordId);
      if (!job || job.archivedAt) throw missing();
      if (job.version !== expectedVersion) throw conflict();
      if (!['completed', 'cancelled'].includes(job.status))
        throw new AuthError(
          409,
          'JOB_ACTIVE',
          'Only terminal jobs can be archived.',
        );
      job.archivedAt = new Date();
      job.version += 1;
      return { ...job };
    },
  };
}
