// Punto de entrada de Faena: sesión, navegación, campana y arranque de la PWA
import { get, post, setUnauthorizedHandler, ApiError, errorMessage } from './api.js';
import {
  icon, esc, avatarHtml, toast, fmtRelative, ROLE_LABELS,
} from './ui.js';
import { renderAuth } from './views/auth.js';
import * as hoy from './views/hoy.js';
import * as calendario from './views/calendario.js';
import * as estadisticas from './views/estadisticas.js';
import * as tareas from './views/tareas.js';
import * as integrantes from './views/integrantes.js';
import * as ajustes from './views/ajustes.js';

const appEl = document.getElementById('app');

const ROUTES = {
  hoy: { label: 'Hoy', icon: 'home', mod: hoy, title: 'Hoy' },
  calendario: { label: 'Calendario', icon: 'calendar', mod: calendario, title: 'Calendario' },
  estadisticas: { label: 'Estadísticas', icon: 'chart', mod: estadisticas, title: 'Estadísticas' },
  tareas: { label: 'Tareas', icon: 'tasks', mod: tareas, title: 'Tareas', admin: true },
  integrantes: { label: 'Integrantes', icon: 'users', mod: integrantes, title: 'Integrantes', admin: true },
  ajustes: { label: 'Ajustes', icon: 'sliders', mod: ajustes, title: 'Ajustes' },
};
const DEFAULT_HASH = '#/hoy';

const state = {
  user: null,
  household: null,
  users: [],
  today: null,
  features: {},
  push_count: 0,
  unread: 0,
};
let currentRoute = null;
let viewEl = null;
let pollTimer = null;
let notifications = [];
let notifPanelOpen = false;

// ---------------------------------------------------------------------------
// Sesión y contexto
// ---------------------------------------------------------------------------
function applySession(data) {
  state.user = data.user;
  state.household = data.household;
  state.users = data.users || [];
  state.today = data.today;
  state.features = data.features || {};
  state.push_count = data.push_count || 0;
  state.unread = data.unread || 0;
  if (appEl.querySelector('.app-shell')) updateShell();
}

const ctx = {
  state,
  get viewEl() { return viewEl; },
  applySession,
  onLoggedIn,
  onLogout,
  refreshSession,
  applyUnread,
};

function isAdmin() {
  return Boolean(state.user && state.user.role === 'admin');
}

function allowedRoutes() {
  return Object.entries(ROUTES).filter(([, r]) => !r.admin || isAdmin());
}

function parseHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '').split('?')[0];
  return raw || 'hoy';
}

function normalizeHash() {
  const name = parseHash();
  if (!ROUTES[name] || (ROUTES[name].admin && !isAdmin())) {
    history.replaceState(null, '', DEFAULT_HASH);
    return 'hoy';
  }
  return name;
}

async function refreshSession() {
  try {
    const data = await get('/auth/me');
    applySession(data);
    return data;
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) {
      toast(errorMessage(err), 'error');
    }
    return null;
  }
}

function onLoggedIn(data) {
  applySession(data);
  const name = normalizeHash();
  renderShell();
  renderRoute(name);
  startPolling();
  const first = (data.users || []).length <= 1;
  setTimeout(() => {
    if (first) toast(`¡Bienvenido/a, ${data.user.name}! Empieza creando integrantes y tareas.`, 'success', 5000);
    else toast(`Hola de nuevo, ${data.user.name}`, '', 2500);
  }, 250);
}

function onLogout() {
  stopPolling();
  state.user = null;
  state.household = null;
  state.users = [];
  state.unread = 0;
  notifications = [];
  currentRoute = null;
  viewEl = null;
  notifPanelOpen = false;
  history.replaceState(null, '', location.pathname + location.search);
  renderAuth(appEl, ctx, 'login');
}

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------
async function boot() {
  setUnauthorizedHandler((detail) => {
    if (!state.user) return;
    stopPolling();
    state.user = null;
    viewEl = null;
    currentRoute = null;
    document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
    toast('Tu sesión ha caducado. Vuelve a entrar.', '', 4000);
    const setupRequired = Boolean(detail && typeof detail === 'object' && detail.setup_required);
    renderAuth(appEl, ctx, setupRequired ? 'setup' : 'login');
  });
  registerServiceWorker();
  window.addEventListener('hashchange', onHashChange);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.user) loadNotifications(false);
  });
  window.addEventListener('focus', () => {
    if (state.user && document.visibilityState === 'visible') loadNotifications(false);
  });
  // Cierre de la campana al pulsar fuera o con Escape (una sola vez)
  document.addEventListener('click', (event) => {
    if (!notifPanelOpen) return;
    const wrap = appEl.querySelector('#notif-wrap');
    if (wrap && !wrap.contains(event.target)) closeNotifications();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && notifPanelOpen) closeNotifications();
  });

  try {
    const data = await get('/auth/me', { silent401: true });
    applySession(data);
    const name = normalizeHash();
    renderShell();
    renderRoute(name);
    startPolling();
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      const detail = err.detail;
      const setupRequired = Boolean(detail && typeof detail === 'object' && detail.setup_required);
      renderAuth(appEl, ctx, setupRequired ? 'setup' : 'login');
      return;
    }
    renderBootError(err);
  }
}

function renderBootError(err) {
  appEl.innerHTML = `
    <div class="auth-wrap">
      <div class="card auth-card center">
        <img class="auth-logo" src="/static/icons/icon-192.png" alt="" style="margin:0 auto">
        <h1 class="auth-title">No se pudo cargar la app</h1>
        <p class="auth-sub">${esc(errorMessage(err))}</p>
        <button type="button" class="btn btn-primary btn-lg btn-block mt-16" id="boot-retry">Reintentar</button>
      </div>
    </div>`;
  appEl.querySelector('#boot-retry').addEventListener('click', () => {
    appEl.innerHTML = '<div class="boot-screen"><div class="spinner"></div><p class="small">Reintentando…</p></div>';
    boot();
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!window.isSecureContext) return; // El service worker solo funciona en HTTPS o localhost
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err) => {
      console.warn('Service worker no registrado:', err);
    });
  });
}

// ---------------------------------------------------------------------------
// Estructura de la aplicación
// ---------------------------------------------------------------------------
function navLinksHtml(routes, { bottom = false } = {}) {
  return routes.map(([key, r]) => {
    const cls = bottom ? 'bottom-link' : 'nav-link';
    return `<a class="${cls}" href="#/${key}" data-route-link="${key}">
      ${icon(r.icon)}<span>${esc(r.label)}</span>
    </a>`;
  }).join('');
}

function renderShell() {
  const me = state.user;
  const householdName = state.household?.name || 'Mi casa';
  const all = allowedRoutes();
  const adminRoutes = all.filter(([, r]) => r.admin);
  const generalRoutes = all.filter(([, r]) => !r.admin);
  // En móvil, los administradores llevan Ajustes en el avatar de la barra superior
  const bottomRoutes = isAdmin()
    ? all.filter(([key]) => key !== 'ajustes')
    : all;

  appEl.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar" aria-label="Navegación principal">
        <a class="brand" href="#/hoy">
          <img class="brand-logo" src="/static/icons/icon-192.png" alt="">
          <span class="grow">
            <span class="brand-name" style="display:block">Faena</span>
            <span class="brand-sub" id="sidebar-household">${esc(householdName)}</span>
          </span>
        </a>
        <nav class="nav">
          ${navLinksHtml(generalRoutes)}
          ${adminRoutes.length ? `<div class="nav-section-title">Administración</div>${navLinksHtml(adminRoutes)}` : ''}
        </nav>
        <div class="sidebar-footer">
          <div class="row" style="gap:4px">
            <a class="user-chip grow" href="#/ajustes" id="sidebar-user" title="Mi perfil y ajustes"></a>
            <button type="button" class="icon-btn plain" data-logout title="Cerrar sesión" aria-label="Cerrar sesión">${icon('logout', 'icon-sm')}</button>
          </div>
        </div>
      </aside>

      <div class="main">
        <header class="topbar">
          <a class="mobile-brand" href="#/hoy" style="text-decoration:none;color:inherit">
            <img src="/static/icons/icon-192.png" alt="">
            <span class="mobile-brand-name">Faena</span>
          </a>
          <div class="topbar-title" id="topbar-title"></div>
          <div class="topbar-actions">
            <div class="notif-wrap" id="notif-wrap">
              <button type="button" class="icon-btn" id="notif-btn" aria-label="Notificaciones" aria-haspopup="true" aria-expanded="false">
                ${icon('bell')}
                <span class="badge-dot hidden" id="notif-badge">0</span>
              </button>
              <div class="notif-panel hidden" id="notif-panel" role="dialog" aria-label="Notificaciones"></div>
            </div>
            <a class="icon-btn plain" href="#/ajustes" id="topbar-profile" aria-label="Ajustes y perfil"></a>
          </div>
        </header>
        <main class="content" id="view" tabindex="-1"></main>
      </div>

      <nav class="bottom-nav" aria-label="Navegación">
        ${navLinksHtml(bottomRoutes, { bottom: true })}
      </nav>
    </div>`;

  viewEl = appEl.querySelector('#view');
  updateShell();

  appEl.querySelectorAll('[data-logout]').forEach((btn) => btn.addEventListener('click', logout));
  appEl.querySelector('#notif-btn').addEventListener('click', (event) => {
    event.stopPropagation();
    toggleNotifications();
  });
}

function updateShell() {
  const me = state.user;
  if (!me) return;
  const householdName = state.household?.name || 'Mi casa';
  const sideName = appEl.querySelector('#sidebar-household');
  if (sideName) sideName.textContent = householdName;
  const sideUser = appEl.querySelector('#sidebar-user');
  if (sideUser) {
    sideUser.innerHTML = `
      ${avatarHtml(me, 'avatar-md')}
      <span class="grow" style="min-width:0">
        <span class="user-chip-name truncate" style="display:block">${esc(me.name)}</span>
        <span class="user-chip-role">${esc(ROLE_LABELS[me.role] || me.role)}</span>
      </span>`;
  }
  const topProfile = appEl.querySelector('#topbar-profile');
  if (topProfile) topProfile.innerHTML = avatarHtml(me, 'avatar-sm');
  updateUnreadBadge();
  // En caso de que el rol haya cambiado (p. ej. otra pestaña), reconstruimos si hace falta
  const adminLinksPresent = Boolean(appEl.querySelector('.sidebar [data-route-link="tareas"]'));
  if (adminLinksPresent !== isAdmin()) {
    const name = currentRoute || 'hoy';
    renderShell();
    renderRoute(ROUTES[name] && (!ROUTES[name].admin || isAdmin()) ? name : 'hoy');
    return;
  }
  highlightNav(currentRoute);
}

function highlightNav(name) {
  appEl.querySelectorAll('[data-route-link]').forEach((link) => {
    link.classList.toggle('active', link.dataset.routeLink === name);
  });
  const route = ROUTES[name];
  const titleEl = appEl.querySelector('#topbar-title');
  if (titleEl && route) titleEl.textContent = route.title;
  document.title = route ? `${route.title} · Faena` : 'Faena';
}

async function logout() {
  try { await post('/auth/logout', {}, { silent401: true }); } catch { /* cerramos igualmente */ }
  onLogout();
}

// ---------------------------------------------------------------------------
// Navegación
// ---------------------------------------------------------------------------
function onHashChange() {
  if (!state.user) return;
  renderRoute(normalizeHash());
}

function freshView() {
  if (!appEl) return null;
  const old = appEl.querySelector('#view');
  if (!old) return null;
  const fresh = document.createElement('main');
  fresh.className = 'content';
  fresh.id = 'view';
  fresh.tabIndex = -1;
  old.replaceWith(fresh);
  viewEl = fresh;
  return fresh;
}

function renderRoute(name) {
  if (!state.user || !viewEl) return;
  const route = ROUTES[name];
  if (!route || (route.admin && !isAdmin())) {
    location.hash = DEFAULT_HASH;
    return;
  }
  currentRoute = name;
  highlightNav(name);
  closeNotifications();
  // Un contenedor nuevo por navegación evita que una carga lenta pise la vista actual
  freshView();
  renderRouteContent(name);
}

async function renderRouteContent(name) {
  const route = ROUTES[name];
  if (!route || !viewEl) return;
  const target = viewEl;
  try {
    await route.mod.render(target, ctx);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return;
    if (target.isConnected) {
      target.innerHTML = `<div class="card card-pad empty"><span class="empty-emoji">⚠️</span>${esc(errorMessage(err))}</div>`;
    }
  }
  if (target.isConnected) window.scrollTo(0, 0);
}

// ---------------------------------------------------------------------------
// Notificaciones (campana)
// ---------------------------------------------------------------------------
function applyUnread(count) {
  state.unread = Math.max(0, Number(count) || 0);
  updateUnreadBadge();
}

function updateUnreadBadge() {
  const badge = appEl.querySelector('#notif-badge');
  if (!badge) return;
  const n = state.unread || 0;
  badge.textContent = n > 99 ? '99+' : String(n);
  badge.classList.toggle('hidden', n <= 0);
  const btn = appEl.querySelector('#notif-btn');
  if (btn) btn.setAttribute('aria-label', n > 0 ? `Notificaciones (${n} sin leer)` : 'Notificaciones');
}

function notifItemHtml(n) {
  return `
    <button type="button" class="notif-item ${n.read ? '' : 'unread'}" data-notif-id="${n.id}" data-notif-url="${esc(n.url || '/#/hoy')}">
      <div class="notif-title">${esc(n.title)}</div>
      <div class="notif-body">${esc(n.body)}</div>
      <div class="notif-time">${esc(fmtRelative(n.created_at))}${n.read ? '' : ' · sin leer'}</div>
    </button>`;
}

function paintNotifications() {
  const panel = appEl.querySelector('#notif-panel');
  if (!panel) return;
  const unread = state.unread || 0;
  let listHtml;
  if (!notifications.length) {
    listHtml = '<div class="empty" style="padding:26px 16px"><span class="empty-emoji">🔔</span>No tienes notificaciones.</div>';
  } else {
    listHtml = notifications.map(notifItemHtml).join('');
  }
  panel.innerHTML = `
    <div class="notif-head">
      <strong>Notificaciones${unread ? ` <span class="pill pill-primary">${unread}</span>` : ''}</strong>
      <button type="button" class="link-btn small" id="notif-read-all" ${unread ? '' : 'disabled style="opacity:.5;cursor:default"'}>Marcar todas leídas</button>
    </div>
    <div class="notif-list">${listHtml}</div>`;

  const readAll = panel.querySelector('#notif-read-all');
  if (readAll) readAll.addEventListener('click', async (event) => {
    event.stopPropagation();
    if (!unread) return;
    try {
      const res = await post('/notifications/read', { all: true });
      notifications = notifications.map((n) => ({ ...n, read: true }));
      applyUnread(res.unread);
      paintNotifications();
    } catch (err) { toast(errorMessage(err), 'error'); }
  });

  panel.querySelectorAll('.notif-item').forEach((item) => {
    item.addEventListener('click', async (event) => {
      event.stopPropagation();
      const id = Number(item.dataset.notifId);
      const url = item.dataset.notifUrl || '/#/hoy';
      const notif = notifications.find((n) => n.id === id);
      if (notif && !notif.read) {
        try {
          const res = await post('/notifications/read', { ids: [id] });
          notif.read = true;
          applyUnread(res.unread);
        } catch { /* aunque falle el marcar, navegamos */ }
      }
      closeNotifications();
      let targetHash = '';
      try {
        const u = new URL(url, location.origin);
        targetHash = u.hash || DEFAULT_HASH;
      } catch { targetHash = DEFAULT_HASH; }
      if (targetHash === location.hash) {
        freshView();
        renderRouteContent(normalizeHash());
      } else {
        location.hash = targetHash;
      }
    });
  });
}

async function loadNotifications(openAfter = false) {
  if (!state.user) return;
  try {
    const data = await get('/notifications');
    notifications = data.notifications || [];
    applyUnread(data.unread);
    if (notifPanelOpen) paintNotifications();
    if (openAfter) openNotifications();
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return;
    if (openAfter) toast(errorMessage(err), 'error');
  }
}

function openNotifications() {
  const panel = appEl.querySelector('#notif-panel');
  const btn = appEl.querySelector('#notif-btn');
  if (!panel) return;
  notifPanelOpen = true;
  panel.classList.remove('hidden');
  if (btn) { btn.setAttribute('aria-expanded', 'true'); btn.querySelector('.icon')?.classList.add('pop'); }
  paintNotifications();
}

function closeNotifications() {
  const panel = appEl.querySelector('#notif-panel');
  const btn = appEl.querySelector('#notif-btn');
  if (!panel) return;
  notifPanelOpen = false;
  panel.classList.add('hidden');
  if (btn) {
    btn.setAttribute('aria-expanded', 'false');
    const iconEl = btn.querySelector('.icon');
    if (iconEl) iconEl.classList.remove('pop');
  }
}

function toggleNotifications() {
  if (notifPanelOpen) {
    closeNotifications();
    return;
  }
  openNotifications();
  loadNotifications(true);
}

function startPolling() {
  stopPolling();
  pollTimer = setInterval(() => {
    if (state.user && document.visibilityState === 'visible') loadNotifications(false);
  }, 45000);
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

// Arrancamos cuando el DOM ya está listo (el script es un módulo, así que lo está)
boot();
