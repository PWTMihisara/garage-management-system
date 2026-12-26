import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  validateSlot,
  validateDate,
  localDate,
  eligibleSlots,
  HORIZON_MS,
} from '../../../src/modules/appointments/schedule.js';
import { NOW, SLOT } from '../helpers.js';
test('Colombo schedule produces eight Monday starts and closes Sundays', () => {
  assert.equal(localDate(Date.parse('2030-01-06T20:00:00Z')), '2030-01-07');
  const slots = eligibleSlots('2030-01-07', NOW);
  assert.equal(slots.length, 8);
  assert.equal(slots[0], SLOT);
  assert.equal(slots.at(-1), '2030-01-07T10:30:00.000Z');
  assert.deepEqual(eligibleSlots('2030-01-13', NOW), []);
  assert.equal(
    eligibleSlots('2030-01-07', Date.parse('2030-01-07T03:30:00Z')).length,
    7,
  );
});
test('invalid calendar dates, local timestamps, off-hour, past and out-of-horizon slots fail', () => {
  for (const value of [
    '2030-02-30T03:30:00Z',
    '2030-01-07T09:00:00+05:30',
    '2030-01-07T03:45:00Z',
    '2030-01-07T02:30:00Z',
    '2030-01-07T11:30:00Z',
    '2030-01-13T03:30:00Z',
    '2030-01-07T03:30:01Z',
    '2030-01-07T03:30:00.100Z',
  ])
    assert.throws(() => validateSlot(value, NOW), { status: 400 });
  assert.throws(() => validateSlot(SLOT, Date.parse(SLOT)), { status: 400 });
  assert.throws(() => validateSlot('2030-02-07T03:30:00Z', NOW), {
    status: 400,
  });
  assert.throws(() => validateDate('2030-02-30'), { status: 400 });
  assert.throws(() => eligibleSlots('2030-01-06', NOW), { status: 400 });
});
test('booking horizon is an exact rolling 30 days and includes its boundary', () => {
  const boundary = Date.parse(SLOT);
  assert.equal(validateSlot(SLOT, boundary - HORIZON_MS), SLOT);
  assert.throws(() => validateSlot(SLOT, boundary - HORIZON_MS - 1), {
    status: 400,
  });
  assert.equal(validateSlot('2030-01-07T03:30:00Z', NOW), SLOT);
});
