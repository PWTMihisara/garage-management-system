import { useEffect, useRef, useState } from 'react';

export default function ArchiveDialog({
  customer,
  own = false,
  onConfirm,
  onClose,
}) {
  const dialogRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = dialogRef.current;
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
      ref={dialogRef}
      className="customer-dialog"
      aria-labelledby="archive-title"
      aria-describedby="archive-description"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <p className="eyebrow">RETAIN HISTORY, ARCHIVE PROFILE</p>
      <h2 id="archive-title">
        Archive {own ? 'your profile' : customer.fullName}?
      </h2>
      <p id="archive-description">
        Future bookings and active repair jobs must be resolved first. Vehicles
        and service history will stay on record.
        {customer.hasAccount
          ? ' The linked login account will be disabled and all its sessions signed out.'
          : ' This walk-in record has no login account.'}
      </p>
      {error && (
        <p className="customer-error" role="alert">
          {error}
        </p>
      )}
      <div className="customer-actions">
        <button
          className="customer-secondary"
          type="button"
          disabled={busy}
          onClick={onClose}
        >
          Cancel
        </button>
        <button
          className="customer-danger"
          type="button"
          disabled={busy}
          onClick={() => void archive()}
        >
          {busy ? 'Archiving…' : 'Confirm archive'}
        </button>
      </div>
    </dialog>
  );
}
