export default function ServiceStatus({ label, description, status }) {
  const text = {
    checking: 'Checking',
    online: 'Connected',
    offline: 'Unavailable',
  }[status];
  return (
    <div className="service-row">
      <div className="service-symbol" aria-hidden="true">
        {label === 'API service' ? '↗' : '≋'}
      </div>
      <div className="service-detail">
        <h3>{label}</h3>
        <p>{description}</p>
      </div>
      <span className={`status-badge ${status}`}>
        <span className="status-dot" />
        {text}
      </span>
    </div>
  );
}
