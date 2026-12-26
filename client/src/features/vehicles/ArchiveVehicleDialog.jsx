import { useEffect, useRef, useState } from 'react';
export default function ArchiveVehicleDialog({ vehicle, onConfirm, onClose }) {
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
  async function archive() {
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
      aria-labelledby="vehicle-archive-title"
      aria-describedby="vehicle-archive-description"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <p className="eyebrow">KEEP ITS HISTORY</p>
      <h2 id="vehicle-archive-title">Archive {vehicle.registrationNumber}?</h2>
      <p id="vehicle-archive-description">
        Future bookings and active repair jobs must be resolved first. Its
        registration remains reserved, and service history is retained. Your
        login account stays active.
      </p>
      {error && (
        <p role="alert" className="customer-error">
          {error}
        </p>
      )}
      <div className="customer-actions">
        <button
          type="button"
          className="customer-secondary"
          disabled={busy}
          onClick={onClose}
        >
          Cancel
        </button>
        <button
          type="button"
          className="customer-danger"
          disabled={busy}
          onClick={() => void archive()}
        >
          {busy ? 'Archiving…' : 'Confirm archive'}
        </button>
      </div>
    </dialog>
  );
}
