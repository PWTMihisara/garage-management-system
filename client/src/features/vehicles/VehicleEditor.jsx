import { useState } from 'react';
import { vehiclePayload, changedVehicleFields } from './api.js';
import CustomerPicker from './CustomerPicker.jsx';
export default function VehicleEditor({
  vehicle,
  admin,
  api,
  onSave,
  onCancel,
}) {
  const [form, setForm] = useState({
    registrationNumber: vehicle?.registrationNumber || '',
    make: vehicle?.make || '',
    model: vehicle?.model || '',
    year: vehicle?.year ?? '',
  });
  const [owner, setOwner] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [fields, setFields] = useState({});
  const changed =
    !vehicle || Object.keys(changedVehicleFields(form, vehicle)).length > 0;
  async function save(event) {
    event.preventDefault();
    setError('');
    setFields({});
    if (!vehicle && admin && !owner) {
      setError('Select an active customer first.');
      return;
    }
    setBusy(true);
    try {
      await onSave(
        vehicle
          ? changedVehicleFields(form, vehicle)
          : {
              ...vehiclePayload(form),
              ...(admin ? { customerId: owner.id } : {}),
            },
      );
    } catch (failure) {
      setError(
        failure.code === 'NETWORK_ERROR'
          ? 'The save could not be confirmed. Refresh records before submitting again.'
          : failure.message,
      );
      setFields(failure.fields || {});
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="customer-panel customer-editor"
      aria-labelledby="vehicle-form-title"
    >
      <p className="eyebrow">VEHICLE DETAILS</p>
      <h2 id="vehicle-form-title">
        {vehicle ? 'Edit vehicle' : 'Register a vehicle'}
      </h2>
      <p className="customer-hint">
        Registration ignores spaces and hyphens. Ownership cannot be changed
        here.
      </p>
      {error && (
        <p role="alert" className="customer-error">
          {error}
        </p>
      )}
      <form onSubmit={save}>
        {!vehicle && admin && (
          <CustomerPicker
            api={api}
            selected={owner}
            onSelect={setOwner}
            disabled={busy}
          />
        )}
        <fieldset disabled={busy}>
          {[
            ['registrationNumber', 'Registration number', 'text', 30],
            ['make', 'Make', 'text', 120],
            ['model', 'Model', 'text', 120],
            ['year', 'Year (optional)', 'number'],
          ].map(([key, label, type, maxLength]) => (
            <div key={key}>
              <label htmlFor={`vehicle-${key}`}>{label}</label>
              <input
                id={`vehicle-${key}`}
                type={type}
                maxLength={maxLength}
                required={key !== 'year'}
                min={type === 'number' ? 1900 : undefined}
                max={
                  type === 'number' ? new Date().getFullYear() + 1 : undefined
                }
                step={type === 'number' ? 1 : undefined}
                value={form[key]}
                onChange={(event) =>
                  setForm((value) => ({ ...value, [key]: event.target.value }))
                }
                aria-invalid={Boolean(fields[key])}
                aria-describedby={
                  fields[key] ? `vehicle-error-${key}` : undefined
                }
              />
              {fields[key] && (
                <p className="customer-field-error" id={`vehicle-error-${key}`}>
                  {fields[key]}
                </p>
              )}
            </div>
          ))}
          <div className="customer-actions">
            <button
              type="submit"
              className="customer-primary"
              disabled={!changed || (!vehicle && admin && !owner)}
            >
              {busy ? 'Saving…' : vehicle ? 'Save changes' : 'Register vehicle'}
            </button>
            <button
              type="button"
              className="customer-secondary"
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
