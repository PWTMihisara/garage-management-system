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
    vehicles: (options = {}, signal) =>
      request(
        `/vehicles?${query({ page: options.page || 1, limit: 10, search: options.search || '' })}`,
        { signal },
      ),
    mechanics: async (signal) =>
      (await request('/auth/mechanics', { signal })).data,
    appointments: (vehicleId, page = 1, signal) => {
      if (!vehicleId) return Promise.resolve({ data: [], meta: { total: 0 } });
      return request(
        `/appointments?${query({ page, limit: 10, status: 'confirmed', vehicleId })}`,
        { signal },
      );
    },
  };
}
