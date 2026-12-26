export async function checkServices(request, signal) {
  const results = await Promise.allSettled([
    request('/health', { signal }),
    request('/ready', { signal }),
  ]);
  if (signal?.aborted)
    throw new DOMException('Request cancelled.', 'AbortError');
  return {
    api:
      results[0].status === 'fulfilled' &&
      results[0].value?.data?.status === 'ok'
        ? 'online'
        : 'offline',
    database:
      results[1].status === 'fulfilled' &&
      results[1].value?.data?.status === 'ready'
        ? 'online'
        : 'offline',
  };
}
