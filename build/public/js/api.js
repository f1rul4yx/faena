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

function statusMessage(status) {
  const messages = {
    400: 'Solicitud no válida',
    401: 'No has iniciado sesión',
    403: 'No tienes permiso para hacer esto',
    404: 'Recurso no encontrado',
    409: 'La operación entra en conflicto con el estado actual',
    413: 'El archivo o la foto es demasiado grande para el servidor',
    415: 'Formato de archivo no admitido',
    422: 'Los datos enviados no son válidos',
    429: 'Demasiadas peticiones. Espera un momento e inténtalo de nuevo',
    500: 'Error interno del servidor. Revisa los registros del contenedor',
    502: 'El servidor no está disponible en este momento',
    503: 'Servicio no disponible en este momento',
    504: 'El servidor tardó demasiado en responder',
  };
  return messages[status] || `Error ${status}`;
}

async function handleResponse(res, silent401) {
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  if (!res.ok) {
    let detail;
    if (data && typeof data === 'object' && 'detail' in data) {
      detail = data.detail;
    } else if (typeof data === 'string' && data.trim() && data.trim().length <= 200 && !/^<!doctype|^<html/i.test(data.trim())) {
      detail = data.trim();
    } else {
      detail = statusMessage(res.status);
    }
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
