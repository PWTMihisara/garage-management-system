import { useState } from 'react';
import { changedContactFields, contactPayload } from './api.js';

export default function CustomerEditor({ customer, onSave, onCancel }) {
  const creating = !customer;
  const [form, setForm] = useState({
    fullName: customer?.fullName || '',
    email: customer?.email || '',
    phone: customer?.phone || '',
    address: customer?.address || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});
  const hasChanges =
    creating || Object.keys(changedContactFields(form, customer)).length > 0;
  async function save(event) {
    event.preventDefault();
    setError('');
    setFields({});
    setBusy(true);
    try {
      await onSave(
        creating ? contactPayload(form) : changedContactFields(form, customer),
      );
    } catch (failure) {
      setError(
        failure.code === 'NETWORK_ERROR'
          ? 'The save could not be confirmed. Refresh the records before submitting again.'
          : failure.message,
      );
      setFields(failure.fields || {});
    } finally {
      setBusy(false);
    }
  }
  function input(key) {
    return {
      id: `customer-${key}`,
      value: form[key],
      onChange: (event) =>
        setForm((value) => ({ ...value, [key]: event.target.value })),
      'aria-invalid': Boolean(fields[key]),
      'aria-describedby': fields[key] ? `customer-error-${key}` : undefined,
    };
  }
  function fieldError(key) {
    return fields[key] ? (
      <p className="customer-field-error" id={`customer-error-${key}`}>
        {fields[key]}
      </p>
    ) : null;
  }
  return (
    <section
      className="customer-panel customer-editor"
      aria-labelledby="customer-form-title"
    >
      <p className="eyebrow">CONTACT DETAILS</p>
      <h2 id="customer-form-title">
        {creating ? 'New walk-in customer' : 'Edit customer profile'}
      </h2>
      <p className="customer-hint">
        {creating
          ? 'Create a customer record without a login account.'
          : 'Contact email changes do not change the account’s sign-in email.'}
      </p>
      {error && (
        <p className="customer-error" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          <label htmlFor="customer-fullName">Full name</label>
          <input
            {...input('fullName')}
            autoComplete="name"
            required
            maxLength={120}
          />
          {fieldError('fullName')}
          <label htmlFor="customer-email">Contact email</label>
          <input
            {...input('email')}
            autoComplete="email"
            type="email"
            required
            maxLength={254}
          />
          {fieldError('email')}
          <label htmlFor="customer-phone">Phone number</label>
          <input
            {...input('phone')}
            autoComplete="tel"
            type="tel"
            required
            maxLength={30}
          />
          {fieldError('phone')}
          <label htmlFor="customer-address">
            Address <span className="customer-optional">optional</span>
          </label>
          <textarea
            {...input('address')}
            autoComplete="street-address"
            rows={3}
            maxLength={500}
          />
          {fieldError('address')}
          <div className="customer-actions">
            <button
              className="customer-primary"
              disabled={!hasChanges}
              type="submit"
            >
              {busy ? 'Saving…' : creating ? 'Create customer' : 'Save changes'}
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
