import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/context.js';
import { createVehicleApi } from './api.js';
import VehicleEditor from './VehicleEditor.jsx';
import VehicleDetail from './VehicleDetail.jsx';
import ArchiveVehicleDialog from './ArchiveVehicleDialog.jsx';
import '../customers/customers.css';
import './vehicles.css';
function VehicleDirectory({ api, admin }) {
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
      mode === 'create' ? 'Vehicle registered.' : 'Vehicle details saved.',
    );
  }
  const pages = Math.max(1, Math.ceil(result.meta.total / query.limit));
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">EVERY VEHICLE, CONNECTED</p>
          <h1>
            {admin ? 'Vehicles' : 'My vehicles'}
            <span>.</span>
          </h1>
          <p className="page-description">
            Register vehicles and keep their service history connected.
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
          ＋ Register vehicle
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
          aria-label="Vehicle directory"
        >
          <div className="customer-toolbar">
            <form
              role="search"
              onSubmit={(event) => {
                event.preventDefault();
                changeQuery({ search: draftSearch.trim() });
              }}
            >
              <label className="customer-sr-only" htmlFor="vehicle-search">
                Search registration, make or model
              </label>
              <input
                id="vehicle-search"
                value={draftSearch}
                maxLength={120}
                onChange={(event) => setDraftSearch(event.target.value)}
                placeholder="Search registration, make or model"
                type="search"
              />
              <button className="customer-secondary" type="submit">
                Search
              </button>
            </form>
            {admin && (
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
            )}
          </div>
          {loading ? (
            <p className="customer-state" role="status">
              Loading vehicles…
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
                    <th scope="col">Registration</th>
                    <th scope="col">Vehicle</th>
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
                          {customer.registrationNumber}
                        </button>
                      </td>
                      <td>
                        <span>{customer.make}</span>
                        <small>{customer.model}</small>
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
                {query.search ? 'No matching vehicles' : 'No vehicles yet'}
              </h2>
              <p>
                {query.search
                  ? 'Try a different registration, make or model.'
                  : 'Register your first vehicle to get started.'}
              </p>
            </div>
          )}
          <div className="customer-pagination">
            <span>
              {result.meta.total} vehicle{result.meta.total === 1 ? '' : 's'} ·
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
        <aside aria-label="Selected vehicle">
          {detailLoading ? (
            <p className="customer-panel customer-state" role="status">
              Loading vehicle details…
            </p>
          ) : detailError ? (
            <p className="customer-error" role="alert">
              {detailError}
            </p>
          ) : mode === 'create' || mode === 'edit' ? (
            <VehicleEditor
              admin={admin}
              api={api}
              key={
                mode === 'create'
                  ? 'new'
                  : `${selected.id}:${selected.updatedAt}`
              }
              vehicle={mode === 'create' ? null : selected}
              onSave={save}
              onCancel={() => setMode('view')}
            />
          ) : selected ? (
            <VehicleDetail
              admin={admin}
              api={api}
              vehicle={selected}
              onEdit={() => {
                setMode('edit');
                setNotice('');
              }}
              onArchive={() => setArchiving(true)}
            />
          ) : (
            <div className="customer-panel customer-state">
              <h2>A connected vehicle record.</h2>
              <p>
                Select a vehicle to view its details and service history, or
                register a vehicle.
              </p>
            </div>
          )}
        </aside>
      </div>
      {archiving && (
        <ArchiveVehicleDialog
          vehicle={selected}
          onClose={() => setArchiving(false)}
          onConfirm={async () => {
            await api.archive(selected.id);
            setArchiving(false);
            resetDetail();
            setReload((value) => value + 1);
            setNotice(
              'Vehicle archived. Its registration and history have been retained.',
            );
          }}
        />
      )}
    </>
  );
}

export default function VehiclesPage() {
  const { user, request } = useAuth();
  const api = useMemo(() => createVehicleApi(request), [request]);
  if (!['admin', 'customer'].includes(user.role))
    return (
      <div className="customer-panel" role="alert">
        <h1>Access unavailable</h1>
        <p>Your role cannot manage vehicles.</p>
      </div>
    );
  return <VehicleDirectory api={api} admin={user.role === 'admin'} />;
}
