import { useEffect, useState } from 'react';
function ServiceHistory({ api, vehicle }) {
  const [page, setPage] = useState(1),
    [retry, setRetry] = useState(0);
  const [result, setResult] = useState(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api
      .history(
        vehicle.id,
        { page, includeArchived: Boolean(vehicle.archivedAt) },
        controller.signal,
      )
      .then((value) => {
        if (!controller.signal.aborted) setResult(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, vehicle.id, vehicle.archivedAt, page, retry]);
  return (
    <section
      className="vehicle-history"
      aria-labelledby="vehicle-history-title"
    >
      <h3 id="vehicle-history-title">Service history</h3>
      {loading ? (
        <p role="status">Loading service history…</p>
      ) : error ? (
        <p role="alert" className="customer-error">
          {error}{' '}
          <button type="button" onClick={() => setRetry((value) => value + 1)}>
            Retry
          </button>
        </p>
      ) : (
        <>
          {!result.data.length ? (
            <p className="customer-hint">
              No service jobs recorded for this vehicle yet.
            </p>
          ) : (
            <ul>
              {result.data.map((job) => (
                <li key={job.id}>
                  <strong>{job.summary}</strong>
                  <span className="customer-tag">
                    {job.status.replaceAll('_', ' ')}
                  </span>
                  {job.customerNote && <p>{job.customerNote}</p>}
                  <small>
                    {job.createdAt
                      ? new Date(job.createdAt).toLocaleDateString()
                      : 'Date unavailable'}
                    {job.archivedAt ? ' · Retained history' : ''}
                  </small>
                </li>
              ))}
            </ul>
          )}
          {result.meta.total > 10 && (
            <div className="customer-actions">
              <button
                type="button"
                className="customer-secondary"
                disabled={page === 1}
                onClick={() => setPage((value) => value - 1)}
              >
                Previous jobs
              </button>
              <span>Page {page}</span>
              <button
                type="button"
                className="customer-secondary"
                disabled={page * 10 >= result.meta.total}
                onClick={() => setPage((value) => value + 1)}
              >
                Next jobs
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
export default function VehicleDetail({
  vehicle,
  admin,
  api,
  onEdit,
  onArchive,
}) {
  const [owner, setOwner] = useState(null),
    [ownerError, setOwnerError] = useState('');
  useEffect(() => {
    if (!admin) return;
    const controller = new AbortController();
    setOwner(null);
    setOwnerError('');
    api
      .customer(vehicle.customerId, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setOwner(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setOwnerError(failure.message);
      });
    return () => controller.abort();
  }, [admin, api, vehicle.customerId]);
  return (
    <section className="customer-panel" aria-labelledby="vehicle-detail-title">
      <div className="customer-detail-heading">
        <span
          className={`customer-tag ${vehicle.archivedAt ? 'archived' : ''}`}
        >
          {vehicle.archivedAt ? 'Archived' : 'Active'}
        </span>
      </div>
      <h2 id="vehicle-detail-title">{vehicle.registrationNumber}</h2>
      <dl className="customer-contact-list">
        <dt>Make</dt>
        <dd>{vehicle.make}</dd>
        <dt>Model</dt>
        <dd>{vehicle.model}</dd>
        <dt>Year</dt>
        <dd>{vehicle.year || 'Not provided'}</dd>
        {admin && (
          <>
            <dt>Customer</dt>
            <dd>
              {owner
                ? `${owner.fullName}${owner.archivedAt ? ' (archived)' : ''}`
                : ownerError || 'Loading customer…'}
            </dd>
          </>
        )}
      </dl>
      {vehicle.archivedAt ? (
        <p className="customer-hint">
          Archived on {new Date(vehicle.archivedAt).toLocaleDateString()}.
          Registration and history are retained.
        </p>
      ) : (
        <>
          <button
            type="button"
            className="customer-primary"
            disabled={Boolean(owner?.archivedAt)}
            onClick={onEdit}
          >
            Edit vehicle
          </button>
          {owner?.archivedAt && (
            <p className="customer-hint">
              This customer is archived. Vehicle edits and new work are
              unavailable.
            </p>
          )}
          <div className="customer-archive-area">
            <h3>Archive vehicle</h3>
            <p>Keep its service history while removing it from active lists.</p>
            <button
              type="button"
              className="customer-danger"
              onClick={onArchive}
            >
              Archive vehicle
            </button>
          </div>
        </>
      )}
      <ServiceHistory key={vehicle.id} api={api} vehicle={vehicle} />
    </section>
  );
}
