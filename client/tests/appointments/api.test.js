import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createAppointmentApi,
  colomboDate,
  formatSlot,
  editable,
  cancellable,
  appointmentChanges,
} from '../../src/features/appointments/api.js';
const id = '1'.repeat(24),
  slot = '2030-01-07T03:30:00.000Z';
test('appointment writes send the current version and cancellation uses protected DELETE JSON', async () => {
  const calls = [],
    api = createAppointmentApi(async (path, options) => {
      calls.push({ path, ...options });
      return { data: { id } };
    });
  await api.create({ vehicleId: id, slotStart: slot });
  await api.update(id, { expectedVersion: 3, status: 'confirmed' });
  await api.cancel(id, 4);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[1].body.expectedVersion, 3);
  assert.equal(calls[2].method, 'DELETE');
  assert.deepEqual(calls[2].body, { expectedVersion: 4 });
  await assert.rejects(api.get('../foreign'), TypeError);
});
test('availability and filters are encoded and cancellation signals propagate', async () => {
  const calls = [],
    api = createAppointmentApi(async (path, options) => {
      calls.push({ path, ...options });
      return { data: { slots: [] }, meta: { total: 0 } };
    });
  const controller = new AbortController();
  await api.availability('2030-01-07', controller.signal);
  await api.list({ page: 1, status: '', includeArchived: false });
  assert.equal(calls[0].path, '/appointments/availability?date=2030-01-07');
  assert.equal(calls[0].signal, controller.signal);
  assert.equal(calls[1].path, '/appointments?page=1');
});
test('display dates use Colombo and edits carry only changed fields with the latest version', () => {
  assert.equal(colomboDate('2030-01-06T20:00:00Z'), '2030-01-07');
  assert.match(formatSlot(slot), /09:00/);
  const previous = {
    version: 4,
    slotStart: slot,
    serviceDescription: 'Oil service',
  };
  assert.deepEqual(
    appointmentChanges(
      { slotStart: slot, serviceDescription: ' New description ' },
      previous,
    ),
    { expectedVersion: 4, serviceDescription: 'New description' },
  );
});
test('screen actions match future booking lifecycle and role permissions', () => {
  const record = { slotStart: slot, status: 'requested', archivedAt: null },
    now = Date.parse(slot) - 1;
  assert.equal(editable(record, false, now), true);
  assert.equal(cancellable(record, now), true);
  assert.equal(editable({ ...record, status: 'confirmed' }, false, now), false);
  assert.equal(editable({ ...record, status: 'confirmed' }, true, now), true);
  for (const status of ['converted', 'cancelled']) {
    assert.equal(editable({ ...record, status }, true, now), false);
    assert.equal(cancellable({ ...record, status }, now), false);
  }
  assert.equal(cancellable(record, Date.parse(slot)), false);
});
