import { useEffect, useState } from 'react';
import { editable, cancellable, formatSlot } from './api.js';
export default function AppointmentDetail({
  appointment,
  api,
  admin,
  onEdit,
  onCancel,
  onConfirm,
  onReload,
}) {
  const [vehicle, setVehicle] = useState(null),
    [vehicleError, setVehicleError] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setVehicle(null);
    setVehicleError('');
    api
      .vehicle(appointment.vehicleId, admin, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setVehicle(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setVehicleError(failure.message);
      });
    return () => controller.abort();
  }, [api, appointment.vehicleId, admin]);
  return (
    <section
      className="customer-panel"
      aria-labelledby="appointment-detail-title"
    >
      <span
        className={`customer-tag ${appointment.archivedAt ? 'archived' : ''}`}
      >
        {appointment.status}
      </span>
      <h2 id="appointment-detail-title">{formatSlot(appointment.slotStart)}</h2>
      <p className="customer-hint">
        Asia/Colombo · {appointment.durationMinutes} minutes
      </p>
      <dl className="customer-contact-list">
        <dt>Vehicle</dt>
        <dd>
          {vehicle
            ? `${vehicle.registrationNumber} · ${vehicle.make} ${vehicle.model}`
            : vehicleError || 'Loading vehicle…'}
        </dd>
        <dt>Service</dt>
        <dd className="appointment-description">
          {appointment.serviceDescription}
        </dd>
      </dl>
      {error && (
        <p className="customer-error" role="alert">
          {error}{' '}
          <button
            type="button"
            className="customer-secondary"
            disabled={busy}
            onClick={onReload}
          >
            Reload latest details
          </button>
        </p>
      )}
      <div className="customer-actions">
        <button
          className="customer-secondary"
          type="button"
          disabled={busy}
          onClick={onReload}
        >
          Reload latest details
        </button>
        {editable(appointment, admin) && (
          <button
            className="customer-primary"
            type="button"
            disabled={busy}
            onClick={onEdit}
          >
            Edit booking
          </button>
        )}
        {admin &&
          appointment.status === 'requested' &&
          cancellable(appointment) && (
            <button
              className="customer-primary"
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  await onConfirm();
                } catch (failure) {
                  setError(failure.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Confirming…' : 'Confirm booking'}
            </button>
          )}
        {cancellable(appointment) && (
          <button
            className="customer-danger"
            type="button"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel booking
          </button>
        )}
      </div>
      {!cancellable(appointment) && (
        <p className="customer-hint">
          Past, cancelled and converted bookings are retained read-only.
        </p>
      )}
    </section>
  );
}
