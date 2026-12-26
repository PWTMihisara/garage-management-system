function customerId(id) {
  if (typeof id !== 'string' || !/^[a-fA-F0-9]{24}$/.test(id))
    throw new TypeError('Use a valid customer ID.');
  return id.toLowerCase();
}

export function createCustomerApi(request) {
  return {
    list(
      { page = 1, limit = 20, search = '', includeArchived = false } = {},
      signal,
    ) {
      const query = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (search.trim()) query.set('search', search.trim());
      if (includeArchived) query.set('includeArchived', 'true');
      return request(`/customers?${query}`, { signal });
    },
    async get(id, { includeArchived = false, signal } = {}) {
      return (
        await request(
          `/customers/${customerId(id)}${includeArchived ? '?includeArchived=true' : ''}`,
          { signal },
        )
      ).data;
    },
    async create(body) {
      return (await request('/customers', { method: 'POST', body })).data;
    },
    async update(id, body) {
      return (
        await request(`/customers/${customerId(id)}`, { method: 'PATCH', body })
      ).data;
    },
    archive: (id) =>
      request(`/customers/${customerId(id)}`, { method: 'DELETE' }),
  };
}

export function contactPayload(values) {
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  return {
    fullName: text(values.fullName),
    email: text(values.email).toLowerCase(),
    phone: text(values.phone).replace(/[\s().-]/g, ''),
    address: text(values.address),
  };
}

export function changedContactFields(values, previous) {
  const current = contactPayload(values);
  const original = contactPayload(previous);
  return Object.fromEntries(
    Object.entries(current).filter(([key, value]) => original[key] !== value),
  );
}
