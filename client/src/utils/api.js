const CSRF_STORAGE_KEY = 'edupulse_crm_csrf_token';

let csrfToken =
  typeof window !== 'undefined' ? window.sessionStorage.getItem(CSRF_STORAGE_KEY) || null : null;
let unauthorizedHandler = null;

export function setCsrfToken(token) {
  csrfToken = token || null;
  if (typeof window !== 'undefined') {
    if (csrfToken) {
      window.sessionStorage.setItem(CSRF_STORAGE_KEY, csrfToken);
    } else {
      window.sessionStorage.removeItem(CSRF_STORAGE_KEY);
    }
  }
}

export function getCsrfToken() {
  return csrfToken;
}

export function clearCsrfToken() {
  csrfToken = null;
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(CSRF_STORAGE_KEY);
  }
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
