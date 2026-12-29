// In production the app is served from the same origin as the API, so the default base is
// an empty string (relative URLs). Development sets VITE_API_URL in .env.development.
// An explicitly configured URL must be http(s); anything else is ignored rather than embedded.
const configured = String(import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const validConfigured = /^https?:\/\//i.test(configured) ? configured : '';
export const URL = validConfigured;

export class ApiError extends Error {
  constructor(message, status = 0, code = 'ERROR', details = undefined) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const AUTH_ENDPOINTS = [
  '/auth/login', '/auth/register', '/auth/logout', '/auth/me', '/auth/forgot-password',
  '/auth/reset-password', '/auth/verify-email', '/auth/resend-verification',
  '/auth/verify-email-change', '/auth/password', '/auth/email',
];

const isAuthCall = (path) => AUTH_ENDPOINTS.some((prefix) => path === prefix || path.startsWith(`${prefix}?`));

/**
 * Thin fetch wrapper around the SmartClinic API.
 * Sessions live in an HttpOnly cookie set by the server; page scripts never see the token.
 * Resolves with `{ data, meta }` and throws an ApiError with a friendly message.
 */
export async function api(path, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(`${URL}/api${path}`, {
      method,
      credentials: 'include',
      signal,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('Cannot reach the clinic server. Make sure the backend is running.', 0, 'NETWORK_ERROR');
  }

  let json = null;
  try {
    json = await response.json();
  } catch {
    // Non-JSON response (proxy error, gateway timeout, etc.)
  }

  if (!response.ok || !json?.success) {
    const details = json?.error?.details;
    const detailText = Array.isArray(details)
      ? details.map((item) => item?.message).filter(Boolean).join(' ')
      : '';
    const message = detailText || json?.error?.message || `Request failed (${response.status})`;
    // A 401 from an ordinary API call means the session cookie is missing/expired.
    // Auth endpoints (login, me during boot, reset, etc.) handle 401 themselves.
    if (response.status === 401 && !isAuthCall(path)) {
      window.dispatchEvent(new CustomEvent('smartclinic:unauthorized'));
    }
    throw new ApiError(message, response.status, json?.error?.code || 'ERROR', details);
  }

  return { data: json.data, meta: json.meta ?? null };
}

/** Builds a query string from an object, skipping empty / null / undefined values. */
export function queryString(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

/** Extracts a filename from a Content-Disposition header, with a safe fallback. */
function filenameFrom(header, fallback) {
  if (!header) return fallback;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  const plain = /filename="?([^";]+)"?/i.exec(header);
  try {
    return decodeURIComponent((star?.[1] || plain?.[1] || fallback).trim());
  } catch {
    return fallback;
  }
}

/**
 * Downloads an authenticated binary file (PDF invoice / prescription) and saves it in the browser.
 * Resolves with the saved filename.
 */
export async function downloadFile(path, fallbackName = 'download.pdf') {
  let response;
  try {
    response = await fetch(`${URL}/api${path}`, { credentials: 'include' });
  } catch {
    throw new ApiError('Cannot reach the clinic server. Make sure the backend is running.', 0, 'NETWORK_ERROR');
  }
  if (!response.ok) {
    let json = null;
    try {
      json = await response.json();
    } catch { /* non-JSON error */ }
    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent('smartclinic:unauthorized'));
    }
    throw new ApiError(json?.error?.message || `Download failed (${response.status})`, response.status, json?.error?.code || 'ERROR');
  }
  const blob = await response.blob();
  const filename = filenameFrom(response.headers.get('Content-Disposition'), fallbackName);
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => window.URL.revokeObjectURL(url), 1500);
  return filename;
}

/** Saves a JSON object as a file in the browser (used for privacy data exports). */
export function downloadJson(data, filename = 'smartclinic-export.json') {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => window.URL.revokeObjectURL(url), 1500);
  return filename;
}
