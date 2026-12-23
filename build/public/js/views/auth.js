// Pantallas de login y configuración inicial
import { post, errorMessage } from '../api.js';
import { esc, icon, setButtonLoading } from '../ui.js';

const FALLBACK_ZONES = [
  'Europe/Madrid', 'Atlantic/Canary', 'Europe/London', 'Europe/Paris', 'Europe/Lisbon',
  'America/Mexico_City', 'America/Bogota', 'America/Lima', 'America/Santiago',
  'America/Argentina/Buenos_Aires', 'America/Caracas', 'America/New_York', 'America/Los_Angeles',
  'UTC',
];

export function timezoneOptions(selected) {
  let zones = [];
  try {
    if (typeof Intl.supportedValuesOf === 'function') zones = Intl.supportedValuesOf('timeZone');
  } catch { zones = []; }
  let guess = 'Europe/Madrid';
  try { guess = Intl.DateTimeFormat().resolvedOptions().timeZone || guess; } catch { /* nada */ }
  const seen = new Set();
  const ordered = [];
  for (const z of [guess, selected, ...FALLBACK_ZONES, ...zones]) {
    if (z && !seen.has(z)) { seen.add(z); ordered.push(z); }
  }
  return ordered
    .map((z) => `<option value="${esc(z)}" ${z === selected ? 'selected' : ''}>${esc(z)}</option>`)
    .join('');
}

export function renderAuth(root, ctx, mode = 'login') {
  if (mode === 'setup') {
    let guess = 'Europe/Madrid';
    try { guess = Intl.DateTimeFormat().resolvedOptions().timeZone || guess; } catch { /* nada */ }
    root.innerHTML = `
      <div class="auth-wrap">
        <div class="card auth-card">
          <img class="auth-logo" src="/static/icons/icon-192.png" alt="">
          <h1 class="auth-title">Configura tu casa</h1>
          <p class="auth-sub">Crea la cuenta de administrador. Después podrás añadir al resto de integrantes, tareas y rotaciones.</p>
          <form id="setup-form" class="auth-form stack" novalidate>
            <div class="field">
              <label class="field-label" for="setup-household">Nombre de la casa</label>
              <input class="input" id="setup-household" name="household_name" maxlength="60" required placeholder="Ej.: Casa de los García" autocomplete="organization" autofocus>
            </div>
            <div class="form-row">
              <div class="field">
                <label class="field-label" for="setup-name">Tu nombre</label>
                <input class="input" id="setup-name" name="name" maxlength="40" required placeholder="Ej.: Diego" autocomplete="name">
              </div>
              <div class="field">
                <label class="field-label" for="setup-username">Usuario</label>
                <input class="input" id="setup-username" name="username" maxlength="32" required placeholder="diego" autocomplete="username" autocapitalize="none" spellcheck="false">
              </div>
            </div>
            <div class="field">
              <label class="field-label" for="setup-password">Contraseña</label>
              <input class="input" id="setup-password" name="password" type="password" minlength="8" required placeholder="Mínimo 8 caracteres" autocomplete="new-password">
              <span class="field-hint">Guárdala bien: podrás cambiarla cuando quieras desde Ajustes.</span>
            </div>
            <div class="form-row">
              <div class="field">
                <label class="field-label" for="setup-timezone">Zona horaria</label>
                <select class="select" id="setup-timezone" name="timezone">${timezoneOptions(guess)}</select>
              </div>
              <div class="field">
                <label class="field-label" for="setup-week">La semana empieza en</label>
                <select class="select" id="setup-week" name="week_start">
                  <option value="0" selected>Lunes</option>
                  <option value="6">Domingo</option>
                </select>
              </div>
            </div>
            <p class="field-error hidden" id="setup-error"></p>
            <button class="btn btn-primary btn-lg btn-block" type="submit">Crear mi casa</button>
          </form>
          <p class="auth-foot">Los horarios de los recordatorios y el calendario usarán esta zona horaria.</p>
        </div>
      </div>`;

    const form = root.querySelector('#setup-form');
    const errorEl = root.querySelector('#setup-error');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      errorEl.classList.add('hidden');
      const btn = form.querySelector('button[type="submit"]');
      const fd = new FormData(form);
      const payload = {
        household_name: fd.get('household_name'),
        name: fd.get('name'),
        username: fd.get('username'),
        password: fd.get('password'),
        timezone: fd.get('timezone'),
        week_start: Number(fd.get('week_start')),
        color: '#4f46e5',
        emoji: '🏠',
      };
      setButtonLoading(btn, true, 'Creando…');
      try {
        const data = await post('/auth/setup', payload, { silent401: true });
        ctx.onLoggedIn(data);
      } catch (err) {
        errorEl.textContent = errorMessage(err);
        errorEl.classList.remove('hidden');
        setButtonLoading(btn, false);
      }
    });
    return;
  }

  // Login
  root.innerHTML = `
    <div class="auth-wrap">
      <div class="card auth-card">
        <img class="auth-logo" src="/static/icons/icon-192.png" alt="">
        <h1 class="auth-title">Faena</h1>
        <p class="auth-sub">Las tareas de casa, repartidas y al día.</p>
        <form id="login-form" class="auth-form stack" novalidate>
          <div class="field">
            <label class="field-label" for="login-username">Usuario</label>
            <input class="input" id="login-username" name="username" required autocomplete="username" autocapitalize="none" spellcheck="false" autofocus>
          </div>
          <div class="field">
            <label class="field-label" for="login-password">Contraseña</label>
            <input class="input" id="login-password" name="password" type="password" required autocomplete="current-password">
          </div>
          <p class="field-error hidden" id="login-error"></p>
          <button class="btn btn-primary btn-lg btn-block" type="submit">Entrar</button>
        </form>
        <p class="auth-foot">${icon('info', 'icon-sm')} ¿No recuerdas la contraseña? Pide a un administrador que te la restablezca.</p>
      </div>
    </div>`;

  const form = root.querySelector('#login-form');
  const errorEl = root.querySelector('#login-error');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorEl.classList.add('hidden');
    const btn = form.querySelector('button[type="submit"]');
    const fd = new FormData(form);
    setButtonLoading(btn, true, 'Entrando…');
    try {
      const data = await post('/auth/login', {
        username: fd.get('username') || '',
        password: fd.get('password') || '',
      }, { silent401: true });
      ctx.onLoggedIn(data);
    } catch (err) {
      errorEl.textContent = errorMessage(err);
      errorEl.classList.remove('hidden');
      setButtonLoading(btn, false);
    }
  });
}
