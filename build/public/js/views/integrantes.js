// Vista de integrantes (administradores): crear, editar, activar/desactivar
import { get, post, patch, errorMessage } from '../api.js';
import {
  icon, esc, avatarHtml, toast, openModal, confirmDialog, setButtonLoading,
  COLORS, MEMBER_EMOJIS, ROLE_LABELS, ROLE_DESCRIPTIONS, safeColor,
} from '../ui.js';

let cache = [];

function rolePill(role) {
  const cls = role === 'admin' ? 'pill-primary' : (role === 'member' ? 'pill-success' : 'pill-muted');
  return `<span class="pill ${cls}">${esc(ROLE_LABELS[role] || role)}</span>`;
}

function paint(viewEl, ctx) {
  const me = ctx.state.user;
  let html = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Integrantes</h1>
        <p class="page-sub">Quién participa en las tareas de casa y qué puede hacer cada uno.</p>
      </div>
      <button type="button" class="btn btn-primary" data-new-user>${icon('plus')} Nuevo integrante</button>
    </div>
    <div class="people-grid">
      ${cache.map((u) => {
        const isSelf = u.id === me.id;
        return `
          <div class="card person-card ${u.active ? '' : 'inactive'}">
            <div class="person-head">
              ${avatarHtml(u, 'avatar-lg')}
              <div class="grow">
                <div class="person-name">${esc(u.name)}${isSelf ? ' <span class="muted small" style="font-weight:400">(tú)</span>' : ''}</div>
                <div class="person-user">@${esc(u.username)}</div>
              </div>
              ${rolePill(u.role)}
            </div>
            <div class="pill-row">
              ${u.active ? '' : '<span class="pill pill-muted">Desactivado</span>'}
              ${u.role === 'viewer' ? '<span class="pill">Solo ve el progreso</span>' : ''}
              ${u.role === 'admin' ? '<span class="pill pill-primary">Gestiona la app</span>' : ''}
            </div>
            <div class="person-actions">
              <button type="button" class="btn btn-ghost btn-sm" data-edit-user="${u.id}">${icon('edit', 'icon-sm')} Editar</button>
              ${isSelf ? '' : (u.active
                ? `<button type="button" class="btn btn-ghost btn-sm" data-set-active="${u.id}" data-active="0">${icon('ban', 'icon-sm')} Desactivar</button>`
                : `<button type="button" class="btn btn-soft btn-sm" data-set-active="${u.id}" data-active="1">${icon('refresh', 'icon-sm')} Reactivar</button>`)}
            </div>
          </div>`;
      }).join('')}
    </div>
    <div class="card card-pad mt-24">
      <div class="section-title">${icon('info', 'icon-sm')} Roles y permisos</div>
      <div class="role-help mt-8">
        <div><b>Administrador:</b> ${esc(ROLE_DESCRIPTIONS.admin)}</div>
        <div><b>Integrante:</b> ${esc(ROLE_DESCRIPTIONS.member)}</div>
        <div><b>Solo lectura:</b> ${esc(ROLE_DESCRIPTIONS.viewer)}</div>
      </div>
    </div>`;
  viewEl.innerHTML = html;
}

function openUserForm(user, ctx, onSaved) {
  const isEdit = Boolean(user);
  const isSelf = isEdit && user.id === ctx.state.user.id;
  const me = ctx.state.user;
  let color = user ? safeColor(user.color) : COLORS[cache.length % COLORS.length];
  let emoji = user ? (user.emoji || '') : '';
  let role = user ? user.role : 'member';

  const emojiSuggest = MEMBER_EMOJIS.map((em) => `<button type="button" data-user-emoji="${em}">${em}</button>`).join('');
  const colorDots = COLORS.map((c) => `<button type="button" class="color-dot" data-user-color="${c}" style="--dot-color:${c}" aria-label="Color ${c}"></button>`).join('');
  const roleOptions = ['member', 'admin', 'viewer'].map((r) =>
    `<option value="${r}" ${r === role ? 'selected' : ''}>${esc(ROLE_LABELS[r])}</option>`).join('');

  const modal = openModal({
    title: isEdit ? 'Editar integrante' : 'Nuevo integrante',
    body: `
      <form id="user-form" class="form-grid" novalidate>
        <div class="field">
          <label class="field-label" for="uf-name">Nombre</label>
          <input class="input" id="uf-name" name="name" maxlength="40" required value="${esc(user ? user.name : '')}" placeholder="Ej.: Ana" autocomplete="off">
        </div>
        <div class="form-row">
          <div class="field">
            <label class="field-label" for="uf-username">Usuario</label>
            <input class="input" id="uf-username" name="username" maxlength="32" required value="${esc(user ? user.username : '')}" placeholder="ana" autocomplete="off" autocapitalize="none" spellcheck="false">
          </div>
          <div class="field">
            <label class="field-label" for="uf-password">${isEdit ? 'Nueva contraseña (opcional)' : 'Contraseña'}</label>
            <input class="input" id="uf-password" name="password" type="password" minlength="8" ${isEdit ? '' : 'required'} placeholder="${isEdit ? 'Dejar vacío para no cambiarla' : 'Mínimo 8 caracteres'}" autocomplete="new-password">
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="uf-role">Rol</label>
          <select class="select" id="uf-role" name="role" ${isSelf ? 'disabled' : ''}>${roleOptions}</select>
          <span class="field-hint" id="uf-role-desc"></span>
          <span class="field-hint hidden" id="uf-role-warn" style="color:var(--warn)"></span>
        </div>
        <div class="form-row">
          <div class="field">
            <span class="field-label">Color</span>
            <div class="color-picker" style="padding-top:3px">${colorDots}</div>
          </div>
          <div class="field">
            <label class="field-label" for="uf-emoji">Emoji <span class="muted" style="font-weight:400">(opcional)</span></label>
            <div class="emoji-field">
              <input class="input" id="uf-emoji" name="emoji" maxlength="8" value="${esc(emoji)}" placeholder="🙂">
              <div class="emoji-suggest">${emojiSuggest}</div>
            </div>
          </div>
        </div>
        <p class="field-hint">El usuario sirve para iniciar sesión: minúsculas, números, punto, guion o guion bajo (2–32 caracteres).</p>
        <p class="field-error hidden" id="user-form-error"></p>
      </form>`,
    foot: `<button type="button" class="btn btn-ghost" data-modal-close>Cancelar</button>
           <button type="button" class="btn btn-primary" id="user-save">${isEdit ? 'Guardar cambios' : 'Crear integrante'}</button>`,
  });

  const form = modal.$('#user-form');
  const errorEl = modal.$('#user-form-error');
  const saveBtn = modal.$('#user-save');
  const roleSelect = modal.$('#uf-role');
  const emojiInput = modal.$('#uf-emoji');

  function refreshRoleHelp() {
    role = roleSelect.value;
    const desc = modal.$('#uf-role-desc');
    const warn = modal.$('#uf-role-warn');
    if (isSelf) {
      desc.textContent = 'No puedes cambiar tu propio rol. Pídeselo a otro administrador.';
    } else {
      desc.textContent = ROLE_DESCRIPTIONS[role] || '';
    }
    const willRemoveTasks = isEdit && user.active && role === 'viewer' && user.role !== 'viewer';
    warn.classList.toggle('hidden', !willRemoveTasks);
    warn.textContent = willRemoveTasks ? 'Al pasar a Solo lectura se quitará a esta persona de sus tareas activas (las que queden sin integrantes se archivarán).' : '';
  }

  function refreshChoices() {
    modal.$$('[data-user-color]').forEach((b) => b.classList.toggle('active', b.dataset.userColor === color));
    modal.$$('[data-user-emoji]').forEach((b) => b.classList.toggle('active', b.dataset.userEmoji === emojiInput.value.trim()));
  }

  modal.el.addEventListener('click', (event) => {
    const cBtn = event.target.closest('[data-user-color]');
    if (cBtn) { color = cBtn.dataset.userColor; refreshChoices(); return; }
    const eBtn = event.target.closest('[data-user-emoji]');
    if (eBtn) { emojiInput.value = eBtn.dataset.userEmoji; refreshChoices(); }
  });
  emojiInput.addEventListener('input', refreshChoices);
  roleSelect.addEventListener('change', refreshRoleHelp);

  function showError(msg) {
    errorEl.textContent = msg;
    errorEl.classList.toggle('hidden', !msg);
  }

  async function save() {
    showError('');
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    const username = String(fd.get('username') || '').trim().toLowerCase();
    const password = String(fd.get('password') || '');
    if (!name) { showError('Escribe un nombre.'); return; }
    if (!/^[a-z0-9_.-]{2,32}$/.test(username)) {
      showError('El usuario debe tener entre 2 y 32 caracteres: letras minúsculas, números, punto, guion o guion bajo.');
      modal.$('#uf-username').focus();
      return;
    }
    if (!isEdit && password.length < 8) { showError('La contraseña debe tener al menos 8 caracteres.'); modal.$('#uf-password').focus(); return; }
    if (isEdit && password && password.length < 8) { showError('La nueva contraseña debe tener al menos 8 caracteres.'); modal.$('#uf-password').focus(); return; }

    const payload = { name, username, role, color, emoji: emojiInput.value.trim() };
    if (password) payload.password = password;
    setButtonLoading(saveBtn, true, isEdit ? 'Guardando…' : 'Creando…');
    try {
      let res;
      if (isEdit) {
        res = await patch(`/users/${user.id}`, payload);
        const archived = res.archived_tasks || [];
        let msg = 'Integrante actualizado';
        if (archived.length) msg += ` · Tareas archivadas: ${archived.join(', ')}`;
        toast(msg, 'success', archived.length ? 6000 : 3200);
      } else {
        await post('/users', payload);
        toast('Integrante creado', 'success');
      }
      modal.close();
      if (isSelf || user.id === me.id) await ctx.refreshSession();
      await onSaved();
    } catch (err) {
      showError(errorMessage(err));
      setButtonLoading(saveBtn, false);
    }
  }

  saveBtn.addEventListener('click', save);
  form.addEventListener('submit', (event) => { event.preventDefault(); save(); });
  form.addEventListener('input', () => showError(''));

  refreshRoleHelp();
  refreshChoices();
}

async function reload(viewEl, ctx) {
  const data = await get('/users');
  if (!viewEl.isConnected) return;
  cache = data.users || [];
  // Mantener sincronizados los datos de integrantes que usan otras vistas
  if (ctx.state) {
    ctx.state.users = cache.map((u) => ({
      id: u.id, name: u.name, role: u.role, color: u.color, emoji: u.emoji, active: u.active,
    }));
  }
  paint(viewEl, ctx);
}

function bindOnce(viewEl, ctx) {
  if (viewEl.dataset.usersBound === '1') return;
  viewEl.dataset.usersBound = '1';
  viewEl.addEventListener('click', async (event) => {
    if (event.target.closest('[data-new-user]')) {
      openUserForm(null, ctx, () => reload(viewEl, ctx));
      return;
    }
    const editBtn = event.target.closest('[data-edit-user]');
    if (editBtn) {
      const user = cache.find((u) => u.id === Number(editBtn.dataset.editUser));
      if (user) openUserForm(user, ctx, () => reload(viewEl, ctx));
      return;
    }
    const activeBtn = event.target.closest('[data-set-active]');
    if (activeBtn) {
      const user = cache.find((u) => u.id === Number(activeBtn.dataset.setActive));
      if (!user) return;
      const activate = activeBtn.dataset.active === '1';
      if (!activate) {
        const ok = await confirmDialog({
          title: 'Desactivar integrante',
          message: `¿Desactivar a <b>${esc(user.name)}</b>? Se cerrarán sus sesiones y se quitará de sus tareas activas (las que se queden sin integrantes se archivarán). Su historial se conserva y puedes reactivarlo cuando quieras.`,
          confirmText: 'Desactivar',
          danger: true,
        });
        if (!ok) return;
      }
      activeBtn.disabled = true;
      try {
        const res = await patch(`/users/${user.id}`, { active: activate });
        if (activate) {
          toast('Integrante reactivado. Asígnale tareas de nuevo desde Tareas.', 'success', 4500);
        } else {
          const archived = res.archived_tasks || [];
          toast(archived.length ? `Integrante desactivado · Tareas archivadas: ${archived.join(', ')}` : 'Integrante desactivado', '', archived.length ? 6000 : 3200);
        }
        await reload(viewEl, ctx);
      } catch (err) {
        toast(errorMessage(err), 'error');
        activeBtn.disabled = false;
      }
    }
  });
}

export async function render(viewEl, ctx) {
  bindOnce(viewEl, ctx);
  viewEl.innerHTML = '<div class="loading-inline"><span class="spinner"></span> Cargando integrantes…</div>';
  try {
    await reload(viewEl, ctx);
  } catch (err) {
    viewEl.innerHTML = `<div class="card card-pad empty">${esc(errorMessage(err))}</div>`;
  }
}
