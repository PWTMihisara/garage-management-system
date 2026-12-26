export function vehicleId(id) {
  if (typeof id !== 'string' || !/^[a-fA-F0-9]{24}$/.test(id))
    throw new TypeError('Use a valid vehicle ID.');
  return id.toLowerCase();
}
function queryString({
  page = 1,
  limit = 10,
  search = '',
  customerId,
  includeArchived = false,
} = {}) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (search.trim()) query.set('search', search.trim());
  if (customerId) query.set('customerId', vehicleId(customerId));
  if (includeArchived) query.set('includeArchived', 'true');
  return query.toString();
}
export function createVehicleApi(request) {
  return {
    list: (options, signal) =>
      request(`/vehicles?${queryString(options)}`, { signal }),
    get: async (id, { includeArchived = false, signal } = {}) =>
      (
        await request(
          `/vehicles/${vehicleId(id)}${includeArchived ? '?includeArchived=true' : ''}`,
          { signal },
        )
      ).data,
    create: async (body) =>
      (await request('/vehicles', { method: 'POST', body })).data,
    update: async (id, body) =>
      (await request(`/vehicles/${vehicleId(id)}`, { method: 'PATCH', body }))
        .data,
    archive: (id) =>
      request(`/vehicles/${vehicleId(id)}`, { method: 'DELETE' }),
    history: (id, { page = 1, includeArchived = false } = {}, signal) =>
      request(
        `/vehicles/${vehicleId(id)}/jobs?${queryString({ page, includeArchived })}`,
        { signal },
      ),
    customers: (options, signal) =>
      request(`/customers?${queryString(options)}`, { signal }),
    customer: async (id, signal) =>
      (
        await request(`/customers/${vehicleId(id)}?includeArchived=true`, {
          signal,
        })
      ).data,
  };
}
export function vehiclePayload(values) {
  return {
    registrationNumber: values.registrationNumber
      .trim()
      .toUpperCase()
      .replace(/[\s-]/g, ''),
    make: values.make.trim(),
    model: values.model.trim(),
    year:
      values.year === '' || values.year === null ? null : Number(values.year),
  };
}
export function changedVehicleFields(values, previous) {
  const current = vehiclePayload(values),
    original = vehiclePayload({ ...previous, year: previous.year ?? '' });
  return Object.fromEntries(
    Object.entries(current).filter(([key, value]) => original[key] !== value),
  );
}
