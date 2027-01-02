import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/context.js';
import {
  applyJobStatusEvent,
  bindJobRealtime,
  createRealtimeClient,
} from '../../realtime/client.js';
import { createJobApi } from './api.js';
import '../customers/customers.css';
import './jobs.css';

const emptyResult = { data: [], meta: { total: 0 } };

function JobDetail({ job, api, user, options, onSaved, onArchived }) {
  const [vehicle, setVehicle] = useState(null);
  const [vehicleError, setVehicleError] = useState('');
  const [summary, setSummary] = useState(job.summary);
  const [mechanicId, setMechanicId] = useState(job.mechanicId || '');
  const [status, setStatus] = useState(job.status);
  const [customerNote, setCustomerNote] = useState(job.customerNote || '');
  const [internalNotes, setInternalNotes] = useState(job.internalNotes || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const canEdit = ['admin', 'mechanic'].includes(user.role);
  const terminal = ['completed', 'cancelled'].includes(job.status);
  const choices =
    job.status === 'waiting'
      ? [
          'waiting',
          'in_progress',
          ...(user.role === 'admin' ? ['cancelled'] : []),
        ]
      : job.status === 'in_progress'
        ? ['in_progress', 'completed']
        : [job.status];

  useEffect(() => {
    const controller = new AbortController();
    setVehicle(null);
    setVehicleError('');
    api
      .vehicle(job.vehicleId, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setVehicle(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setVehicleError(failure.message);
      });
    return () => controller.abort();
  }, [api, job.vehicleId]);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    const body = { expectedVersion: job.version };
    if (user.role === 'admin' && summary.trim() !== job.summary)
      body.summary = summary.trim();
    if (user.role === 'admin' && mechanicId !== job.mechanicId)
      body.mechanicId = mechanicId;
    if (status !== job.status) body.status = status;
    if (customerNote.trim() !== (job.customerNote || ''))
      body.customerNote = customerNote.trim();
    if (internalNotes.trim() !== (job.internalNotes || ''))
      body.internalNotes = internalNotes.trim();
    try {
      if (Object.keys(body).length === 1) {
        setNotice('No changes to save.');
        return;
      }
      const updated = await api.update(job.id, body);
      setNotice('Repair job updated.');
      await onSaved(updated);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="customer-panel" aria-labelledby="job-detail-title">
      <span className={`customer-tag ${job.archivedAt ? 'archived' : ''}`}>
        {job.status}
      </span>
      <h2 id="job-detail-title">Repair job</h2>
      <p className="customer-hint">Job ID: {job.id}</p>
      <dl className="customer-contact-list">
        <dt>Vehicle</dt>
        <dd>
          {vehicle
            ? `${vehicle.registrationNumber} · ${vehicle.make} ${vehicle.model}`
            : vehicleError || `Loading vehicle (${job.vehicleId})…`}
        </dd>
        {job.appointmentId && (
          <>
            <dt>Appointment</dt>
            <dd>{job.appointmentId}</dd>
          </>
        )}
      </dl>
      <form className="job-editor" onSubmit={(event) => void save(event)}>
        {user.role === 'admin' ? (
          <label>
            Job summary
            <textarea
              value={summary}
              maxLength={2000}
              required
              disabled={busy || terminal || Boolean(job.archivedAt)}
              onChange={(event) => setSummary(event.target.value)}
            />
          </label>
        ) : (
          <>
            <h3>{job.summary}</h3>
            {job.customerNote && <p>{job.customerNote}</p>}
          </>
        )}
        {user.role === 'admin' && (
          <label>
            Assigned mechanic
            <select
              value={mechanicId}
              disabled={busy || terminal || Boolean(job.archivedAt)}
              onChange={(event) => setMechanicId(event.target.value)}
            >
              {options.mechanics.map((mechanic) => (
                <option key={mechanic.id} value={mechanic.id}>
                  {mechanic.displayName}
                </option>
              ))}
            </select>
          </label>
        )}
        {canEdit && !job.archivedAt && (
          <>
            <label>
              Status
              <select
                value={status}
                disabled={busy || terminal}
                onChange={(event) => setStatus(event.target.value)}
              >
                {choices.map((choice) => (
                  <option key={choice} value={choice}>
                    {choice.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Customer note
              <textarea
                value={customerNote}
                maxLength={2000}
                disabled={busy || terminal}
                onChange={(event) => setCustomerNote(event.target.value)}
              />
            </label>
            <label>
              Workshop notes
              <textarea
                value={internalNotes}
                maxLength={2000}
                disabled={busy || terminal}
                onChange={(event) => setInternalNotes(event.target.value)}
              />
            </label>
          </>
        )}
        {error && (
          <p className="customer-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="customer-notice" role="status">
            {notice}
          </p>
        )}
        {canEdit && !job.archivedAt && (
          <button
            className="customer-primary"
            type="submit"
            disabled={busy || terminal}
          >
            {busy ? 'Saving…' : 'Save job'}
          </button>
        )}
        {user.role === 'admin' && terminal && !job.archivedAt && (
          <button
            className="customer-danger"
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await api.archive(job.id, job.version);
                onArchived();
              } catch (failure) {
                setError(failure.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Archive job
          </button>
        )}
      </form>
    </section>
  );
}

export default function JobsPage() {
  const { user, request } = useAuth();
  const api = useMemo(() => createJobApi(request), [request]);
  const [query, setQuery] = useState({
    page: 1,
    limit: 10,
    status: '',
    includeArchived: false,
  });
  const [result, setResult] = useState(emptyResult);
  const [vehiclesResult, setVehiclesResult] = useState(emptyResult);
  const [appointmentResult, setAppointmentResult] = useState(emptyResult);
  const [mechanics, setMechanics] = useState([]);
  const [selectedVehicle, setSelectedVehicle] = useState(null);
  const [selectedAppointment, setSelectedAppointment] = useState(null);
  const [vehicleSearch, setVehicleSearch] = useState('');
  const [vehiclePage, setVehiclePage] = useState(1);
  const [appointmentPage, setAppointmentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createError, setCreateError] = useState('');
  const [optionError, setOptionError] = useState('');
  const [form, setForm] = useState({
    vehicleId: '',
    appointmentId: '',
    mechanicId: '',
    summary: '',
  });
  const resultRef = useRef(result);
  const selectedRef = useRef(selected);
  const realtimeRef = useRef(null);
  const statusEventsRef = useRef(new Map());
  const queryRef = useRef(query);
  resultRef.current = result;
  selectedRef.current = selected;
  queryRef.current = query;

  useEffect(() => {
    let disposed = false;
    let socket;
    let unbind;
    const connect = async () => {
      try {
        socket = await createRealtimeClient({ request });
        if (disposed) {
          socket.disconnect();
          return;
        }
        realtimeRef.current = socket;
        const onStatus = (event) => {
          const previous = statusEventsRef.current.get(event.jobId);
          if (previous && previous.version >= event.version) return;
          statusEventsRef.current.set(event.jobId, event);
          const current = resultRef.current.data.find(
            (job) => job.id === event.jobId,
          );
          if (
            queryRef.current.status &&
            queryRef.current.status !== event.status
          )
            setReload((value) => value + 1);
          if (!current) {
            setReload((value) => value + 1);
            return;
          }
          const applied = applyJobStatusEvent(current, event);
          if (applied.kind === 'refresh') {
            setReload((value) => value + 1);
            if (selectedRef.current?.id === event.jobId)
              void api
                .get(event.jobId)
                .then(setSelected)
                .catch(() => {});
            return;
          }
          if (applied.kind !== 'updated') return;
          setResult((value) => ({
            ...value,
            data: value.data.map((job) =>
              job.id === event.jobId ? applied.job : job,
            ),
          }));
          if (selectedRef.current?.id === event.jobId)
            void api
              .get(event.jobId)
              .then(setSelected)
              .catch(() => {});
        };
        const onRevoked = ({ jobId }) => {
          statusEventsRef.current.delete(jobId);
          setResult((value) => ({
            ...value,
            data: value.data.filter((job) => job.id !== jobId),
          }));
          if (selectedRef.current?.id === jobId) setSelected(null);
          setReload((value) => value + 1);
        };
        unbind = bindJobRealtime(socket, {
          getVisibleJobs: () => resultRef.current.data,
          onReconnect: () => setReload((value) => value + 1),
          onStatus,
          onRevoked,
        });
        if (socket.connected) {
          setReload((value) => value + 1);
          for (const job of resultRef.current.data)
            socket.emit('job:subscribe', { jobId: job.id });
        }
      } catch {
        // The HTTP job view remains usable when realtime is unavailable.
      }
    };
    void connect();
    return () => {
      disposed = true;
      unbind?.();
      realtimeRef.current = null;
      socket?.disconnect();
    };
  }, [api, request]);

  useEffect(() => {
    if (!realtimeRef.current?.connected) return;
    for (const job of result.data)
      realtimeRef.current.emit('job:subscribe', { jobId: job.id });
  }, [result]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api
      .list(query, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setResult({
            ...data,
            data: data.data.map((job) => {
              const event = statusEventsRef.current.get(job.id);
              return event && event.version > job.version
                ? {
                    ...job,
                    status: event.status,
                    version: event.version,
                    updatedAt: event.updatedAt,
                  }
                : job;
            }),
          });
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, query, reload]);

  useEffect(() => {
    if (user.role !== 'admin') return undefined;
    const controller = new AbortController();
    api
      .mechanics(controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        setMechanics(value);
        setForm((current) => ({
          ...current,
          mechanicId: current.mechanicId || value[0]?.id || '',
        }));
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setOptionError(failure.message);
      });
    return () => controller.abort();
  }, [api, user.role]);

  useEffect(() => {
    if (user.role !== 'admin') return undefined;
    const controller = new AbortController();
    api
      .vehicles({ page: vehiclePage, search: vehicleSearch }, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        setVehiclesResult(value);
        if (value.data.length) {
          setSelectedVehicle((current) => current || value.data[0]);
          setForm((current) => ({
            ...current,
            vehicleId: current.vehicleId || value.data[0].id,
          }));
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setOptionError(failure.message);
      });
    return () => controller.abort();
  }, [api, user.role, vehiclePage, vehicleSearch]);

  useEffect(() => {
    if (user.role !== 'admin') return undefined;
    if (!form.vehicleId) {
      setAppointmentResult(emptyResult);
      return undefined;
    }
    const controller = new AbortController();
    api
      .appointments(form.vehicleId, appointmentPage, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setAppointmentResult(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setOptionError(failure.message);
      });
    return () => controller.abort();
  }, [api, user.role, form.vehicleId, appointmentPage]);

  async function open(id) {
    setSelected(null);
    setError('');
    try {
      setSelected(
        await api.get(id, { includeArchived: query.includeArchived }),
      );
    } catch (failure) {
      setError(failure.message);
    }
  }

  async function create(event) {
    event.preventDefault();
    setSaving(true);
    setCreateError('');
    try {
      const created = await api.create({
        vehicleId: form.vehicleId,
        ...(form.appointmentId ? { appointmentId: form.appointmentId } : {}),
        mechanicId: form.mechanicId,
        summary: form.summary.trim(),
      });
      setCreating(false);
      setForm((value) => ({ ...value, summary: '', appointmentId: '' }));
      setSelected(created);
      setReload((value) => value + 1);
    } catch (failure) {
      setCreateError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  const pages = Math.max(1, Math.ceil(result.meta.total / query.limit));
  const vehiclePages = Math.max(1, Math.ceil(vehiclesResult.meta.total / 10));
  const appointmentPages = Math.max(
    1,
    Math.ceil(appointmentResult.meta.total / 10),
  );
  const vehicleOptions =
    selectedVehicle &&
    !vehiclesResult.data.some((vehicle) => vehicle.id === selectedVehicle.id)
      ? [selectedVehicle, ...vehiclesResult.data]
      : vehiclesResult.data;
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">WORKSHOP PROGRESS</p>
          <h1>
            {user.role === 'customer' ? 'My repair jobs' : 'Repair jobs'}
            <span>.</span>
          </h1>
          <p className="page-description">
            Track assignments, repair progress and job notes.
          </p>
        </div>
        {user.role === 'admin' && (
          <button
            className="customer-primary"
            type="button"
            onClick={() => setCreating((value) => !value)}
          >
            {creating ? 'Close form' : 'Create repair job'}
          </button>
        )}
      </div>
      {creating && (
        <form
          className="customer-panel job-create"
          onSubmit={(event) => void create(event)}
        >
          <h2>New repair job</h2>
          <label>
            Search vehicles
            <input
              type="search"
              value={vehicleSearch}
              onChange={(event) => {
                setVehicleSearch(event.target.value);
                setVehiclePage(1);
              }}
              placeholder="Registration, make or model"
            />
          </label>
          <label>
            Vehicle
            <select
              value={form.vehicleId}
              required
              onChange={(event) => {
                const vehicle = vehicleOptions.find(
                  (item) => item.id === event.target.value,
                );
                setSelectedVehicle(vehicle || null);
                setSelectedAppointment(null);
                setForm((value) => ({
                  ...value,
                  vehicleId: event.target.value,
                  appointmentId: '',
                }));
                setAppointmentPage(1);
              }}
            >
              {vehicleOptions.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id}>
                  {vehicle.registrationNumber} · {vehicle.make} {vehicle.model}
                </option>
              ))}
            </select>
          </label>
          <div className="job-picker-pagination">
            <span>
              {vehiclesResult.meta.total} vehicles · Page {vehiclePage} of{' '}
              {vehiclePages}
            </span>
            <button
              className="customer-secondary"
              type="button"
              disabled={vehiclePage <= 1}
              onClick={() => setVehiclePage((page) => page - 1)}
            >
              Previous vehicles
            </button>
            <button
              className="customer-secondary"
              type="button"
              disabled={vehiclePage >= vehiclePages}
              onClick={() => setVehiclePage((page) => page + 1)}
            >
              More vehicles
            </button>
          </div>
          <label>
            Confirmed appointment (optional)
            <select
              value={form.appointmentId}
              onChange={(event) => {
                const appointmentId = event.target.value;
                const appointment = appointmentResult.data.find(
                  (item) => item.id === appointmentId,
                );
                setSelectedAppointment(appointment || null);
                setForm((value) => ({
                  ...value,
                  appointmentId,
                }));
              }}
            >
              <option value="">Walk-in / no appointment</option>
              {(selectedAppointment?.vehicleId === form.vehicleId &&
              !appointmentResult.data.some(
                (item) => item.id === selectedAppointment.id,
              )
                ? [selectedAppointment, ...appointmentResult.data]
                : appointmentResult.data
              ).map((appointment) => (
                <option key={appointment.id} value={appointment.id}>
                  {appointment.serviceDescription} · {appointment.id}
                </option>
              ))}
            </select>
          </label>
          {appointmentResult.meta.total > 10 && (
            <div className="job-picker-pagination">
              <span>
                {appointmentResult.meta.total} confirmed appointments · Page{' '}
                {appointmentPage} of {appointmentPages}
              </span>
              <button
                className="customer-secondary"
                type="button"
                disabled={appointmentPage <= 1}
                onClick={() => setAppointmentPage((page) => page - 1)}
              >
                Previous appointments
              </button>
              <button
                className="customer-secondary"
                type="button"
                disabled={appointmentPage >= appointmentPages}
                onClick={() => setAppointmentPage((page) => page + 1)}
              >
                More appointments
              </button>
            </div>
          )}
          <label>
            Assigned mechanic
            <select
              value={form.mechanicId}
              required
              onChange={(event) =>
                setForm((value) => ({
                  ...value,
                  mechanicId: event.target.value,
                }))
              }
            >
              {mechanics.map((mechanic) => (
                <option key={mechanic.id} value={mechanic.id}>
                  {mechanic.displayName}
                </option>
              ))}
            </select>
          </label>
          {optionError && (
            <p className="customer-error" role="alert">
              {optionError}
            </p>
          )}
          <label>
            Job summary
            <textarea
              value={form.summary}
              required
              maxLength={2000}
              onChange={(event) =>
                setForm((value) => ({ ...value, summary: event.target.value }))
              }
            />
          </label>
          {createError && (
            <p className="customer-error" role="alert">
              {createError}
            </p>
          )}
          <button
            className="customer-primary"
            type="submit"
            disabled={saving || !form.vehicleId || !mechanics.length}
          >
            {saving ? 'Creating…' : 'Create job'}
          </button>
        </form>
      )}
      <div className="customer-layout">
        <section
          className="customer-panel customer-directory"
          aria-label="Repair job directory"
        >
          <div className="customer-toolbar">
            <label className="job-filter">
              Status
              <select
                value={query.status}
                onChange={(event) =>
                  setQuery((value) => ({
                    ...value,
                    status: event.target.value,
                    page: 1,
                  }))
                }
              >
                <option value="">All statuses</option>
                {['waiting', 'in_progress', 'completed', 'cancelled'].map(
                  (status) => (
                    <option key={status} value={status}>
                      {status.replace('_', ' ')}
                    </option>
                  ),
                )}
              </select>
            </label>
            {user.role === 'admin' && (
              <label className="customer-checkbox">
                <input
                  type="checkbox"
                  checked={query.includeArchived}
                  onChange={(event) =>
                    setQuery((value) => ({
                      ...value,
                      includeArchived: event.target.checked,
                      page: 1,
                    }))
                  }
                />
                Include archived
              </label>
            )}
          </div>
          {loading ? (
            <p className="customer-state" role="status">
              Loading repair jobs…
            </p>
          ) : error ? (
            <p className="customer-error" role="alert">
              {error}
            </p>
          ) : result.data.length ? (
            <div className="customer-table-scroll">
              <table className="customer-table">
                <thead>
                  <tr>
                    <th scope="col">Summary</th>
                    <th scope="col">Status</th>
                    <th scope="col">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {result.data.map((job) => (
                    <tr
                      key={job.id}
                      className={selected?.id === job.id ? 'selected' : ''}
                    >
                      <td>
                        <button
                          className="customer-name"
                          type="button"
                          onClick={() => void open(job.id)}
                        >
                          {job.summary}
                        </button>
                      </td>
                      <td>
                        <span
                          className={`customer-tag ${job.archivedAt ? 'archived' : ''}`}
                        >
                          {job.status}
                        </span>
                      </td>
                      <td>{new Date(job.updatedAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="customer-state">
              <h2>No repair jobs found</h2>
              <p>
                Jobs will appear here when they are assigned to your vehicle or
                account.
              </p>
            </div>
          )}
          <div className="customer-pagination">
            <span>
              {result.meta.total} job{result.meta.total === 1 ? '' : 's'} · Page{' '}
              {query.page} of {pages}
            </span>
            <div>
              <button
                className="customer-secondary"
                disabled={loading || query.page <= 1}
                type="button"
                onClick={() =>
                  setQuery((value) => ({ ...value, page: value.page - 1 }))
                }
              >
                Previous
              </button>
              <button
                className="customer-secondary"
                disabled={loading || query.page >= pages}
                type="button"
                onClick={() =>
                  setQuery((value) => ({ ...value, page: value.page + 1 }))
                }
              >
                Next
              </button>
            </div>
          </div>
        </section>
        <aside aria-label="Selected repair job">
          {selected ? (
            <JobDetail
              key={`${selected.id}:${selected.version}`}
              job={selected}
              api={api}
              user={user}
              options={{ mechanics }}
              onSaved={async () => {
                await open(selected.id);
                setReload((value) => value + 1);
              }}
              onArchived={() => {
                setSelected(null);
                setReload((value) => value + 1);
              }}
            />
          ) : (
            <div className="customer-panel customer-state">
              <h2>Repair progress</h2>
              <p>Select a repair job to see its details and current status.</p>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
