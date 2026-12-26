import { AppointmentError } from './errors.js';
export const TIME_ZONE = 'Asia/Colombo';
export const DURATION_MINUTES = 60;
export const HORIZON_MS = 30 * 86400000;
const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'short',
  hourCycle: 'h23',
});
export function localParts(value) {
  return Object.fromEntries(
    formatter
      .formatToParts(new Date(value))
      .map((part) => [part.type, part.value]),
  );
}
export function localDate(value) {
  const p = localParts(value);
  return `${p.year}-${p.month}-${p.day}`;
}
function invalid(message, field) {
  throw new AppointmentError(400, 'VALIDATION_ERROR', message, {
    [field]: message,
  });
}
export function validateDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    invalid('Choose a date in YYYY-MM-DD format.', 'date');
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  )
    invalid('Choose a real calendar date.', 'date');
  return value;
}
export function validateSlot(value, now) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00(?:\.000)?Z$/.test(value)
  )
    invalid('Choose a valid UTC appointment slot.', 'slotStart');
  const timestamp = Date.parse(value);
  if (
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString() !== value.replace(/:00Z$/, ':00.000Z')
  )
    invalid('Choose a real appointment date and time.', 'slotStart');
  const p = localParts(timestamp);
  if (timestamp <= now || timestamp > now + HORIZON_MS)
    invalid('Choose a future slot within the next 30 days.', 'slotStart');
  if (
    p.weekday === 'Sun' ||
    Number(p.hour) < 9 ||
    Number(p.hour) > 16 ||
    p.minute !== '00'
  )
    invalid(
      'Choose an hourly slot Monday–Saturday, 09:00–16:00 Asia/Colombo.',
      'slotStart',
    );
  return new Date(timestamp).toISOString();
}
export function eligibleSlots(date, now) {
  validateDate(date);
  if (date < localDate(now) || date > localDate(now + HORIZON_MS))
    invalid('Choose a date within the next 30 days.', 'date');
  const starts = [];
  for (let hour = 9; hour <= 16; hour++) {
    const candidate = new Date(
      `${date}T${String(hour).padStart(2, '0')}:00:00+05:30`,
    ).toISOString();
    try {
      starts.push(validateSlot(candidate, now));
    } catch (error) {
      if (!(error instanceof AppointmentError)) throw error;
    }
  }
  return starts;
}
