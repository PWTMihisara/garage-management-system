import { AuthError } from '../auth/errors.js';
import { jobConflict, jobNotFound } from './errors.js';

const forbidden = () =>
  new AuthError(
    403,
    'FORBIDDEN',
    'You do not have permission to change this job.',
  );

export function planJobChange(current, actor, changes) {
  if (!current || current.archivedAt) throw jobNotFound();
  if (actor.role === 'customer') throw forbidden();
  if (actor.role === 'mechanic' && String(current.mechanicId) !== actor.id)
    throw jobNotFound();
  if (['completed', 'cancelled'].includes(current.status))
    throw jobConflict('INVALID_TRANSITION', 'Terminal jobs cannot be changed.');

  if (
    actor.role === 'mechanic' &&
    Object.keys(changes).some(
      (key) =>
        ![
          'expectedVersion',
          'status',
          'customerNote',
          'internalNotes',
        ].includes(key),
    )
  )
    throw forbidden();

  const result = {};
  for (const field of [
    'mechanicId',
    'summary',
    'customerNote',
    'internalNotes',
  ])
    if (Object.hasOwn(changes, field)) result[field] = changes[field];

  if (changes.status !== undefined) {
    const transitions = {
      waiting: [
        'in_progress',
        ...(actor.role === 'admin' ? ['cancelled'] : []),
      ],
      in_progress: ['completed'],
    };
    if (!transitions[current.status]?.includes(changes.status))
      throw jobConflict(
        'INVALID_TRANSITION',
        'That job status transition is not allowed.',
      );
    result.status = changes.status;
  }
  if (Object.keys(result).length === 0)
    throw new AuthError(
      400,
      'VALIDATION_ERROR',
      'Provide at least one job change.',
    );
  return result;
}

export function assertCanArchive(current, actor) {
  if (actor.role !== 'admin') throw forbidden();
  if (!current || current.archivedAt) throw jobNotFound();
  if (!['completed', 'cancelled'].includes(current.status))
    throw jobConflict(
      'JOB_ACTIVE',
      'Only completed or cancelled jobs can be archived.',
    );
}
