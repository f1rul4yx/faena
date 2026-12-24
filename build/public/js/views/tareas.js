// Vista de tareas (administradores): listado, creación/edición, archivo y vista previa de rotación
import { get, post, put, del, errorMessage } from '../api.js';
import {
  icon, esc, avatarHtml, toast, openModal, confirmDialog, setButtonLoading,
  COLORS, TASK_EMOJIS, WEEKDAYS, safeColor, hexToRgba, relDayLabel, isoWeekday, fmtTime,
} from '../ui.js';
import { findUser, scheduleText, rotationText, reminderText } from '../components.js';

let cache = [];

function taskCardHtml(task, ctx, archived = false) {
  const today = ctx.state.today;
  const users = ctx.state.users || [];
  const color = safeColor(task.color);
  const pills = [
    `<span class="pill pill-primary">${esc(scheduleText(task))}</span>`,
    `<span class="pill">+${task.points} pts</span>`,
  ];
  const rem = reminderText(task);
  if (rem) pills.push(`<span class="pill">⏰ ${esc(rem)}</span>`);

  let previewHtml = '';
  if (!archived) {
    const items = task.preview || [];
    previewHtml = items.length
      ? `<div class="task-preview">${items.map((it) => {
          const u = findUser(users, it.assignee_id);
          return `<span class="pill">${esc(relDayLabel(it.date, today))}: ${avatarHtml(u, 'avatar-sm')} ${esc(u.name)}</span>`;
        }).join('')}</div>`
      : '<span class="muted small">Sin próximas apariciones.</span>';
  }

  return `
    <div class="card task-card">
      <div class="task-card-head">
        <span class="task-emoji" style="background:${hexToRgba(color, 0.16)}" aria-hidden="true">${esc(task.emoji || '✓')}</span>
        <div class="grow">
          <div class="task-name">${esc(task.title)}</div>
          ${task.description ? `<div class="task-desc">${esc(task.description)}</div>` : ''}
        </div>
      </div>
      <div class="pill-row">${pills.join('')}</div>
      <div class="task-rotation">
        <div class="row wrap" style="gap:6px">${icon('refresh', 'icon-sm')} <span>${esc(rotationText(task, users))}</span></div>
        ${!archived ? `<div class="tiny muted">Próximas asignaciones</div>${previewHtml}` : ''}
      </div>
      <div class="task-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-edit-task="${task.id}">${icon('edit', 'icon-sm')} Editar</button>
        ${archived
          ? `<button type="button" class="btn btn-soft btn-sm" data-restore-task="${task.id}">${icon('refresh', 'icon-sm')} Reactivar</button>`
          : `<button type="button" class="btn btn-ghost btn-sm" data-archive-task="${task.id}">${icon('archive', 'icon-sm')} Archivar</button>`}
        <button type="button" class="btn btn-danger btn-sm" data-delete-task="${task.id}" title="Eliminar definitivamente">${icon('trash', 'icon-sm')} Eliminar</button>
      </div>
    </div>`;
}

function paint(viewEl, ctx) {
  const active = cache.filter((t) => t.active);
  const archived = cache.filter((t) => !t.active);

  let html = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Tareas</h1>
        <p class="page-sub">Define qué se hace, cada cuánto y a quién le toca.</p>
      </div>
      <button type="button" class="btn btn-primary" data-new-task>${icon('plus')} Nueva tarea</button>
    </div>`;

  if (!active.length) {
    html += `
      <div class="card card-pad empty">
        <span class="empty-emoji">🧹</span>
        <p>Todavía no hay tareas activas.</p>
        <p class="small mt-8">Crea la primera y decide si es fija o rota entre los integrantes.</p>
        <button type="button" class="btn btn-primary mt-16" data-new-task>${icon('plus')} Crear la primera tarea</button>
      </div>`;
  } else {
    html += `<div class="task-grid">${active.map((t) => taskCardHtml(t, ctx, false)).join('')}</div>`;
  }

  if (archived.length) {
    html += `
      <details class="archived-block">
        <summary>Archivadas (${archived.length})</summary>
        <div class="task-grid mt-8">${archived.map((t) => taskCardHtml(t, ctx, true)).join('')}</div>
      </details>`;
  }
  viewEl.innerHTML = html;
}

// ---------------------------------------------------------------------------
// Formulario de tarea
// ---------------------------------------------------------------------------
function openTaskForm(task, ctx, onSaved) {
  const isEdit = Boolean(task);
  const today = ctx.state.today;
  const me = ctx.state.user;
  const eligible = (ctx.state.users || []).filter((u) => u.active && u.role !== 'viewer');

  const initial = task
    ? {
        title: task.title,
        description: task.description || '',
        emoji: task.emoji || '',
        color: safeColor(task.color),
        points: task.points,
        schedule_type: task.schedule_type,
        interval_days: task.interval_days || 1,
        weekdays: (task.weekdays || []).slice(),
        day_of_month: task.day_of_month || 1,
        start_date: task.start_date,
        end_date: task.end_date || '',
        rotation_mode: task.rotation_mode || 'rotate',
        rotation_turns: task.rotation_turns || 1,
        assignee_ids: (task.assignee_ids || []).filter((id) => eligible.some((u) => u.id === id)),
        reminder_time: task.reminder_time || '',
        reminder_time_2: task.reminder_time_2 || '',
      }
    : {
        title: '',
        description: '',
        emoji: '🧹',
        color: COLORS[0],
        points: 5,
        schedule_type: 'daily',
        interval_days: 1,
        weekdays: [isoWeekday(today)],
        day_of_month: Number(today.slice(8, 10)) || 1,
        start_date: today,
        end_date: '',
        rotation_mode: 'rotate',
        rotation_turns: 1,
        assignee_ids: [],
        reminder_time: '',
        reminder_time_2: '',
      };

  let scheduleType = initial.schedule_type;
  let rotationMode = initial.rotation_mode;
  let assigneeIds = initial.assignee_ids.slice();
  let color = initial.color;
  const opts = {
    interval_days: initial.interval_days,
    weekdays: initial.weekdays,
    day_of_month: initial.day_of_month,
  };

  const emojiSuggest = TASK_EMOJIS.map((em) =>
    `<button type="button" data-emoji="${em}" title="${em}">${em}</button>`).join('');
  const colorDots = COLORS.map((c) =>
    `<button type="button" class="color-dot" data-form-color="${c}" style="--dot-color:${c}" aria-label="Color ${c}"></button>`).join('');

  const bodyHtml = `
    <form id="task-form" class="form-grid" novalidate>
      <div style="display:grid;grid-template-columns:82px 1fr;gap:10px;align-items:end">
        <div class="field">
          <label class="field-label" for="tf-emoji">Icono</label>
          <input class="input" id="tf-emoji" name="emoji" maxlength="8" value="${esc(initial.emoji)}" placeholder="🧹" style="text-align:center;font-size:1.25rem">
        </div>
        <div class="field">
          <label class="field-label" for="tf-title">Nombre de la tarea</label>
          <input class="input" id="tf-title" name="title" maxlength="80" required value="${esc(initial.title)}" placeholder="Ej.: Fregar los platos" autocomplete="off">
        </div>
      </div>
      <div class="emoji-suggest" aria-label="Iconos sugeridos">${emojiSuggest}</div>

      <div class="field">
        <label class="field-label" for="tf-desc">Descripción <span class="muted" style="font-weight:400">(opcional)</span></label>
        <textarea class="textarea" id="tf-desc" name="description" maxlength="300" rows="2" placeholder="Detalles: qué incluye, dónde está el material…">${esc(initial.description)}</textarea>
      </div>

      <div class="form-row">
        <div class="field">
          <label class="field-label" for="tf-points">Puntos al completarla</label>
          <input class="input" id="tf-points" name="points" type="number" min="0" max="100" step="1" value="${initial.points}" inputmode="numeric">
        </div>
        <div class="field">
          <span class="field-label">Color</span>
          <div class="color-picker" style="padding-top:5px">${colorDots}</div>
        </div>
      </div>

      <div class="field">
        <span class="field-label">¿Cuándo se hace?</span>
        <div class="segmented" role="tablist">
          <button type="button" data-schedule="daily">Diaria</button>
          <button type="button" data-schedule="weekly">Semanal</button>
          <button type="button" data-schedule="monthly">Mensual</button>
          <button type="button" data-schedule="once">Una vez</button>
        </div>
        <div id="schedule-extra" class="stack-sm mt-8"></div>
      </div>

      <div class="form-row">
        <div class="field">
          <label class="field-label" for="tf-start">Empieza el</label>
          <input class="input" id="tf-start" name="start_date" type="date" value="${esc(initial.start_date)}" ${isEdit ? '' : `min="${today}"`}>
        </div>
        <div class="field end-date-field">
          <label class="field-label" for="tf-end">Termina el <span class="muted" style="font-weight:400">(opcional)</span></label>
          <input class="input" id="tf-end" name="end_date" type="date" value="${esc(initial.end_date)}">
        </div>
      </div>

      <div class="field">
        <span class="field-label">¿Quién se encarga?</span>
        <div class="segmented" role="tablist">
          <button type="button" data-rotation="rotate">Rotativa</button>
          <button type="button" data-rotation="fixed">Fija</button>
        </div>
        <div id="assignee-picker" class="member-pick mt-8"></div>
        <div id="turns-field" class="field mt-8">
          <label class="field-label" for="tf-turns">Turnos seguidos por persona</label>
          <input class="input" id="tf-turns" name="rotation_turns" type="number" min="1" max="52" step="1" value="${initial.rotation_turns}" inputmode="numeric" style="max-width:110px">
          <span class="field-hint">Cuántas veces seguidas le toca a cada persona antes de pasar a la siguiente. Ej.: tarea diaria con 7 = una semana cada uno; tarea semanal con 1 = una semana cada uno.</span>
        </div>
      </div>

      <div class="field">
        <span class="field-label">Recordatorios <span class="muted" style="font-weight:400">(opcional)</span></span>
        <div class="form-row">
          <div class="field">
            <label class="field-hint" for="tf-reminder">Aviso principal</label>
            <input class="input" id="tf-reminder" name="reminder_time" type="time" value="${esc(initial.reminder_time)}">
          </div>
          <div class="field">
            <label class="field-hint" for="tf-reminder2">Segundo aviso si sigue pendiente</label>
            <input class="input" id="tf-reminder2" name="reminder_time_2" type="time" value="${esc(initial.reminder_time_2)}">
          </div>
        </div>
        <span class="field-hint">Se avisa a la persona asignada ese día por Web Push a la hora local de la casa. Déjalo vacío para no recibir avisos.</span>
      </div>

      <div class="field">
        <span class="field-label">Vista previa de la rotación</span>
        <div id="task-preview" class="preview-box">Calculando…</div>
      </div>

      <p class="field-error hidden" id="task-form-error"></p>
    </form>`;

  const modal = openModal({
    title: isEdit ? `Editar tarea` : 'Nueva tarea',
    size: 'modal-lg',
    body: bodyHtml,
    foot: `<button type="button" class="btn btn-ghost" data-modal-close>Cancelar</button>
           <button type="button" class="btn btn-primary" id="task-save">${isEdit ? 'Guardar cambios' : 'Crear tarea'}</button>`,
  });

  const form = modal.$('#task-form');
  const emojiInput = modal.$('#tf-emoji');
  const errorEl = modal.$('#task-form-error');
  const saveBtn = modal.$('#task-save');
  const extraEl = modal.$('#schedule-extra');
  const pickerEl = modal.$('#assignee-picker');
  const previewEl = modal.$('#task-preview');

  if (isEdit) {
    // En edición permitimos fechas de inicio pasadas tal cual estaban
  }

  function showError(message) {
    errorEl.textContent = message;
    errorEl.classList.toggle('hidden', !message);
  }

  function refreshSegments() {
    modal.$$('[data-schedule]').forEach((b) => b.classList.toggle('active', b.dataset.schedule === scheduleType));
    modal.$$('[data-rotation]').forEach((b) => b.classList.toggle('active', b.dataset.rotation === rotationMode));
    modal.$$('[data-emoji]').forEach((b) => b.classList.toggle('active', b.dataset.emoji === emojiInput.value.trim()));
    modal.$$('[data-form-color]').forEach((b) => b.classList.toggle('active', b.dataset.formColor === color));
    const turns = modal.$('#turns-field');
    if (turns) turns.classList.toggle('hidden', rotationMode !== 'rotate');
    const endField = modal.$('.end-date-field');
    if (endField) endField.classList.toggle('hidden', scheduleType === 'once');
  }

  function renderScheduleExtra() {
    if (scheduleType === 'daily') {
      extraEl.innerHTML = `
        <div class="row wrap">
          <span class="small">Cada</span>
          <input class="input" style="width:86px" type="number" name="interval_days" min="1" max="365" step="1" value="${opts.interval_days}" inputmode="numeric" aria-label="Cada cuántos días">
          <span class="small">día(s)</span>
        </div>
        <p class="field-hint">1 = todos los días. Con 2, se hace día sí y día no.</p>`;
    } else if (scheduleType === 'weekly') {
      extraEl.innerHTML = `
        <div class="weekday-row">
          ${WEEKDAYS.map((label, idx) => `
            <label class="check-pill">
              <input type="checkbox" name="weekdays" value="${idx}" ${opts.weekdays.includes(idx) ? 'checked' : ''}>
              <span>${label}</span>
            </label>`).join('')}
        </div>
        <p class="field-hint">La rotación avanza en cada día marcado: con lun y jue y 1 turno, se alternan cada uno de esos días; con 2 turnos, cada persona hace lunes y jueves.</p>`;
    } else if (scheduleType === 'monthly') {
      extraEl.innerHTML = `
        <div class="row wrap">
          <span class="small">El día</span>
          <input class="input" style="width:86px" type="number" name="day_of_month" min="1" max="31" step="1" value="${opts.day_of_month}" inputmode="numeric" aria-label="Día del mes">
          <span class="small">de cada mes</span>
        </div>
        <p class="field-hint">Si el mes tiene menos días, se hará el último día de ese mes.</p>`;
    } else {
      extraEl.innerHTML = '<p class="field-hint">Se hará una sola vez, en la fecha de inicio.</p>';
    }
  }

  function captureOpts() {
    const interval = form.querySelector('[name="interval_days"]');
    if (interval) opts.interval_days = Math.max(1, Number(interval.value) || 1);
    const dom = form.querySelector('[name="day_of_month"]');
    if (dom) opts.day_of_month = Math.min(31, Math.max(1, Number(dom.value) || 1));
    if (form.querySelector('input[name="weekdays"]')) {
      opts.weekdays = Array.from(form.querySelectorAll('input[name="weekdays"]:checked')).map((el) => Number(el.value));
    }
  }

  function renderAssignees() {
    if (!eligible.length) {
      pickerEl.innerHTML = '<p class="field-hint">No hay integrantes disponibles con rol de integrante o administrador. Añádelos en la sección Integrantes.</p>';
      return;
    }
    if (rotationMode === 'fixed' && assigneeIds.length > 1) assigneeIds = assigneeIds.slice(0, 1);
    pickerEl.innerHTML = eligible.map((u) => {
      const idx = assigneeIds.indexOf(u.id);
      const selected = idx !== -1;
      const reorder = selected && rotationMode === 'rotate' && assigneeIds.length > 1
        ? `<span class="pick-actions">
             <button type="button" data-move-user="${u.id}" data-dir="-1" aria-label="Subir" title="Antes" ${idx === 0 ? 'disabled' : ''}>${icon('left', 'icon-sm')}</button>
             <button type="button" data-move-user="${u.id}" data-dir="1" aria-label="Bajar" title="Después" ${idx === assigneeIds.length - 1 ? 'disabled' : ''}>${icon('right', 'icon-sm')}</button>
           </span>`
        : '';
      return `
        <div class="member-pick-item ${selected ? 'selected' : ''}">
          <button type="button" data-toggle-user="${u.id}" style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;background:none;border:none;padding:0;text-align:left;color:inherit">
            ${selected
              ? `<span class="order-num">${idx + 1}</span>`
              : `<span class="order-num" style="background:var(--surface-3);color:var(--muted)">+</span>`}
            ${avatarHtml(u, 'avatar-sm')}
            <span class="grow" style="font-weight:600">${esc(u.name)}${u.id === me.id ? ' <span class="muted small" style="font-weight:400">(tú)</span>' : ''}</span>
          </button>
          ${reorder}
        </div>`;
    }).join('');
  }

  function readForm() {
    const el = (name) => form.querySelector(`[name="${name}"]`);
    return {
      title: (el('title')?.value || '').trim(),
      description: (el('description')?.value || '').trim(),
      emoji: (el('emoji')?.value || '').trim(),
      color,
      points: Math.max(0, Math.min(100, Number(el('points')?.value || 0))),
      schedule_type: scheduleType,
      interval_days: Math.max(1, Number(opts.interval_days) || 1),
      weekdays: scheduleType === 'weekly' ? opts.weekdays.slice().sort((a, b) => a - b) : [],
      day_of_month: scheduleType === 'monthly' ? Math.min(31, Math.max(1, Number(opts.day_of_month) || 1)) : null,
      start_date: el('start_date')?.value || '',
      end_date: scheduleType === 'once' ? null : (el('end_date')?.value || null),
      rotation_mode: rotationMode,
      rotation_turns: rotationMode === 'rotate' ? Math.max(1, Math.min(52, Number(el('rotation_turns')?.value || 1))) : 1,
      assignee_ids: assigneeIds.slice(),
      reminder_time: el('reminder_time')?.value || null,
      reminder_time_2: el('reminder_time_2')?.value || null,
    };
  }

  let previewTimer = null;
  let previewSeq = 0;

  async function updatePreview() {
    const seq = ++previewSeq;
    const p = readForm();
    if (!assigneeIds.length) {
      previewEl.innerHTML = '<span class="muted">Selecciona al menos un integrante para ver las próximas asignaciones.</span>';
      return;
    }
    if (!p.start_date) {
      previewEl.innerHTML = '<span class="muted">Indica la fecha de inicio.</span>';
      return;
    }
    if (p.schedule_type === 'weekly' && !p.weekdays.length) {
      previewEl.innerHTML = '<span class="muted">Marca al menos un día de la semana.</span>';
      return;
    }
    try {
      const res = await post('/tasks/preview', { ...p, title: p.title || 'Vista previa' });
      if (seq !== previewSeq || !previewEl.isConnected) return;
      const list = res.preview || [];
      if (!list.length) {
        previewEl.innerHTML = '<span class="muted">No hay apariciones próximas con esta configuración.</span>';
        return;
      }
      previewEl.innerHTML = `
        <div class="strong small">Próximas asignaciones</div>
        <div class="preview-list">
          ${list.map((it) => {
            const u = findUser(ctx.state.users, it.assignee_id);
            return `<div class="preview-item"><span class="preview-date">${esc(relDayLabel(it.date, ctx.state.today))}</span>${avatarHtml(u, 'avatar-sm')}<span>${esc(u.name)}</span></div>`;
          }).join('')}
        </div>`;
    } catch (err) {
      if (seq !== previewSeq || !previewEl.isConnected) return;
      previewEl.innerHTML = `<span class="muted">${esc(errorMessage(err))}</span>`;
    }
  }

  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(updatePreview, 260);
  }

  form.addEventListener('input', (event) => {
    const target = event.target;
    if (!target || !target.name) {
      if (target === emojiInput) refreshSegments();
      return;
    }
    if (target.name === 'interval_days') opts.interval_days = Math.max(1, Number(target.value) || 1);
    if (target.name === 'day_of_month') opts.day_of_month = Math.min(31, Math.max(1, Number(target.value) || 1));
    if (target.name === 'weekdays') {
      opts.weekdays = Array.from(form.querySelectorAll('input[name="weekdays"]:checked')).map((el) => Number(el.value));
    }
    if (target === emojiInput) refreshSegments();
    if (['title', 'start_date', 'end_date', 'interval_days', 'day_of_month', 'weekdays', 'rotation_turns', 'reminder_time', 'reminder_time_2'].includes(target.name)) {
      schedulePreview();
    }
    showError('');
  });

  modal.el.addEventListener('click', (event) => {
    const schedBtn = event.target.closest('[data-schedule]');
    if (schedBtn) {
      captureOpts();
      scheduleType = schedBtn.dataset.schedule;
      refreshSegments();
      renderScheduleExtra();
      schedulePreview();
      return;
    }
    const rotBtn = event.target.closest('[data-rotation]');
    if (rotBtn) {
      rotationMode = rotBtn.dataset.rotation;
      if (rotationMode === 'fixed' && assigneeIds.length > 1) assigneeIds = assigneeIds.slice(0, 1);
      refreshSegments();
      renderAssignees();
      schedulePreview();
      return;
    }
    const toggleBtn = event.target.closest('[data-toggle-user]');
    if (toggleBtn) {
      const id = Number(toggleBtn.dataset.toggleUser);
      if (rotationMode === 'fixed') {
        assigneeIds = [id];
      } else if (assigneeIds.includes(id)) {
        assigneeIds = assigneeIds.filter((x) => x !== id);
      } else {
        assigneeIds = [...assigneeIds, id];
      }
      renderAssignees();
      schedulePreview();
      showError('');
      return;
    }
    const moveBtn = event.target.closest('[data-move-user]');
    if (moveBtn) {
      const id = Number(moveBtn.dataset.moveUser);
      const dir = Number(moveBtn.dataset.dir);
      const idx = assigneeIds.indexOf(id);
      const swapWith = idx + dir;
      if (idx !== -1 && swapWith >= 0 && swapWith < assigneeIds.length) {
        [assigneeIds[idx], assigneeIds[swapWith]] = [assigneeIds[swapWith], assigneeIds[idx]];
        renderAssignees();
        schedulePreview();
      }
      return;
    }
    const colorBtn = event.target.closest('[data-form-color]');
    if (colorBtn) {
      color = colorBtn.dataset.formColor;
      refreshSegments();
      return;
    }
    const emojiBtn = event.target.closest('[data-emoji]');
    if (emojiBtn) {
      emojiInput.value = emojiBtn.dataset.emoji;
      refreshSegments();
    }
  });

  async function save() {
    showError('');
    const p = readForm();
    if (!p.title) { showError('Escribe un nombre para la tarea.'); form.querySelector('#tf-title')?.focus(); return; }
    if (!p.assignee_ids.length) { showError('Selecciona al menos un integrante.'); return; }
    if (!p.start_date) { showError('Indica la fecha de inicio.'); return; }
    if (!p.assignee_ids.every((id) => eligible.some((u) => u.id === id))) {
      showError('Algún integrante seleccionado ya no está disponible. Revisa la lista.');
      return;
    }
    setButtonLoading(saveBtn, true, isEdit ? 'Guardando…' : 'Creando…');
    try {
      if (isEdit) {
        await put(`/tasks/${task.id}`, p);
        toast('Tarea actualizada', 'success');
      } else {
        await post('/tasks', p);
        toast('Tarea creada', 'success');
      }
      modal.close();
      await onSaved();
    } catch (err) {
      showError(errorMessage(err));
      setButtonLoading(saveBtn, false);
    }
  }

  saveBtn.addEventListener('click', save);
  form.addEventListener('submit', (event) => { event.preventDefault(); save(); });

  refreshSegments();
  renderScheduleExtra();
  renderAssignees();
  updatePreview();
}

// ---------------------------------------------------------------------------
// Vista
// ---------------------------------------------------------------------------
async function reload(viewEl, ctx) {
  const data = await get('/tasks');
  if (!viewEl.isConnected) return;
  cache = data.tasks || [];
  paint(viewEl, ctx);
}

function bindOnce(viewEl, ctx) {
  if (viewEl.dataset.tareasBound === '1') return;
  viewEl.dataset.tareasBound = '1';
  viewEl.addEventListener('click', async (event) => {
    if (event.target.closest('[data-new-task]')) {
      openTaskForm(null, ctx, () => reload(viewEl, ctx));
      return;
    }
    const editBtn = event.target.closest('[data-edit-task]');
    if (editBtn) {
      const task = cache.find((t) => t.id === Number(editBtn.dataset.editTask));
      if (task) openTaskForm(task, ctx, () => reload(viewEl, ctx));
      return;
    }
    const archiveBtn = event.target.closest('[data-archive-task]');
    if (archiveBtn) {
      const task = cache.find((t) => t.id === Number(archiveBtn.dataset.archiveTask));
      if (!task) return;
      const ok = await confirmDialog({
        title: 'Archivar tarea',
        message: `¿Archivar <b>${esc(task.title)}</b>? Dejará de aparecer en el día a día y se borrarán las apariciones futuras pendientes. El historial se conserva y puedes reactivarla cuando quieras.`,
        confirmText: 'Archivar',
        danger: true,
      });
      if (!ok) return;
      try {
        await post(`/tasks/${task.id}/active`, { active: false });
        toast('Tarea archivada');
        await reload(viewEl, ctx);
      } catch (err) { toast(errorMessage(err), 'error'); }
      return;
    }
    const deleteBtn = event.target.closest('[data-delete-task]');
    if (deleteBtn) {
      const task = cache.find((t) => t.id === Number(deleteBtn.dataset.deleteTask));
      if (!task) return;
      const ok = await confirmDialog({
        title: 'Eliminar tarea',
        message: `¿Eliminar definitivamente <b>${esc(task.title)}</b>? Se borrarán también su historial, sus puntos y sus fotos. Esta acción no se puede deshacer.`,
        confirmText: 'Eliminar',
        danger: true,
      });
      if (!ok) return;
      deleteBtn.disabled = true;
      try {
        await del(`/tasks/${task.id}`);
        toast('Tarea eliminada', 'success');
        await reload(viewEl, ctx);
      } catch (err) {
        toast(errorMessage(err), 'error', 5000);
        deleteBtn.disabled = false;
      }
      return;
    }
    const restoreBtn = event.target.closest('[data-restore-task]');
    if (restoreBtn) {
      const task = cache.find((t) => t.id === Number(restoreBtn.dataset.restoreTask));
      if (!task) return;
      restoreBtn.disabled = true;
      try {
        await post(`/tasks/${task.id}/active`, { active: true });
        toast('Tarea reactivada', 'success');
        await reload(viewEl, ctx);
        // Si se reactivó, volvemos a mostrar la lista activa arriba
        viewEl.scrollIntoView({ block: 'start' });
      } catch (err) {
        toast(errorMessage(err), 'error', 5000);
        restoreBtn.disabled = false;
      }
    }
  });
}

export async function render(viewEl, ctx) {
  bindOnce(viewEl, ctx);
  viewEl.innerHTML = '<div class="loading-inline"><span class="spinner"></span> Cargando tareas…</div>';
  try {
    await reload(viewEl, ctx);
  } catch (err) {
    viewEl.innerHTML = `<div class="card card-pad empty">${esc(errorMessage(err))}</div>`;
  }
}
