import { useEffect, useState } from 'react';
import VehiclePicker from './VehiclePicker.jsx';
import { colomboDate, formatSlot, appointmentChanges } from './api.js';
export default function AppointmentEditor({
  appointment,
  api,
  onSave,
  onCancel,
  onReload,
}) {
  const now = Date.now();
  const [vehicle, setVehicle] = useState(null),
    [date, setDate] = useState(
      appointment ? colomboDate(appointment.slotStart) : colomboDate(now),
    );
  const [slot, setSlot] = useState(appointment?.slotStart || ''),
    [description, setDescription] = useState(
      appointment?.serviceDescription || '',
    );
  const [available, setAvailable] = useState([]),
    [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(''),
    [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [fields, setFields] = useState({});
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    setAvailable([]);
    if (!date) {
      setLoading(false);
      return () => controller.abort();
    }
    api
      .availability(date, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setAvailable(result.slots);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setLoadError(failure.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, date, retry]);
  const choices = [...available];
  if (
    appointment &&
    colomboDate(appointment.slotStart) === date &&
    new Date(appointment.slotStart).getTime() > now &&
    !choices.includes(appointment.slotStart)
  )
    choices.push(appointment.slotStart);
  choices.sort();
  const changes = appointment
    ? appointmentChanges(
        { slotStart: slot, serviceDescription: description },
        appointment,
      )
    : null;
  async function save(event) {
    event.preventDefault();
    setError('');
    setFields({});
    if (!slot || !choices.includes(slot) || (!appointment && !vehicle)) {
      setError('Choose a vehicle and an available time.');
      return;
    }
    setBusy(true);
    try {
      await onSave(
        appointment
          ? changes
          : {
              vehicleId: vehicle.id,
              slotStart: slot,
              serviceDescription: description.trim(),
            },
      );
    } catch (failure) {
      setError(
        failure.code === 'NETWORK_ERROR'
          ? 'The booking could not be confirmed. Reload appointments before submitting again.'
          : failure.message,
      );
      setFields(failure.fields || {});
      if (failure.code === 'SLOT_CONFLICT') {
        setSlot('');
        setRetry((value) => value + 1);
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="customer-panel customer-editor"
      aria-labelledby="appointment-form-title"
    >
      <p className="eyebrow">MAKE TIME FOR YOUR VEHICLE</p>
      <h2 id="appointment-form-title">
        {appointment ? 'Edit appointment' : 'Book a service'}
      </h2>
      <p className="customer-hint">
        Monday–Saturday, hourly starts 09:00–16:00. All times are Asia/Colombo.
        Book up to 30 days ahead.
      </p>
      {error && (
        <p className="customer-error" role="alert">
          {error}
          {appointment && (
            <button
              type="button"
              className="customer-secondary"
              disabled={busy}
              onClick={onReload}
            >
              Reload latest booking
            </button>
          )}
        </p>
      )}
      <form onSubmit={save}>
        {!appointment && (
          <VehiclePicker
            api={api}
            selected={vehicle}
            onSelect={setVehicle}
            disabled={busy}
          />
        )}
        <fieldset disabled={busy}>
          <label htmlFor="appointment-date">Service date (Colombo)</label>
          <input
            id="appointment-date"
            type="date"
            required
            min={colomboDate(now)}
            max={colomboDate(now + 30 * 86400000)}
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              setSlot('');
            }}
          />
          {loading ? (
            <p role="status">Checking availability…</p>
          ) : loadError ? (
            <p className="customer-error" role="alert">
              {loadError}{' '}
              <button
                type="button"
                onClick={() => setRetry((value) => value + 1)}
              >
                Retry
              </button>
            </p>
          ) : (
            <>
              <label htmlFor="appointment-slot">Start time · 60 minutes</label>
              <select
                id="appointment-slot"
                required
                value={slot}
                aria-invalid={Boolean(fields.slotStart)}
                onChange={(event) => setSlot(event.target.value)}
              >
                <option value="">Choose a time</option>
                {choices.map((start) => (
                  <option key={start} value={start}>
                    {formatSlot(start)}
                    {start === appointment?.slotStart
                      ? ' · current booking'
                      : ''}
                  </option>
                ))}
              </select>
              {!choices.length && (
                <p className="customer-hint">
                  No available times on this date. Sundays are closed; choose
                  another day.
                </p>
              )}
            </>
          )}
          {fields.slotStart && (
            <p className="customer-field-error">{fields.slotStart}</p>
          )}
          <label htmlFor="appointment-description">Service description</label>
          <textarea
            id="appointment-description"
            required
            maxLength={2000}
            rows={4}
            value={description}
            aria-invalid={Boolean(fields.serviceDescription)}
            onChange={(event) => setDescription(event.target.value)}
          />
          {fields.serviceDescription && (
            <p className="customer-field-error">{fields.serviceDescription}</p>
          )}
          <div className="customer-actions">
            <button
              className="customer-primary"
              type="submit"
              disabled={
                loading ||
                Boolean(loadError) ||
                !slot ||
                !description.trim() ||
                (!appointment && !vehicle) ||
                (appointment && Object.keys(changes).length === 1)
              }
            >
              {busy
                ? 'Saving…'
                : appointment
                  ? 'Save changes'
                  : 'Request appointment'}
            </button>
            <button
              className="customer-secondary"
              type="button"
              onClick={onCancel}
            >
              Cancel
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
