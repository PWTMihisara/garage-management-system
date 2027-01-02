import { useEffect, useRef, useState } from 'react';
import ServiceStatus from './components/ServiceStatus.jsx';
import AccountMenu from './features/auth/AccountMenu.jsx';
import { useAuth } from './features/auth/context.js';
import AppointmentsPage from './features/appointments/AppointmentsPage.jsx';
import VehiclesPage from './features/vehicles/VehiclesPage.jsx';
import CustomersPage from './features/customers/CustomersPage.jsx';
import JobsPage from './features/jobs/JobsPage.jsx';
import { api } from './lib/api.js';
import { checkServices } from './lib/status.js';

const modules = [
  {
    number: '01',
    name: 'Customers',
    text: 'Customer profiles and contact details.',
  },
  {
    number: '02',
    name: 'Vehicles',
    text: 'Vehicle records and service history.',
  },
  {
    number: '03',
    name: 'Appointments',
    text: 'Service bookings and availability.',
  },
  {
    number: '04',
    name: 'Repair jobs',
    text: 'Workshop assignments and progress.',
  },
  {
    number: '05',
    name: 'Spare parts',
    text: 'Inventory and parts used on jobs.',
  },
];
const initial = { api: 'checking', database: 'checking' };

export default function App() {
  const { user } = useAuth();
  const route = () =>
    ['#/customers', '#/vehicles', '#/appointments', '#/jobs'].includes(
      window.location.hash,
    )
      ? window.location.hash.slice(2)
      : 'overview';
  const [view, setView] = useState(route);
  const canManageCustomers = ['admin', 'customer'].includes(user.role);
  const [status, setStatus] = useState(initial);
  const [checking, setChecking] = useState(true);
  const [checkedAt, setCheckedAt] = useState(null);
  const requestRef = useRef(null);

  async function refresh() {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setChecking(true);
    setStatus(initial);
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const result = await checkServices(api, controller.signal);
      if (requestRef.current !== controller) return;
      setStatus(result);
      setCheckedAt(new Date());
    } catch (error) {
      if (requestRef.current !== controller) return;
      if (error.name === 'AbortError') {
        setStatus({ api: 'offline', database: 'offline' });
        setCheckedAt(new Date());
      }
    } finally {
      clearTimeout(timeout);
      if (requestRef.current === controller) setChecking(false);
    }
  }

  useEffect(() => {
    void refresh();
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, []);

  useEffect(() => {
    const navigate = () => {
      if (
        ![
          '#/customers',
          '#/vehicles',
          '#/appointments',
          '#/jobs',
          '#/overview',
        ].includes(window.location.hash)
      )
        return;
      setView(window.location.hash.slice(2));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  const connected = status.api === 'online' && status.database === 'online';

  return (
    <div className="workspace">
      <a className="skip-link" href="#main">
        Skip to workspace
      </a>
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="Garage home">
          <span className="brand-mark">g.</span>
          <span>
            garage<span className="brand-caption">MANAGEMENT SYSTEM</span>
          </span>
        </a>
        <p className="nav-label">WORKSPACE</p>
        <nav aria-label="Workspace navigation">
          <a
            className={view === 'overview' ? 'nav-active' : 'nav-idle'}
            href="#/overview"
            aria-current={view === 'overview' ? 'page' : undefined}
          >
            <span aria-hidden="true">▦</span> Overview{' '}
            <span className="nav-arrow" aria-hidden="true">
              ↗
            </span>
          </a>
          {canManageCustomers && (
            <a
              className={view === 'customers' ? 'nav-active' : 'nav-idle'}
              href="#/customers"
              aria-current={view === 'customers' ? 'page' : undefined}
            >
              <span aria-hidden="true">◎</span>
              {user.role === 'customer' ? 'My profile' : 'Customers'}
            </a>
          )}
          <a
            className={view === 'jobs' ? 'nav-active' : 'nav-idle'}
            href="#/jobs"
            aria-current={view === 'jobs' ? 'page' : undefined}
          >
            <span aria-hidden="true">▣</span> Repair jobs
          </a>
          {canManageCustomers && (
            <a
              className={view === 'vehicles' ? 'nav-active' : 'nav-idle'}
              href="#/vehicles"
              aria-current={view === 'vehicles' ? 'page' : undefined}
            >
              <span aria-hidden="true">▱</span>
              {user.role === 'customer' ? 'My vehicles' : 'Vehicles'}
            </a>
          )}
          {canManageCustomers && (
            <a
              className={view === 'appointments' ? 'nav-active' : 'nav-idle'}
              href="#/appointments"
              aria-current={view === 'appointments' ? 'page' : undefined}
            >
              <span aria-hidden="true">◷</span>Appointments
            </a>
          )}
        </nav>
        <p className="nav-label modules-label">PLANNED MODULES</p>
        <ul className="module-nav">
          {modules.slice(4).map((module) => (
            <li key={module.name}>
              <span className="nav-number">{module.number}</span>
              {module.name}
            </li>
          ))}
        </ul>
        <div className="sidebar-footer">
          <span className="sidebar-dot" />
          <div>
            Development workspace<small>Foundation · v0.1</small>
          </div>
        </div>
      </aside>

      <div className="page">
        <header className="topbar">
          <span>
            Workspace <span className="breadcrumb-divider">/</span>{' '}
            <strong>
              {view === 'customers'
                ? user.role === 'customer'
                  ? 'My profile'
                  : 'Customers'
                : view === 'vehicles'
                  ? 'Vehicles'
                  : view === 'appointments'
                    ? 'Appointments'
                    : view === 'jobs'
                      ? 'Repair jobs'
                      : 'Overview'}
            </strong>
          </span>
          <div className="topbar-right">
            <AccountMenu />
            <span className="environment-label">LOCAL DEVELOPMENT</span>
          </div>
        </header>
        <main id="main">
          {view === 'appointments' ? (
            <AppointmentsPage />
          ) : view === 'jobs' ? (
            <JobsPage />
          ) : view === 'vehicles' ? (
            <VehiclesPage />
          ) : view === 'customers' ? (
            <CustomersPage />
          ) : (
            <>
              <div className="page-heading">
                <div>
                  <p className="eyebrow">THE WORKSHOP, CONNECTED</p>
                  <h1>
                    Workspace overview<span>.</span>
                  </h1>
                  <p className="page-description">
                    One place to bring your garage operations together.
                  </p>
                </div>
                <span className="version-tag">FOUNDATION / 01</span>
              </div>

              <section
                className="welcome-panel"
                aria-labelledby="welcome-title"
              >
                <div className="welcome-copy">
                  <span className="panel-kicker">BUILDING THE BASICS</span>
                  <h2 id="welcome-title">
                    Good service starts
                    <br />
                    with a solid foundation.
                  </h2>
                  <p>
                    The workspace is taking shape. Check the service connection
                    below before adding your first garage records.
                  </p>
                  <a className="text-link" href="#connections">
                    View service connection <span aria-hidden="true">↗</span>
                  </a>
                </div>
                <div className="workshop-art" aria-hidden="true">
                  <div className="orbit orbit-one" />
                  <div className="orbit orbit-two" />
                  <div className="art-center">
                    g<span>.</span>
                  </div>
                  <span className="art-label">READY FOR WHAT'S NEXT</span>
                </div>
              </section>

              <section
                className="connection-panel"
                id="connections"
                aria-labelledby="connection-title"
              >
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">LIVE CONNECTION</p>
                    <h2 id="connection-title">Service status</h2>
                  </div>
                  <button
                    type="button"
                    className="refresh-button"
                    onClick={() => void refresh()}
                    disabled={checking}
                  >
                    <span aria-hidden="true">↻</span>
                    {checking ? 'Checking…' : 'Check again'}
                  </button>
                </div>
                <div
                  className="service-list"
                  aria-live="polite"
                  aria-busy={checking}
                >
                  <ServiceStatus
                    label="API service"
                    description="Connection to the application server"
                    status={status.api}
                  />
                  <ServiceStatus
                    label="Database"
                    description="Connection to the garage database"
                    status={status.database}
                  />
                </div>
                <div className="connection-footer">
                  <p>
                    {checking
                      ? 'Checking the latest service connection…'
                      : connected
                        ? 'All services are connected. The foundation is ready for the next module.'
                        : 'A service is unavailable. Start the API and MongoDB, then check again.'}
                  </p>
                  {checkedAt && !checking && (
                    <span>
                      Checked{' '}
                      {checkedAt.toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  )}
                </div>
              </section>

              <section
                className="modules-section"
                aria-labelledby="modules-title"
              >
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">WHAT COMES NEXT</p>
                    <h2 id="modules-title">Your garage toolkit</h2>
                  </div>
                  <span className="muted-label">1 planned module</span>
                </div>
                <div className="module-grid">
                  {modules.map((module) => (
                    <article className="module-card" key={module.name}>
                      <div className="module-card-top">
                        <span>{module.number}</span>
                        <span className="planned-label">
                          {['01', '02', '03'].includes(module.number)
                            ? canManageCustomers
                              ? 'Available'
                              : 'Restricted'
                            : module.number === '04'
                              ? 'Available'
                              : 'Planned'}
                        </span>
                      </div>
                      <h3>
                        {(['01', '02', '03'].includes(module.number) &&
                          canManageCustomers) ||
                        module.number === '04' ? (
                          <a
                            href={
                              module.number === '04'
                                ? '#/jobs'
                                : module.number === '01'
                                  ? '#/customers'
                                  : module.number === '02'
                                    ? '#/vehicles'
                                    : '#/appointments'
                            }
                          >
                            {user.role === 'customer' && module.number === '01'
                              ? 'My profile'
                              : module.name}
                          </a>
                        ) : (
                          module.name
                        )}
                      </h3>
                      <p>{module.text}</p>
                    </article>
                  ))}
                </div>
              </section>
            </>
          )}
          <footer className="page-footer">
            <span>Garage Management System</span>
            <span>Built for a better workshop day.</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
