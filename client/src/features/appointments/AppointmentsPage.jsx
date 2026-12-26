import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/context.js';
import { createAppointmentApi, formatSlot } from './api.js';
import AppointmentEditor from './AppointmentEditor.jsx';
import AppointmentDetail from './AppointmentDetail.jsx';
import CancelDialog from './CancelDialog.jsx';
import '../customers/customers.css';
import '../vehicles/vehicles.css';
import './appointments.css';
function AppointmentDirectory({ api, admin }) {
  const [query, setQuery] = useState({
    page: 1,
    limit: 10,
    status: '',
    date: '',
    includeArchived: false,
  });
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
      mode === 'create' ? 'Appointment requested.' : 'Appointment updated.',
    );
  }
  const pages = Math.max(1, Math.ceil(result.meta.total / query.limit));
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR NEXT SERVICE, PLANNED</p>
          <h1>
            {admin ? 'Appointments' : 'My appointments'}
            <span>.</span>
          </h1>
          <p className="page-description">
            Book a service and keep track of your appointment. All times are
            Asia/Colombo.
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
          ＋ Book appointment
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
          aria-label="Appointment directory"
        >
          <div className="customer-toolbar">
            <div className="appointment-filters">
              <label>
                Status
                <select
                  value={query.status}
                  onChange={(event) =>
                    changeQuery({ status: event.target.value })
                  }
                >
                  <option value="">All statuses</option>
                  <option value="requested">Requested</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="converted">Converted</option>
                  {admin && <option value="cancelled">Cancelled</option>}
                </select>
              </label>
              <label>
                Date (Colombo)
                <input
                  type="date"
                  value={query.date}
                  onChange={(event) =>
                    changeQuery({ date: event.target.value })
                  }
                />
              </label>
              <button
                className="customer-secondary"
                type="button"
                onClick={() => changeQuery({ date: '', status: '' })}
              >
                Clear filters
              </button>
            </div>
            {admin && (
              <label className="customer-checkbox">
                <input
                  type="checkbox"
                  checked={query.includeArchived}
                  onChange={(event) =>
                    changeQuery({ includeArchived: event.target.checked })
                  }
                />
                Include cancelled / archived
              </label>
            )}
          </div>
          {loading ? (
            <p className="customer-state" role="status">
              Loading appointments…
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
                    <th scope="col">Service</th>
                    <th scope="col">Colombo time</th>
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
                          {customer.serviceDescription}
                        </button>
                      </td>
                      <td>
                        <span>{formatSlot(customer.slotStart)}</span>
                        <small>{customer.durationMinutes} minutes</small>
                      </td>
                      <td>
                        <span
                          className={`customer-tag ${customer.archivedAt ? 'archived' : ''}`}
                        >
                          {customer.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="customer-state">
              <h2>{'No appointments found'}</h2>
              <p>
                {
                  'Try different filters or book a service for an active vehicle.'
                }
              </p>
            </div>
          )}
          <div className="customer-pagination">
            <span>
              {result.meta.total} appointment
              {result.meta.total === 1 ? '' : 's'} · Page {query.page} of{' '}
              {pages}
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
        <aside aria-label="Selected appointment">
          {detailLoading ? (
            <p className="customer-panel customer-state" role="status">
              Loading appointment details…
            </p>
          ) : detailError ? (
            <p className="customer-error" role="alert">
              {detailError}
            </p>
          ) : mode === 'create' || mode === 'edit' ? (
            <AppointmentEditor
              api={api}
              key={
                mode === 'create' ? 'new' : `${selected.id}:${selected.version}`
              }
              appointment={mode === 'create' ? null : selected}
              onSave={save}
              onCancel={() => setMode('view')}
              onReload={() => void open(selected.id)}
            />
          ) : selected ? (
            <AppointmentDetail
              key={`${selected.id}:${selected.version}`}
              admin={admin}
              api={api}
              appointment={selected}
              onEdit={() => {
                setMode('edit');
                setNotice('');
              }}
              onCancel={() => setArchiving(true)}
              onReload={() => void open(selected.id)}
              onConfirm={async () => {
                const version = selectionVersion.current;
                const data = await api.update(selected.id, {
                  status: 'confirmed',
                  expectedVersion: selected.version,
                });
                if (version === selectionVersion.current) setSelected(data);
                setReload((value) => value + 1);
                setNotice('Appointment confirmed.');
              }}
            />
          ) : (
            <div className="customer-panel customer-state">
              <h2>A time for your next service.</h2>
              <p>
                Select an appointment to view or manage it, or book a service.
              </p>
            </div>
          )}
        </aside>
      </div>
      {archiving && (
        <CancelDialog
          appointment={selected}
          onClose={() => setArchiving(false)}
          onReload={() => {
            setArchiving(false);
            void open(selected.id);
          }}
          onConfirm={async () => {
            await api.cancel(selected.id, selected.version);
            setArchiving(false);
            resetDetail();
            setReload((value) => value + 1);
            setNotice('Appointment cancelled. Its slot is available again.');
          }}
        />
      )}
    </>
  );
}

export default function AppointmentsPage() {
  const { user, request } = useAuth();
  const api = useMemo(() => createAppointmentApi(request), [request]);
  if (!['admin', 'customer'].includes(user.role))
    return (
      <div className="customer-panel" role="alert">
        <h1>Access unavailable</h1>
        <p>Your role cannot manage appointments.</p>
      </div>
    );
  return <AppointmentDirectory api={api} admin={user.role === 'admin'} />;
}
