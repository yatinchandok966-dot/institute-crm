let csrfToken = null;
let unauthorizedHandler = null;

export function setCsrfToken(token) {
  csrfToken = token || null;
}

export function getCsrfToken() {
  return csrfToken;
}

export function clearCsrfToken() {
  csrfToken = null;
}

export function setOnUnauthorized(handler) {
  unauthorizedHandler = handler;
}

/**
 * Shared fetch wrapper for authenticated CRM API calls.
 * Always sends HttpOnly cookies (`credentials: 'include'`) and attaches `X-CSRF-Token`
 * on state-changing requests. Triggers the unauthorized handler on HTTP 401.
 */
export async function apiFetch(url, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});

  if (options.body && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken);
  }

  const response = await fetch(url, {
    ...options,
    method,
    headers,
    credentials: 'include',
    cache: options.cache || 'no-store',
  });

  if (response.status === 401 && unauthorizedHandler) {
    unauthorizedHandler();
  }

  return response;
}
