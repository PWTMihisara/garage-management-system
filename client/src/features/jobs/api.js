const validId = (value) => {
  if (typeof value !== 'string' || !/^[a-fA-F0-9]{24}$/.test(value))
    throw new TypeError('Use a valid job ID.');
  return value.toLowerCase();
};

function query(values = {}) {
  const result = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value !== '' && value !== undefined && value !== false)
      result.set(key, String(value));
  return result.toString();
}

export function createJobApi(request) {
  return {
    list: (options, signal) => request(`/jobs?${query(options)}`, { signal }),
    get: async (id, { includeArchived = false, signal } = {}) =>
      (
        await request(
          `/jobs/${validId(id)}${includeArchived ? '?includeArchived=true' : ''}`,
          { signal },
        )
      ).data,
    create: async (body) =>
      (await request('/jobs', { method: 'POST', body })).data,
    update: async (id, body) =>
      (await request(`/jobs/${validId(id)}`, { method: 'PATCH', body })).data,
    archive: (id, expectedVersion) =>
      request(`/jobs/${validId(id)}`, {
        method: 'DELETE',
        body: { expectedVersion },
      }),
    vehicle: async (id, signal) =>
      (await request(`/vehicles/${validId(id)}`, { signal })).data,
    options: async (signal) => {
      const [vehicles, mechanics, appointments] = await Promise.all([
        request('/vehicles?limit=100', { signal }),
        request('/auth/mechanics', { signal }),
        request('/appointments?limit=100&status=confirmed', { signal }),
      ]);
      return {
        vehicles: vehicles.data,
        mechanics: mechanics.data,
        appointments: appointments.data,
      };
    },
  };
}
