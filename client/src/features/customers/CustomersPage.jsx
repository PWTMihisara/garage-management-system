import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/context.js';
import { createCustomerApi } from './api.js';
import CustomerEditor from './CustomerEditor.jsx';
import CustomerDetail from './CustomerDetail.jsx';
import ArchiveDialog from './ArchiveDialog.jsx';
import './customers.css';

function MyProfile({ api }) {
  const { user, refreshIdentity, profileArchived } = useAuth();
  const [customer, setCustomer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api
      .get(user.customerId, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setCustomer(data);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, user.customerId, reload]);
  async function save(body) {
    const data = await api.update(customer.id, body);
    setCustomer(data);
    setEditing(false);
    setNotice('Your contact details have been saved.');
    await refreshIdentity().catch(() => {});
  }
  if (loading)
    return (
      <p className="customer-state" role="status">
        Loading your profile…
      </p>
    );
  if (error)
    return (
      <div className="customer-error" role="alert">
        {error}
        <button
          type="button"
          className="customer-secondary"
          onClick={() => setReload((value) => value + 1)}
        >
          Try again
        </button>
      </div>
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR DETAILS, IN ONE PLACE</p>
          <h1>
            My profile<span>.</span>
          </h1>
          <p className="page-description">
            Keep your contact details up to date for your next service.
          </p>
        </div>
      </div>
      {notice && (
        <p className="customer-notice" role="status">
          {notice}
        </p>
      )}
      <div className="customer-own-layout">
        {editing ? (
          <CustomerEditor
            customer={customer}
            onSave={save}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <CustomerDetail
            customer={customer}
            own
            onEdit={() => {
              setNotice('');
              setEditing(true);
            }}
            onArchive={() => setArchiving(true)}
          />
        )}
        <aside className="customer-info">
          <p className="eyebrow">YOUR GARAGE RECORD</p>
          <h2>Contact details, kept separate.</h2>
          <p>
            The email here is used for your customer record. Updating it does
            not change your sign-in email.
          </p>
          <p>
            Archiving your profile keeps your vehicle and service history, while
            disabling your login account.
          </p>
        </aside>
      </div>
      {archiving && (
        <ArchiveDialog
          customer={customer}
          own
          onClose={() => setArchiving(false)}
          onConfirm={async () => {
            await api.archive(customer.id);
            profileArchived();
          }}
        />
      )}
    </>
  );
}

function CustomerDirectory({ api }) {
  const [query, setQuery] = useState({
    page: 1,
    limit: 10,
    search: '',
    includeArchived: false,
  });
  const [draftSearch, setDraftSearch] = useState('');
  const [result, setResult] = useState({ data: [], meta: { total: 0 } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState(null);
  const [mode, setMode] = useState('view');
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [archiving, setArchiving] = useState(false);
  const [notice, setNotice] = useState('');
  const detailRequest = useRef(null);
  const selectionVersion = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api
      .list(query, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, Math.ceil(data.meta.total / query.limit));
        if (query.page > lastPage) {
          setQuery((current) => ({ ...current, page: lastPage }));
          return;
        }
        setResult(data);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, query, reload]);
  useEffect(() => () => detailRequest.current?.abort(), []);

  function resetDetail() {
    selectionVersion.current += 1;
    detailRequest.current?.abort();
    detailRequest.current = null;
    setSelected(null);
    setMode('view');
    setDetailError('');
    setDetailLoading(false);
  }
  function changeQuery(next) {
    resetDetail();
    setQuery((current) => ({ ...current, ...next, page: 1 }));
  }
  async function open(id) {
    selectionVersion.current += 1;
    detailRequest.current?.abort();
    const controller = new AbortController();
    detailRequest.current = controller;
    setDetailLoading(true);
    setDetailError('');
    setMode('view');
    try {
      const data = await api.get(id, {
        includeArchived: query.includeArchived,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setSelected(data);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setSelected(null);
        setDetailError(failure.message);
      }
    } finally {
      if (!controller.signal.aborted) setDetailLoading(false);
    }
  }
  async function save(body) {
    const version = selectionVersion.current;
    const data =
      mode === 'create'
        ? await api.create(body)
        : await api.update(selected.id, body);
    if (version === selectionVersion.current) {
      setSelected(data);
      setMode('view');
    }
    setReload((value) => value + 1);
    setNotice(
      mode === 'create'
        ? 'Walk-in customer created. No login account was added.'
        : 'Customer contact details saved.',
    );
  }
  const pages = Math.max(1, Math.ceil(result.meta.total / query.limit));
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">PEOPLE BEHIND EVERY VEHICLE</p>
          <h1>
            Customers<span>.</span>
          </h1>
          <p className="page-description">
            Manage contact records and keep service history connected.
          </p>
        </div>
        <button
          className="customer-primary"
          type="button"
          onClick={() => {
            resetDetail();
            setMode('create');
            setNotice('');
          }}
        >
          ＋ New customer
        </button>
      </div>
      {notice && (
        <p className="customer-notice" role="status">
          {notice}
        </p>
      )}
      <div className="customer-layout">
        <section
          className="customer-panel customer-directory"
          aria-label="Customer directory"
        >
          <div className="customer-toolbar">
            <form
              role="search"
              onSubmit={(event) => {
                event.preventDefault();
                changeQuery({ search: draftSearch.trim() });
              }}
            >
              <label className="customer-sr-only" htmlFor="customer-search">
                Search customer name, email or phone
              </label>
              <input
                id="customer-search"
                value={draftSearch}
                maxLength={120}
                onChange={(event) => setDraftSearch(event.target.value)}
                placeholder="Search name, email or phone"
                type="search"
              />
              <button className="customer-secondary" type="submit">
                Search
              </button>
            </form>
            <label className="customer-checkbox">
              <input
                type="checkbox"
                checked={query.includeArchived}
                onChange={(event) =>
                  changeQuery({ includeArchived: event.target.checked })
                }
              />
              Include archived
            </label>
          </div>
          {loading ? (
            <p className="customer-state" role="status">
              Loading customers…
            </p>
          ) : error ? (
            <div className="customer-error" role="alert">
              {error}
              <button
                className="customer-secondary"
                type="button"
                onClick={() => setReload((value) => value + 1)}
              >
                Try again
              </button>
            </div>
          ) : result.data.length ? (
            <div className="customer-table-scroll">
              <table className="customer-table">
                <thead>
                  <tr>
                    <th scope="col">Customer</th>
                    <th scope="col">Contact</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {result.data.map((customer) => (
                    <tr
                      key={customer.id}
                      className={selected?.id === customer.id ? 'selected' : ''}
                    >
                      <td>
                        <button
                          className="customer-name"
                          type="button"
                          onClick={() => void open(customer.id)}
                        >
                          {customer.fullName}
                        </button>
                        <span className="customer-record-type">
                          {customer.hasAccount
                            ? 'Linked login account'
                            : 'Walk-in record'}
                        </span>
                      </td>
                      <td>
                        <span>{customer.email}</span>
                        <small>{customer.phone}</small>
                      </td>
                      <td>
                        <span
                          className={`customer-tag ${customer.archivedAt ? 'archived' : ''}`}
                        >
                          {customer.archivedAt ? 'Archived' : 'Active'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="customer-state">
              <h2>
                {query.search ? 'No matching customers' : 'No customers yet'}
              </h2>
              <p>
                {query.search
                  ? 'Try a different name, email or phone number.'
                  : 'Add your first walk-in customer to get started.'}
              </p>
            </div>
          )}
          <div className="customer-pagination">
            <span>
              {result.meta.total} customer{result.meta.total === 1 ? '' : 's'} ·
              Page {query.page} of {pages}
            </span>
            <div>
              <button
                className="customer-secondary"
                disabled={loading || query.page <= 1}
                type="button"
                onClick={() => {
                  resetDetail();
                  setQuery((value) => ({ ...value, page: value.page - 1 }));
                }}
              >
                Previous
              </button>
              <button
                className="customer-secondary"
                disabled={loading || query.page >= pages}
                type="button"
                onClick={() => {
                  resetDetail();
                  setQuery((value) => ({ ...value, page: value.page + 1 }));
                }}
              >
                Next
              </button>
            </div>
          </div>
        </section>
        <aside aria-label="Selected customer">
          {detailLoading ? (
            <p className="customer-panel customer-state" role="status">
              Loading customer details…
            </p>
          ) : detailError ? (
            <p className="customer-error" role="alert">
              {detailError}
            </p>
          ) : mode === 'create' || mode === 'edit' ? (
            <CustomerEditor
              key={
                mode === 'create'
                  ? 'new'
                  : `${selected.id}:${selected.updatedAt}`
              }
              customer={mode === 'create' ? null : selected}
              onSave={save}
              onCancel={() => setMode('view')}
            />
          ) : selected ? (
            <CustomerDetail
              customer={selected}
              onEdit={() => {
                setMode('edit');
                setNotice('');
              }}
              onArchive={() => setArchiving(true)}
            />
          ) : (
            <div className="customer-panel customer-state">
              <h2>A clearer customer record.</h2>
              <p>
                Select a customer to view their details, or add a walk-in
                record.
              </p>
            </div>
          )}
        </aside>
      </div>
      {archiving && (
        <ArchiveDialog
          customer={selected}
          onClose={() => setArchiving(false)}
          onConfirm={async () => {
            await api.archive(selected.id);
            setArchiving(false);
            resetDetail();
            setReload((value) => value + 1);
            setNotice(
              'Customer archived. Their service history has been retained.',
            );
          }}
        />
      )}
    </>
  );
}

export default function CustomersPage() {
  const { user, request } = useAuth();
  const api = useMemo(() => createCustomerApi(request), [request]);
  if (user.role === 'admin') return <CustomerDirectory api={api} />;
  if (user.role === 'customer') return <MyProfile api={api} />;
  return (
    <div className="customer-panel customer-state" role="alert">
      <h1>Access unavailable</h1>
      <p>Your role cannot access customer profiles.</p>
    </div>
  );
}
