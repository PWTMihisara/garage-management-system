export default function CustomerDetail({
  customer,
  onEdit,
  onArchive,
  own = false,
}) {
  return (
    <section className="customer-panel" aria-labelledby="customer-detail-title">
      <div className="customer-detail-heading">
        <span className="customer-avatar" aria-hidden="true">
          {customer.fullName.slice(0, 1).toUpperCase()}
        </span>
        <span
          className={`customer-tag ${customer.archivedAt ? 'archived' : ''}`}
        >
          {customer.archivedAt
            ? 'Archived'
            : customer.hasAccount
              ? 'Linked account'
              : 'Walk-in'}
        </span>
      </div>
      <h2 id="customer-detail-title">{customer.fullName}</h2>
      <dl className="customer-contact-list">
        <dt>Contact email</dt>
        <dd>{customer.email}</dd>
        <dt>Phone</dt>
        <dd>{customer.phone}</dd>
        <dt>Address</dt>
        <dd className="customer-address">
          {customer.address || 'Not provided'}
        </dd>
        <dt>Last updated</dt>
        <dd>
          {customer.updatedAt
            ? new Date(customer.updatedAt).toLocaleString()
            : '—'}
        </dd>
      </dl>
      {customer.archivedAt ? (
        <p className="customer-hint">
          Archived on {new Date(customer.archivedAt).toLocaleDateString()}. This
          record and its service history have been retained.
        </p>
      ) : (
        <>
          <button className="customer-primary" type="button" onClick={onEdit}>
            {own ? 'Edit my profile' : 'Edit details'}
          </button>
          <div className="customer-archive-area">
            <h3>Archive {own ? 'my profile' : 'customer'}</h3>
            <p>
              {own
                ? 'This disables your login and signs you out. Your service history stays on record.'
                : 'Keep the customer’s history while removing this record from active lists.'}
            </p>
            <button
              className="customer-danger"
              type="button"
              onClick={onArchive}
            >
              {own ? 'Archive my profile' : 'Archive customer'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
