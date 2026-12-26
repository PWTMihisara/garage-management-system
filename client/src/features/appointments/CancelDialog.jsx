import { useEffect, useRef, useState } from 'react';
import { formatSlot } from './api.js';
export default function CancelDialog({
  appointment,
  onConfirm,
  onClose,
  onReload,
}) {
  const ref = useRef(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    const dialog = ref.current,
      previous = document.activeElement;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  async function cancel() {
    setBusy(true);
    setError('');
    try {
      await onConfirm();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className="customer-dialog"
      aria-labelledby="appointment-cancel-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 id="appointment-cancel-title">Cancel this booking?</h2>
      <p>{formatSlot(appointment.slotStart)} · Asia/Colombo</p>
      <p>
        The slot will be released. The record stays retained; converted bookings
        cannot be cancelled.
      </p>
      {error && (
        <p className="customer-error" role="alert">
          {error}
          <button
            type="button"
            className="customer-secondary"
            disabled={busy}
            onClick={onReload}
          >
            Close and reload latest details
          </button>
        </p>
      )}
      <div className="customer-actions">
        <button
          type="button"
          className="customer-secondary"
          disabled={busy}
          onClick={onClose}
        >
          Keep booking
        </button>
        <button
          type="button"
          className="customer-danger"
          disabled={busy}
          onClick={() => void cancel()}
        >
          {busy ? 'Cancelling…' : 'Confirm cancellation'}
        </button>
      </div>
    </dialog>
  );
}
