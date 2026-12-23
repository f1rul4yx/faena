// Cliente HTTP mínimo para la API de Faena
export class ApiError extends Error {
  constructor(status, detail) {
    super(typeof detail === 'string' ? detail : 'Error en la solicitud');
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

let unauthorizedHandler = null;
export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

export function errorMessage(err) {
  if (err instanceof ApiError) {
    const d = err.detail;
    if (typeof d === 'string') return d;
    if (Array.isArray(d)) {
      return d
        .map((item) => String(item && item.msg ? item.msg : item).replace(/^Value error,\s*/i, ''))
        .join('. ');
    }
    if (d && typeof d === 'object' && d.message) return d.message;
    return 'Error en la solicitud';
  }
  return (err && err.message) || 'No se pudo conectar con el servidor';
}

async function handleResponse(res, silent401) {
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  if (!res.ok) {
    const detail = data && typeof data === 'object' && 'detail' in data
      ? data.detail
      : (data || `Error ${res.status}`);
    if (res.status === 401 && !silent401 && unauthorizedHandler) unauthorizedHandler(detail);
    throw new ApiError(res.status, detail);
  }
  return data;
}

export async function api(path, { method = 'GET', body, silent401 = false } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new ApiError(0, 'No se pudo conectar con el servidor. Comprueba tu conexión.');
  }
  return handleResponse(res, silent401);
}

export async function upload(path, formData, { silent401 = false } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      body: formData,
    });
  } catch (err) {
    throw new ApiError(0, 'No se pudo conectar con el servidor. Comprueba tu conexión.');
  }
  return handleResponse(res, silent401);
}

export const get = (path, opts = {}) => api(path, { ...opts });
export const post = (path, body = {}, opts = {}) => api(path, { method: 'POST', body, ...opts });
export const put = (path, body = {}, opts = {}) => api(path, { method: 'PUT', body, ...opts });
export const patch = (path, body = {}, opts = {}) => api(path, { method: 'PATCH', body, ...opts });
export const del = (path, opts = {}) => api(path, { method: 'DELETE', ...opts });
