// Utilidades de interfaz: iconos, escapado, fechas, toasts y modales
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7.5 16v2.5"/><path d="M12 11v7.5"/><path d="M16.5 6.5v12"/>',
  tasks: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 3 3 5-6"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  sliders: '<path d="M4 6h9"/><path d="M19 6h1"/><circle cx="16" cy="6" r="2.4"/><path d="M4 12h2"/><path d="M12 12h8"/><circle cx="9" cy="12" r="2.4"/><path d="M4 18h9"/><path d="M19 18h1"/><circle cx="16" cy="18" r="2.4"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  x: '<path d="M6 6l12 12"/><path d="M18 6 6 18"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M10 12h4"/>',
  restore: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  star: '<path d="m12 3 2.1 5.6 5.9.4-4.5 3.9 1.4 5.8L12 15.6 7.1 18.7l1.4-5.8L4 9l5.9-.4Z"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  key: '<circle cx="8" cy="15" r="4.5"/><path d="m11.2 11.8 8.3-8.3"/><path d="m16.5 6.5 2.5 2.5"/><path d="m14 9 2 2"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  swap: '<path d="m7 4-4 4 4 4"/><path d="M3 8h14"/><path d="m17 20 4-4-4-4"/><path d="M21 16H7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.5h.01"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  house: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z"/><circle cx="12" cy="13" r="3.5"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
};

export function icon(name, cls = '') {
  const body = ICONS[name] || '';
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

export const COLORS = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#0ea5e9', '#8b5cf6', '#ef4444', '#14b8a6', '#f97316', '#64748b'];
export const MEMBER_EMOJIS = ['🦊', '🌻', '😎', '🐼', '🐸', '🚀', '🌟', '⚡', '🎧', '🐙', '🦁', '🐧'];
export const TASK_EMOJIS = ['🧹', '🍽️', '🧺', '🗑️', '🛏️', '🛁', '🚿', '🧽', '🪣', '🧼', '🛒', '🍳', '🐕', '🐈', '🪴', '📚', '🧸', '🚗', '👕', '🧊'];
export const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']; // índice 0 = lunes
export const WEEKDAYS_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
export const ROLE_LABELS = { admin: 'Administrador', member: 'Integrante', viewer: 'Solo lectura' };
export const ROLE_DESCRIPTIONS = {
  admin: 'Puede gestionar tareas, integrantes y ajustes, además de completar sus propias tareas.',
  member: 'Ve todo, completa sus tareas y consulta el calendario y las estadísticas.',
  viewer: 'Solo lectura: ideal para padres o familiares que quieren ver el progreso sin tocar nada.',
};

// ---------- Fechas ----------
export function parseISODate(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
export function addDaysIso(iso, delta) {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + delta);
  return toISODate(d);
}
export function todayIsoLocal() { return toISODate(new Date()); }
export function diffDays(isoA, isoB) {
  return Math.round((parseISODate(isoA) - parseISODate(isoB)) / 86400000);
}
export function isoWeekday(iso) { return (parseISODate(iso).getDay() + 6) % 7; } // 0 = lunes

const DTF_LONG = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const DTF_SHORT = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const DTF_WEEKDAY_DAY = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric' });
const DTF_MONTH = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });
const DTF_TIME = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false });
const DTF_DATETIME = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

function cap(str) { return str ? str.charAt(0).toUpperCase() + str.slice(1) : str; }

export function fmtDayLong(iso) { return cap(DTF_LONG.format(parseISODate(iso))); }
export function fmtShortDate(iso) { return cap(DTF_SHORT.format(parseISODate(iso)).replace(/\./g, '')); }
export function fmtWeekdayDay(iso) { return cap(DTF_WEEKDAY_DAY.format(parseISODate(iso)).replace(/\./g, '')); }
export function fmtMonth(month) {
  const [y, m] = String(month).split('-').map(Number);
  return cap(DTF_MONTH.format(new Date(y, m - 1, 1)));
}
export function fmtTime(isoDateTime) { return DTF_TIME.format(new Date(isoDateTime)); }
export function fmtDateTime(isoDateTime) { return DTF_DATETIME.format(new Date(isoDateTime)).replace(/\./g, ''); }
export function relDayLabel(iso, todayIso) {
  const d = diffDays(iso, todayIso);
  if (d === 0) return 'Hoy';
  if (d === 1) return 'Mañana';
  if (d === -1) return 'Ayer';
  return fmtWeekdayDay(iso);
}
export function fmtRelative(isoDateTime) {
  const then = new Date(isoDateTime).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Math.max(0, (Date.now() - then) / 1000);
  if (diff < 60) return 'ahora mismo';
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
  if (diff < 7 * 86400) return `hace ${Math.floor(diff / 86400)} d`;
  return fmtDateTime(isoDateTime);
}

// ---------- Color / avatar ----------
export function safeColor(color, fallback = '#6366f1') {
  return /^#[0-9a-fA-F]{6}$/.test(String(color || '')) ? color : fallback;
}
export function hexToRgba(hex, alpha) {
  const c = safeColor(hex).slice(1);
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
export function avatarHtml(user, cls = '') {
  const color = safeColor(user && user.color);
  const emoji = String((user && user.emoji) || '').trim();
  const name = String((user && user.name) || '?').trim();
  const inner = emoji ? esc(Array.from(emoji)[0]) : esc(name.charAt(0).toUpperCase() || '?');
  return `<span class="avatar ${emoji ? 'emoji ' : ''}${cls}" style="--avatar-color:${color}" aria-hidden="true">${inner}</span>`;
}

// ---------- Toasts ----------
let toastWrap = null;
export function toast(message, type = '', ms = 3500) {
  if (!toastWrap || !document.body.contains(toastWrap)) {
    toastWrap = document.createElement('div');
    toastWrap.className = 'toast-wrap';
    document.body.appendChild(toastWrap);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  toastWrap.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 230);
  }, ms);
}

// ---------- Modales ----------
export function openModal({ title, body = '', foot = '', size = '', onClose = null, dismissible = true }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal ${size}" role="dialog" aria-modal="true">
      <div class="modal-head">
        <div class="modal-title">${title}</div>
        <button type="button" class="icon-btn plain" data-modal-close aria-label="Cerrar">${icon('x')}</button>
      </div>
      <div class="modal-body">${body}</div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
    </div>`;
  const modal = backdrop.querySelector('.modal');
  let closed = false;

  function onKey(e) {
    if (e.key === 'Escape' && dismissible) close();
  }
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
    if (typeof onClose === 'function') onClose();
  }
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop && dismissible) close();
  });
  modal.querySelectorAll('[data-modal-close]').forEach((btn) => btn.addEventListener('click', close));
  document.addEventListener('keydown', onKey);
  document.body.appendChild(backdrop);
  const focusTarget = modal.querySelector('[autofocus]') || modal.querySelector('input:not([type="hidden"]):not([disabled]), select, textarea');
  if (focusTarget) setTimeout(() => { try { focusTarget.focus({ preventScroll: true }); } catch { /* nada */ } }, 40);

  return {
    el: modal,
    backdrop,
    close,
    $: (sel) => modal.querySelector(sel),
    $$: (sel) => Array.from(modal.querySelectorAll(sel)),
  };
}

export function confirmDialog({ title, message, confirmText = 'Confirmar', cancelText = 'Cancelar', danger = false }) {
  return new Promise((resolve) => {
    let decided = false;
    const modal = openModal({
      title: esc(title),
      size: 'modal-sm',
      body: `<p class="muted" style="line-height:1.5">${message}</p>`,
      foot: `<button type="button" class="btn btn-ghost" data-cancel>${esc(cancelText)}</button>
             <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(confirmText)}</button>`,
      onClose: () => { if (!decided) resolve(false); },
    });
    modal.$('[data-cancel]').addEventListener('click', () => { decided = true; resolve(false); modal.close(); });
    modal.$('[data-ok]').addEventListener('click', () => { decided = true; resolve(true); modal.close(); });
  });
}

export function setButtonLoading(btn, loading, loadingText = 'Guardando…') {
  if (!btn) return;
  if (loading) {
    btn.dataset.originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner" style="width:15px;height:15px;border-width:2px"></span> ${esc(loadingText)}`;
  } else {
    btn.disabled = false;
    if (btn.dataset.originalHtml) btn.innerHTML = btn.dataset.originalHtml;
  }
}
