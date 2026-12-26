import { useEffect, useState } from 'react';
export default function CustomerPicker({ api, selected, onSelect, disabled }) {
  const [query, setQuery] = useState({ search: '', page: 1 });
  const [search, setSearch] = useState('');
  const [result, setResult] = useState({ data: [], meta: { total: 0 } });
  const [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api
      .customers(query, controller.signal)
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
  }, [api, query, retry]);
  return (
    <fieldset className="vehicle-customer-picker" disabled={disabled}>
      <legend>Customer</legend>
      {selected && (
        <p role="status">
          Selected: <strong>{selected.fullName}</strong> · {selected.email}
        </p>
      )}
      <label htmlFor="vehicle-owner-search">Find an active customer</label>
      <div className="customer-actions">
        <input
          id="vehicle-owner-search"
          type="search"
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              setQuery({ search: search.trim(), page: 1 });
            }
          }}
          maxLength={120}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <button
          type="button"
          className="customer-secondary"
          onClick={() => setQuery({ search: search.trim(), page: 1 })}
        >
          Search
        </button>
      </div>
      {loading ? (
        <p role="status">Loading customers…</p>
      ) : error ? (
        <p role="alert" className="customer-error">
          {error}{' '}
          <button type="button" onClick={() => setRetry((value) => value + 1)}>
            Retry
          </button>
        </p>
      ) : (
        <>
          <ul className="vehicle-owner-options">
            {result.data.map((customer) => (
              <li key={customer.id}>
                <button
                  type="button"
                  className="customer-secondary"
                  aria-pressed={selected?.id === customer.id}
                  onClick={() => onSelect(customer)}
                >
                  {customer.fullName}
                  <small>
                    {customer.email} · {customer.phone}
                  </small>
                </button>
              </li>
            ))}
          </ul>
          {!result.data.length && (
            <p>
              No active customers found. Create a customer record in Customers
              first.
            </p>
          )}
          <div className="customer-actions">
            <button
              type="button"
              className="customer-secondary"
              disabled={query.page === 1}
              onClick={() =>
                setQuery((value) => ({ ...value, page: value.page - 1 }))
              }
            >
              Previous customers
            </button>
            <span>Page {query.page}</span>
            <button
              type="button"
              className="customer-secondary"
              disabled={query.page * 10 >= result.meta.total}
              onClick={() =>
                setQuery((value) => ({ ...value, page: value.page + 1 }))
              }
            >
              Next customers
            </button>
          </div>
        </>
      )}
    </fieldset>
  );
}
