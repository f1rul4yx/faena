// Vista de ajustes: perfil, notificaciones, contraseña y configuración de la casa
import { get, post, patch, errorMessage } from '../api.js';
import {
  icon, esc, avatarHtml, toast, safeColor, fmtTime,
  COLORS, MEMBER_EMOJIS, ROLE_LABELS,
} from '../ui.js';
import {
  pushSupported, isIOS, isStandalone, getPushSubscription, enablePush, disablePush,
} from '../push.js';
import { timezoneOptions } from './auth.js';

let renderedColor = null;

function colorDots(selected) {
  return COLORS.map((c) =>
    `<button type="button" class="color-dot ${c === selected ? 'active' : ''}" data-profile-color="${c}" style="--dot-color:${c}" aria-label="Color ${c}"></button>`).join('');
}

function emojiSuggest(selected) {
  return MEMBER_EMOJIS.map((em) =>
    `<button type="button" class="${em === selected ? 'active' : ''}" data-profile-emoji="${em}">${em}</button>`).join('');
}

function buildHtml(ctx, subscribedHere) {
  const me = ctx.state.user;
  const household = ctx.state.household;
  const features = ctx.state.features || {};
  const isAdmin = me.role === 'admin';
  const pushCount = ctx.state.push_count || 0;
  const pushSupportedNow = pushSupported();
  const iosNeedsInstall = isIOS() && !isStandalone();
  const color = renderedColor || safeColor(me.color);
  const isSecure = window.isSecureContext;
  const zone = household.timezone || 'Europe/Madrid';

  let pushHint = '';
  if (!pushSupportedNow) {
    pushHint = 'Este navegador no permite notificaciones Web Push. Puedes usar ntfy como alternativa.';
  } else if (!isSecure) {
    pushHint = 'Las notificaciones Web Push necesitan HTTPS (o localhost). Si estás entrando por una IP local sin HTTPS, usa ntfy.';
  } else if (iosNeedsInstall) {
    pushHint = 'En iPhone/iPad: pulsa Compartir → «Añadir a pantalla de inicio», abre la app desde ese icono y activa aquí las notificaciones.';
  } else if (pushCount > 0) {
    pushHint = `Notificaciones push activas en ${pushCount} dispositivo${pushCount === 1 ? '' : 's'} de tu cuenta.`;
  } else {
    pushHint = 'Activa las notificaciones para recibir los recordatorios de tus tareas en este dispositivo.';
  }

  let maybeButton;
  if (!pushSupportedNow || !isSecure || iosNeedsInstall) {
    maybeButton = '';
  } else if (subscribedHere) {
    maybeButton = `<button type="button" class="btn btn-ghost btn-sm" id="push-disable">${icon('bell', 'icon-sm')} Desactivar en este dispositivo</button>`;
  } else {
    maybeButton = `<button type="button" class="btn btn-primary btn-sm" id="push-enable">${icon('bell', 'icon-sm')} Activar en este dispositivo</button>`;
  }

  return `
    <div class="page-head">
      <div>
        <h1 class="page-title">Ajustes</h1>
        <p class="page-sub">Tu perfil, las notificaciones y la configuración de la casa.</p>
      </div>
    </div>
    <div class="stack" style="gap:18px">

      <div class="card card-pad">
        <div class="section-title">${icon('users', 'icon-sm')} Mi perfil</div>
        <p class="section-sub">Así te ven los demás en el calendario y las estadísticas.</p>
        <form id="profile-form" class="form-grid mt-16" novalidate>
          <div class="row wrap" style="gap:14px">
            <span id="profile-avatar">${avatarHtml({ name: me.name, color, emoji: me.emoji }, 'avatar-xl')}</span>
            <div class="field grow" style="min-width:200px">
              <label class="field-label" for="pf-name">Nombre</label>
              <input class="input" id="pf-name" name="name" maxlength="40" required value="${esc(me.name)}" autocomplete="name">
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <span class="field-label">Color</span>
              <div class="color-picker" style="padding-top:3px" id="profile-colors">${colorDots(color)}</div>
            </div>
            <div class="field">
              <label class="field-label" for="pf-emoji">Emoji <span class="muted" style="font-weight:400">(opcional)</span></label>
              <div class="emoji-field">
                <input class="input" id="pf-emoji" name="emoji" maxlength="8" value="${esc(me.emoji || '')}" placeholder="🙂">
                <div class="emoji-suggest" id="profile-emojis">${emojiSuggest(me.emoji || '')}</div>
              </div>
            </div>
          </div>
          ${features.ntfy_enabled ? `
          <div class="field">
            <label class="field-label" for="pf-ntfy">Tu tema de ntfy <span class="muted" style="font-weight:400">(opcional)</span></label>
            <input class="input" id="pf-ntfy" name="ntfy_topic" maxlength="64" value="${esc(me.ntfy_topic || '')}" placeholder="ej.: ana-casa-7x2" autocapitalize="none" spellcheck="false">
            <span class="field-hint">Suscríbete a ese tema en la app de ntfy (servidor configurado por el administrador) y recibirás ahí los avisos. Usa un nombre difícil de adivinar.</span>
          </div>` : ''}
          <p class="field-error hidden" id="profile-error"></p>
          <div><button type="submit" class="btn btn-primary" id="profile-save">Guardar perfil</button></div>
        </form>
      </div>

      <div class="card card-pad">
        <div class="section-title">${icon('bell', 'icon-sm')} Notificaciones</div>
        <p class="section-sub">Recordatorios de tareas, segundo aviso y resumen diario para administradores y perfiles de solo lectura.</p>
        <div class="mt-16">
          <div class="feature-row">
            <span class="feature-icon">${icon('bell')}</span>
            <div class="grow">
              <div class="strong">Avisos en este dispositivo (Web Push)</div>
              <div class="field-hint mt-8" style="margin-top:2px">${esc(pushHint)}</div>
            </div>
            <div class="row wrap">${maybeButton}
              <button type="button" class="btn btn-ghost btn-sm" id="notif-test">${icon('send', 'icon-sm')} Probar notificación</button>
            </div>
          </div>
          <div class="feature-row">
            <span class="feature-icon">${icon('send')}</span>
            <div class="grow">
              <div class="strong">ntfy</div>
              <div class="field-hint" style="margin-top:2px">${features.ntfy_enabled
                ? `Disponible en este servidor${me.ntfy_topic ? ` · tu tema: <code>${esc(me.ntfy_topic)}</code>` : ' · configura tu tema en «Mi perfil»'}`
                : 'No configurado en el servidor. El administrador puede activarlo definiendo NTFY_SERVER.'}</div>
            </div>
          </div>
          <div class="feature-row">
            <span class="feature-icon">${icon('info')}</span>
            <div class="grow">
              <div class="strong">Bandeja de la app</div>
              <div class="field-hint" style="margin-top:2px">Todas las notificaciones quedan guardadas en la campana 🔔 de la barra superior.</div>
            </div>
          </div>
        </div>
      </div>

      ${isAdmin ? `
      <div class="card card-pad">
        <div class="section-title">${icon('house', 'icon-sm')} Casa</div>
        <p class="section-sub">Solo visible para administradores.</p>
        <form id="house-form" class="form-grid mt-16" novalidate>
          <div class="field">
            <label class="field-label" for="hf-name">Nombre de la casa</label>
            <input class="input" id="hf-name" name="household_name" maxlength="60" required value="${esc(household.name)}">
          </div>
          <div class="form-row">
            <div class="field">
              <label class="field-label" for="hf-tz">Zona horaria</label>
              <select class="select" id="hf-tz" name="timezone">${timezoneOptions(zone)}</select>
              <span class="field-hint">Se usa para los recordatorios, el resumen diario y para saber qué día es «hoy».</span>
            </div>
            <div class="field">
              <label class="field-label" for="hf-week">La semana empieza en</label>
              <select class="select" id="hf-week" name="week_start">
                <option value="0" ${Number(household.week_start) === 0 ? 'selected' : ''}>Lunes</option>
                <option value="6" ${Number(household.week_start) === 6 ? 'selected' : ''}>Domingo</option>
              </select>
              <span class="field-hint">Afecta al calendario y a las estadísticas semanales.</span>
            </div>
          </div>
          <div class="field">
            <label class="field-label" for="hf-summary">Resumen diario por la noche <span class="muted" style="font-weight:400">(opcional)</span></label>
            <input class="input" id="hf-summary" name="daily_summary_time" type="time" value="${esc(household.daily_summary_time || '')}" style="max-width:170px">
            <span class="field-hint">A esa hora se envía a administradores y perfiles de solo lectura un resumen con lo hecho, lo pendiente y lo atrasado del día. Déjalo vacío para desactivarlo.</span>
          </div>
          <p class="field-error hidden" id="house-error"></p>
          <div><button type="submit" class="btn btn-primary" id="house-save">Guardar ajustes de la casa</button></div>
        </form>
      </div>` : ''}

      <div class="card card-pad">
        <div class="section-title">${icon('key', 'icon-sm')} Cambiar contraseña</div>
        <form id="password-form" class="form-grid mt-16" novalidate>
          <div class="field">
            <label class="field-label" for="pw-current">Contraseña actual</label>
            <input class="input" id="pw-current" name="current_password" type="password" required autocomplete="current-password">
          </div>
          <div class="form-row">
            <div class="field">
              <label class="field-label" for="pw-new">Nueva contraseña</label>
              <input class="input" id="pw-new" name="new_password" type="password" minlength="8" required autocomplete="new-password" placeholder="Mínimo 8 caracteres">
            </div>
            <div class="field">
              <label class="field-label" for="pw-repeat">Repite la nueva contraseña</label>
              <input class="input" id="pw-repeat" name="repeat_password" type="password" minlength="8" required autocomplete="new-password">
            </div>
          </div>
          <p class="field-error hidden" id="pw-error"></p>
          <div><button type="submit" class="btn btn-primary" id="pw-save">Cambiar contraseña</button></div>
        </form>
      </div>

      <div class="card card-pad">
        <div class="row-between wrap">
          <div>
            <div class="strong">Sesión</div>
            <div class="field-hint">Has iniciado sesión como <b>${esc(me.name)}</b> (@${esc(me.username)}) · ${esc(ROLE_LABELS[me.role] || me.role)}</div>
          </div>
          <button type="button" class="btn btn-ghost" id="logout-btn">${icon('logout', 'icon-sm')} Cerrar sesión</button>
        </div>
      </div>
    </div>`;
}

function bind(viewEl, ctx) {
  const me = ctx.state.user;
  const features = ctx.state.features || {};

  // --- Perfil ---
  const profileForm = viewEl.querySelector('#profile-form');
  if (profileForm) {
    const nameInput = viewEl.querySelector('#pf-name');
    const emojiInput = viewEl.querySelector('#pf-emoji');
    const errorEl = viewEl.querySelector('#profile-error');
    const updatePreviewAvatar = () => {
      viewEl.querySelector('#profile-avatar').innerHTML = avatarHtml({
        name: nameInput.value || me.name, color: renderedColor || safeColor(me.color), emoji: emojiInput.value,
      }, 'avatar-xl');
    };
    viewEl.querySelector('#profile-colors').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-profile-color]');
      if (!btn) return;
      renderedColor = btn.dataset.profileColor;
      viewEl.querySelectorAll('#profile-colors [data-profile-color]').forEach((b) => b.classList.toggle('active', b === btn));
      updatePreviewAvatar();
    });
    viewEl.querySelector('#profile-emojis').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-profile-emoji]');
      if (!btn) return;
      emojiInput.value = btn.dataset.profileEmoji;
      viewEl.querySelectorAll('#profile-emojis [data-profile-emoji]').forEach((b) => b.classList.toggle('active', b === btn));
      updatePreviewAvatar();
    });
    emojiInput.addEventListener('input', () => {
      const val = emojiInput.value.trim();
      viewEl.querySelectorAll('#profile-emojis [data-profile-emoji]').forEach((b) => b.classList.toggle('active', b.dataset.profileEmoji === val));
      updatePreviewAvatar();
    });
    nameInput.addEventListener('input', updatePreviewAvatar);
    profileForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      errorEl.classList.add('hidden');
      const btn = viewEl.querySelector('#profile-save');
      const name = nameInput.value.trim();
      if (!name) { errorEl.textContent = 'El nombre no puede estar vacío.'; errorEl.classList.remove('hidden'); return; }
      const payload = {
        name,
        color: renderedColor || safeColor(me.color),
        emoji: emojiInput.value.trim(),
      };
      if (features.ntfy_enabled) {
        const ntfyInput = viewEl.querySelector('#pf-ntfy');
        payload.ntfy_topic = ntfyInput ? ntfyInput.value.trim() : '';
      }
      btn.disabled = true;
      try {
        const data = await patch('/auth/me', payload);
        renderedColor = null;
        ctx.applySession(data);
        toast('Perfil guardado', 'success');
        await render(viewEl, ctx);
      } catch (err) {
        errorEl.textContent = errorMessage(err);
        errorEl.classList.remove('hidden');
        btn.disabled = false;
      }
    });
  }

  // --- Notificaciones ---
  const enableBtn = viewEl.querySelector('#push-enable');
  if (enableBtn) {
    enableBtn.addEventListener('click', async () => {
      enableBtn.disabled = true;
      const ok = await enablePush(ctx);
      if (ok) await render(viewEl, ctx); else enableBtn.disabled = false;
    });
  }
  const disableBtn = viewEl.querySelector('#push-disable');
  if (disableBtn) {
    disableBtn.addEventListener('click', async () => {
      disableBtn.disabled = true;
      const ok = await disablePush(ctx);
      if (ok || !(await getPushSubscription())) await render(viewEl, ctx); else disableBtn.disabled = false;
    });
  }
  const testBtn = viewEl.querySelector('#notif-test');
  if (testBtn) {
    testBtn.addEventListener('click', async () => {
      testBtn.disabled = true;
      try {
        const res = await post('/notifications/test', {});
        const push = res.push || [];
        const pushOk = push.filter((x) => x.ok).length;
        const parts = [];
        if (push.length) parts.push(`Web Push: ${pushOk}/${push.length} dispositivo${push.length === 1 ? '' : 's'}`);
        if (res.ntfy_configured) {
          if (res.ntfy) parts.push(`ntfy: ${res.ntfy.ok ? 'enviado' : 'error'}`);
          else parts.push('ntfy: falta tu tema en el perfil');
        }
        const anyExternal = push.length > 0 || Boolean(res.ntfy && res.ntfy.ok);
        if (!parts.length) {
          toast('Prueba creada solo en la bandeja de la app: activa Web Push o configura ntfy para recibirla fuera.', '', 5500);
        } else {
          const okAny = pushOk > 0 || Boolean(res.ntfy && res.ntfy.ok);
          toast(`Prueba enviada · ${parts.join(' · ')}`, okAny ? 'success' : 'error', 5000);
        }
        void anyExternal;
        await ctx.refreshSession();
      } catch (err) {
        toast(errorMessage(err), 'error', 5000);
      } finally {
        testBtn.disabled = false;
      }
    });
  }

  // --- Casa (admin) ---
  const houseForm = viewEl.querySelector('#house-form');
  if (houseForm) {
    const errorEl = viewEl.querySelector('#house-error');
    houseForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      errorEl.classList.add('hidden');
      const btn = viewEl.querySelector('#house-save');
      const fd = new FormData(houseForm);
      const payload = {
        household_name: String(fd.get('household_name') || '').trim(),
        timezone: String(fd.get('timezone') || ''),
        week_start: Number(fd.get('week_start') || 0),
        daily_summary_time: String(fd.get('daily_summary_time') || '') || null,
      };
      if (!payload.household_name) { errorEl.textContent = 'El nombre de la casa no puede estar vacío.'; errorEl.classList.remove('hidden'); return; }
      btn.disabled = true;
      try {
        const data = await patch('/settings', payload);
        ctx.applySession(data);
        toast('Ajustes de la casa guardados', 'success');
        await render(viewEl, ctx);
      } catch (err) {
        errorEl.textContent = errorMessage(err);
        errorEl.classList.remove('hidden');
        btn.disabled = false;
      }
    });
  }

  // --- Contraseña ---
  const passwordForm = viewEl.querySelector('#password-form');
  if (passwordForm) {
    const errorEl = viewEl.querySelector('#pw-error');
    passwordForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      errorEl.classList.add('hidden');
      const fd = new FormData(passwordForm);
      const current = String(fd.get('current_password') || '');
      const next = String(fd.get('new_password') || '');
      const repeat = String(fd.get('repeat_password') || '');
      const fail = (msg) => { errorEl.textContent = msg; errorEl.classList.remove('hidden'); };
      if (!current) return fail('Escribe tu contraseña actual.');
      if (next.length < 8) return fail('La nueva contraseña debe tener al menos 8 caracteres.');
      if (next !== repeat) return fail('Las dos contraseñas nuevas no coinciden.');
      const btn = viewEl.querySelector('#pw-save');
      btn.disabled = true;
      try {
        await post('/auth/password', { current_password: current, new_password: next });
        passwordForm.reset();
        toast('Contraseña cambiada. Se han cerrado tus otras sesiones.', 'success', 4500);
      } catch (err) {
        fail(errorMessage(err));
      } finally {
        btn.disabled = false;
      }
    });
  }

  // --- Cerrar sesión ---
  const logoutBtn = viewEl.querySelector('#logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      logoutBtn.disabled = true;
      try { await post('/auth/logout', {}, { silent401: true }); } catch { /* seguimos */ }
      ctx.onLogout();
    });
  }
}

export async function render(viewEl, ctx) {
  renderedColor = null;
  viewEl.innerHTML = '<div class="loading-inline"><span class="spinner"></span> Cargando ajustes…</div>';
  let subscribedHere = false;
  try {
    subscribedHere = Boolean(await getPushSubscription());
  } catch { subscribedHere = false; }
  if (!viewEl.isConnected) return;
  viewEl.innerHTML = buildHtml(ctx, subscribedHere);
  bind(viewEl, ctx);
}

// Evita avisos de importaciones usadas solo en plantillas o utilidades futuras
void [get, fmtTime, icon];
