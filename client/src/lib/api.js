export class ApiError extends Error {
  constructor(message, { status, code, fields } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function createApiClient(fetchImpl = globalThis.fetch) {
  return async function request(
    path,
    { body, csrfToken, headers, ...options } = {},
  ) {
    // Keep credentials on the same origin, including when modules supply paths.
    let decodedPath;
    const pathname = typeof path === 'string' ? path.split('?')[0] : '';
    try {
      decodeURIComponent(path);
      decodedPath = decodeURIComponent(pathname);
    } catch {
      throw new TypeError('Use a correctly encoded relative API path.');
    }
    if (
      typeof path !== 'string' ||
      path.length > 4096 ||
      !/^\/[a-zA-Z0-9][a-zA-Z0-9/_.%-]*$/.test(pathname) ||
      /[\\#]/.test(path) ||
      [...path].some((character) => character.charCodeAt(0) <= 32) ||
      decodedPath.includes('..') ||
      decodedPath.includes('\\') ||
      decodedPath.includes('%')
    ) {
      throw new TypeError('Use a relative API path such as /health.');
    }
    const requestHeaders = new Headers(headers);
    requestHeaders.set('Accept', 'application/json');
    if (body !== undefined)
      requestHeaders.set('Content-Type', 'application/json');
    if (csrfToken) requestHeaders.set('X-CSRF-Token', csrfToken);
    let response;
    try {
      response = await fetchImpl(`/api/v1${path}`, {
        ...options,
        headers: requestHeaders,
        credentials: 'include',
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new ApiError(
        'Cannot reach the service. Check the connection and try again.',
        {
          code: 'NETWORK_ERROR',
        },
      );
    }
    if (response.status === 204) return undefined;
    let payload;
    try {
      const type = response.headers.get('content-type') || '';
      if (!type.includes('application/json')) throw new Error('Expected JSON');
      payload = await response.json();
    } catch {
      throw new ApiError('The service returned an unexpected response.', {
        status: response.status,
        code: 'INVALID_RESPONSE',
      });
    }
    if (!response.ok) {
      throw new ApiError(payload?.error?.message || 'The request failed.', {
        status: response.status,
        code: payload?.error?.code || 'REQUEST_FAILED',
        fields: payload?.error?.fields,
      });
    }
    if (
      !payload ||
      typeof payload !== 'object' ||
      !Object.hasOwn(payload, 'data')
    ) {
      throw new ApiError('The service returned an unexpected response.', {
        status: response.status,
        code: 'INVALID_RESPONSE',
      });
    }
    // Keep list metadata available rather than unwrapping only data.
    return payload;
  };
}

export const api = createApiClient();
