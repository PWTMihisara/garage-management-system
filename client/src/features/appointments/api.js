const validId = (value) => {
  if (typeof value !== 'string' || !/^[a-fA-F0-9]{24}$/.test(value))
    throw new TypeError('Use a valid appointment ID.');
  return value.toLowerCase();
};
export function createAppointmentApi(request) {
  function query(values = {}) {
    const result = new URLSearchParams();
    for (const [key, value] of Object.entries(values))
      if (value !== '' && value !== undefined && value !== false)
        result.set(key, String(value));
    return result.toString();
  }
  return {
    list: (options, signal) =>
      request(`/appointments?${query(options)}`, { signal }),
    get: async (id, { includeArchived = false, signal } = {}) =>
      (
        await request(
          `/appointments/${validId(id)}${includeArchived ? '?includeArchived=true' : ''}`,
          { signal },
        )
      ).data,
    availability: async (date, signal) =>
      (
        await request(`/appointments/availability?${query({ date })}`, {
          signal,
        })
      ).data,
    create: async (body) =>
      (await request('/appointments', { method: 'POST', body })).data,
    update: async (id, body) =>
      (await request(`/appointments/${validId(id)}`, { method: 'PATCH', body }))
        .data,
    cancel: (id, expectedVersion) =>
      request(`/appointments/${validId(id)}`, {
        method: 'DELETE',
        body: { expectedVersion },
      }),
    vehicles: (options, signal) =>
      request(`/vehicles?${query({ ...options, limit: 10 })}`, { signal }),
    vehicle: async (id, admin, signal) =>
      (
        await request(
          `/vehicles/${validId(id)}${admin ? '?includeArchived=true' : ''}`,
          { signal },
        )
      ).data,
  };
}
export function colomboDate(value) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Colombo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(new Date(value))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export function formatSlot(value) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
export function editable(appointment, admin, now = Date.now()) {
  return (
    !appointment.archivedAt &&
    new Date(appointment.slotStart).getTime() > now &&
    (appointment.status === 'requested' ||
      (admin && appointment.status === 'confirmed'))
  );
}
export function cancellable(appointment, now = Date.now()) {
  return (
    !appointment.archivedAt &&
    new Date(appointment.slotStart).getTime() > now &&
    ['requested', 'confirmed'].includes(appointment.status)
  );
}
export function appointmentChanges(form, previous) {
  const result = { expectedVersion: previous.version };
  if (
    new Date(form.slotStart).getTime() !==
    new Date(previous.slotStart).getTime()
  )
    result.slotStart = form.slotStart;
  if (form.serviceDescription.trim() !== previous.serviceDescription)
    result.serviceDescription = form.serviceDescription.trim();
  return result;
}
