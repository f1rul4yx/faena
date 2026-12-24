// Componentes reutilizables para pintar y accionar tareas del día
import { get, post, del, upload, errorMessage } from './api.js';
import {
  icon, esc, avatarHtml, safeColor, hexToRgba, toast, openModal, confirmDialog, setButtonLoading,
  fmtTime, fmtDateTime, fmtShortDate, fmtDayLong,
} from './ui.js';

export function findUser(users, id) {
  return (users || []).find((u) => u.id === id) || { id, name: '—', color: '#94a3b8', emoji: '' };
}

const WEEKDAY_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function joinNames(names) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

export function scheduleText(task) {
  switch (task.schedule_type) {
    case 'daily':
      return task.interval_days > 1 ? `Cada ${task.interval_days} días` : 'Todos los días';
    case 'weekly': {
      const days = (task.weekdays || []).slice().sort((a, b) => a - b);
      if (days.length === 7) return 'Todos los días';
      if (days.length === 1) return `Cada ${WEEKDAY_SHORT[days[0]].toLowerCase()}`;
      return `Cada ${joinNames(days.map((d) => WEEKDAY_SHORT[d].toLowerCase()))}`;
    }
    case 'monthly':
      return `Día ${task.day_of_month} de cada mes`;
    case 'once':
      return `Una vez · ${fmtShortDate(task.start_date)}`;
    default:
      return '';
  }
}

export function rotationText(task, users) {
  const names = (task.assignee_ids || []).map((id) => findUser(users, id).name);
  if (!names.length) return 'Sin integrantes';
  if (task.rotation_mode === 'fixed' || names.length === 1) return `Fija · ${names[0]}`;
  const turns = task.rotation_turns > 1 ? ` · ${task.rotation_turns} turnos seguidos` : '';
  return `Rota: ${names.join(' → ')}${turns}`;
}

export function reminderText(task) {
  const times = [task.reminder_time, task.reminder_time_2].filter(Boolean);
  return times.length ? times.join(' y ') : '';
}

function photoImgHtml(photo, title) {
  return `<img src="${esc(photo.url)}" alt="Foto de ${esc(title || 'la tarea')}" loading="lazy" decoding="async">`;
}

// ---------------------------------------------------------------------------
// Preparación de fotos en el navegador (redimensionar y convertir a JPEG)
// ---------------------------------------------------------------------------
const PHOTO_MAX_DIMENSION = 1920;
const PHOTO_JPEG_QUALITY = 0.82;

function isProbablyImageFile(file) {
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name || '');
}

async function loadImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (err) {
      return await createImageBitmap(file);
    }
  }
  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Imagen no válida')); };
    img.src = url;
  });
}

async function compressImageFile(file) {
  const source = await loadImageSource(file);
  try {
    const width = source.width || source.naturalWidth || 0;
    const height = source.height || source.naturalHeight || 0;
    if (!width || !height) throw new Error('Imagen vacía');
    const scale = Math.min(1, PHOTO_MAX_DIMENSION / Math.max(width, height));
    const outWidth = Math.max(1, Math.round(width * scale));
    const outHeight = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = outWidth;
    canvas.height = outHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo preparar la imagen');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outWidth, outHeight);
    ctx.drawImage(source, 0, 0, outWidth, outHeight);
    const blob = await new Promise((resolve) => {
      try {
        canvas.toBlob(resolve, 'image/jpeg', PHOTO_JPEG_QUALITY);
      } catch (err) {
        resolve(null);
      }
    });
    if (!blob) throw new Error('No se pudo convertir la imagen');
    return blob;
  } finally {
    if (source && typeof source.close === 'function') {
      try { source.close(); } catch (err) { /* nada */ }
    }
  }
}

async function preparePhotoForUpload(file, maxBytes) {
  const originalName = file.name || 'foto.jpg';
  let blob;
  let name = originalName;
  try {
    blob = await compressImageFile(file);
    name = `${originalName.replace(/\.[^.]+$/, '') || 'foto'}.jpg`;
  } catch (err) {
    // Si el navegador no puede decodificarla (p. ej. un formato exótico),
    // dejamos que el servidor lo intente siempre que respete el tamaño máximo.
    if (!isProbablyImageFile(file) || file.size > maxBytes) {
      throw new Error(`No se pudo preparar «${originalName}». Usa una imagen JPG, PNG o WebP válida.`);
    }
    blob = file;
  }
  const maxMb = Math.round(maxBytes / (1024 * 1024));
  if (blob.size > maxBytes) {
    throw new Error(`«${name}» supera el tamaño máximo de ${maxMb} MB incluso después de comprimirla.`);
  }
  return { blob, name };
}

async function prepareUploadFormData(files, maxBytes) {
  const fd = new FormData();
  for (const file of files) {
    const prepared = await preparePhotoForUpload(file, maxBytes);
    fd.append('files', prepared.blob, prepared.name);
  }
  return fd;
}

// ---------------------------------------------------------------------------
// Elemento de tarea
// ---------------------------------------------------------------------------
export function occurrenceItemHtml(occ, { showAssignee = true, dateLabel = null, compact = false } = {}) {
  const classes = ['occ'];
  if (occ.status === 'done') classes.push('done');
  if (occ.status === 'skipped') classes.push('skipped');
  if (occ.overdue) classes.push('overdue');
  const taskColor = safeColor(occ.task_color, '#6366f1');
  const photos = Array.isArray(occ.photos) ? occ.photos : [];

  const checkHtml = occ.can_complete
    ? `<button type="button" class="occ-check" data-action="complete" aria-label="Marcar como hecha" title="Marcar como hecha">${icon('check')}</button>`
    : `<span class="occ-check ${occ.status === 'done' ? 'done' : ''}" aria-hidden="true">${occ.status === 'done' ? icon('check') : ''}</span>`;

  const meta = [];
  if (showAssignee) {
    meta.push(`<span class="occ-assignee">${avatarHtml({ name: occ.assignee_name, color: occ.assignee_color, emoji: occ.assignee_emoji }, 'avatar-sm')}${esc(occ.assignee_name)}</span>`);
  }
  if (dateLabel) meta.push(`<span>${esc(dateLabel)}</span>`);
  if (occ.status === 'done') {
    const when = occ.completed_at ? ` · ${esc(fmtTime(occ.completed_at))}` : '';
    meta.push(`<span>Hecha${when}</span>`);
    if (occ.late) meta.push('<span class="pill pill-warn">Tarde</span>');
    if (occ.completed_by && occ.completed_by.id !== occ.assignee_id) {
      meta.push(`<span>por ${esc(occ.completed_by.name)}</span>`);
    }
    if (occ.points_awarded > 0) meta.push(`<span class="pill pill-success">+${occ.points_awarded} pts</span>`);
    if (!photos.length) meta.push('<span class="pill pill-muted">Sin foto</span>');
  } else if (occ.status === 'skipped') {
    meta.push('<span class="pill pill-muted">Omitida</span>');
  } else {
    if (occ.overdue) meta.push('<span class="pill pill-danger">Atrasada</span>');
    meta.push(`<span class="pill">${occ.points} pts</span>`);
  }

  const photosHtml = photos.length
    ? `<div class="occ-photos" aria-label="Fotos de verificación">
        ${photos.map((p) => `<button type="button" class="occ-photo" data-action="photo" data-photo-id="${p.id}" title="Ver foto de ${esc(p.uploader_name || 'la tarea')}" aria-label="Ver foto de la tarea">${photoImgHtml(p, occ.task_title)}</button>`).join('')}
      </div>`
    : '';

  let actions = '';
  if (occ.can_add_photo) {
    actions += `<button type="button" class="icon-btn" data-action="add-photo" title="Hacer foto de verificación" aria-label="Hacer foto">${icon('camera')}</button>`;
  }
  if (occ.can_undo) {
    actions += `<button type="button" class="icon-btn" data-action="undo" title="Desmarcar" aria-label="Desmarcar">${icon('restore')}</button>`;
  }
  if (occ.can_reassign) {
    actions += `<button type="button" class="icon-btn" data-action="reassign" title="Reasignar" aria-label="Reasignar">${icon('swap')}</button>`;
  }
  if (occ.can_skip) {
    actions += occ.status === 'skipped'
      ? `<button type="button" class="icon-btn" data-action="unskip" title="Reactivar" aria-label="Reactivar">${icon('refresh')}</button>`
      : `<button type="button" class="icon-btn" data-action="skip" title="Omitir (no cuenta para estadísticas)" aria-label="Omitir">${icon('ban')}</button>`;
  }

  return `
    <div class="${classes.join(' ')}" data-occ="${occ.id}" data-assignee="${occ.assignee_id}" data-title="${esc(occ.task_title)}" data-points="${occ.points}">
      ${checkHtml}
      <span class="occ-emoji" style="background:${hexToRgba(taskColor, 0.16)}" aria-hidden="true">${esc(occ.task_emoji || '✓')}</span>
      <div class="occ-body">
        <div class="occ-title">${esc(occ.task_title)}</div>
        <div class="occ-meta">${meta.join('')}</div>
        ${occ.note ? `<div class="occ-note">${esc(occ.note)}</div>` : ''}
        ${photosHtml}
      </div>
      ${actions ? `<div class="occ-actions">${actions}</div>` : ''}
    </div>`;
}

// ---------------------------------------------------------------------------
// Completar tarea con nota y fotos de verificación
// ---------------------------------------------------------------------------
function openCompleteModal(occEl, ctx, onChanged) {
  const occId = occEl.dataset.occ;
  const title = occEl.dataset.title || 'Tarea';
  const points = Number(occEl.dataset.points || 0);
  const maxPhotos = Number(ctx.state.features?.max_photos_per_task || 6);
  const maxBytes = Number(ctx.state.features?.max_photo_bytes || 10 * 1024 * 1024);
  const retentionDays = Number(ctx.state.features?.photo_retention_days ?? 30);
  let files = [];
  let urls = [];
  let completed = false;
  let finished = false;

  const modal = openModal({
    title: 'Completar tarea',
    size: 'modal-sm',
    body: `
      <div class="stack">
        <div class="complete-summary">
          <div class="complete-task">${esc(title)}</div>
          <div class="small muted">${points > 0 ? `Ganarás ${points} pts` : 'Tarea sin puntos'}</div>
        </div>
        <div class="field">
          <label class="field-label" for="complete-note">Nota (opcional)</label>
          <input class="input" id="complete-note" maxlength="300" placeholder="Ej.: también fregué la sartén" autocomplete="off">
        </div>
        <div class="field">
          <span class="field-label">Fotos de verificación (opcional)</span>
          <div class="photo-picker">
            <button type="button" class="btn btn-soft" data-pick-photos>${icon('camera', 'icon-sm')} Hacer fotos</button>
            <input type="file" accept="image/*" capture="environment" class="hidden-input" data-photos-input>
          </div>
          <div class="photo-preview" data-photo-preview></div>
          <p class="field-hint">Hasta ${maxPhotos} fotos (JPG, PNG o WebP). Pulsa «Hacer fotos» otra vez para añadir más. Se comprimen automáticamente al subirlas.${retentionDays > 0 ? ` Se borran solas a los ${retentionDays} días.` : ''}</p>
        </div>
      </div>`,
    foot: `<button type="button" class="btn btn-ghost" data-modal-close>Cancelar</button>
           <button type="button" class="btn btn-primary" data-complete-ok>${icon('check', 'icon-sm')} Sí, hecha</button>`,
    onClose: () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls = [];
      if (completed && !finished) Promise.resolve(onChanged()).catch(() => {});
    },
  });

  const input = modal.$('[data-photos-input]');
  const preview = modal.$('[data-photo-preview]');
  const okBtn = modal.$('[data-complete-ok]');

  function paintPreview() {
    preview.innerHTML = files.map((f, idx) => `
      <div class="photo-thumb">
        <img src="${urls[idx]}" alt="${esc(f.name)}">
        <button type="button" class="photo-thumb-remove" data-remove-photo="${idx}" aria-label="Quitar ${esc(f.name)}">${icon('x')}</button>
      </div>`).join('');
  }

  modal.$('[data-pick-photos]').addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const picked = Array.from(input.files || []);
    input.value = '';
    let added = 0;
    for (const file of picked) {
      if (files.length >= maxPhotos) { toast(`Máximo ${maxPhotos} fotos por tarea`, 'error'); break; }
      if (!isProbablyImageFile(file)) { toast(`«${file.name}» no es una imagen`, 'error'); continue; }
      files.push(file);
      urls.push(URL.createObjectURL(file));
      added += 1;
    }
    if (added) paintPreview();
  });
  preview.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-remove-photo]');
    if (!btn) return;
    const idx = Number(btn.dataset.removePhoto);
    if (!Number.isInteger(idx) || idx < 0 || idx >= files.length) return;
    URL.revokeObjectURL(urls[idx]);
    files.splice(idx, 1);
    urls.splice(idx, 1);
    paintPreview();
  });

  okBtn.addEventListener('click', async () => {
    if (okBtn.disabled) return;
    setButtonLoading(okBtn, true, files.length ? 'Subiendo…' : 'Guardando…');
    try {
      let res = null;
      if (!completed) {
        const note = modal.$('#complete-note').value.trim();
        res = await post(`/occurrences/${occId}/complete`, { note });
        completed = true;
      }
      let uploaded = 0;
      if (files.length) {
        try {
          const fd = await prepareUploadFormData(files, maxBytes);
          await upload(`/occurrences/${occId}/photos`, fd);
          uploaded = files.length;
        } catch (err) {
          toast(`Tarea completada, pero no se pudieron subir las fotos: ${errorMessage(err)}`, 'error', 7000);
          setButtonLoading(okBtn, false);
          okBtn.innerHTML = `${icon('refresh', 'icon-sm')} Reintentar fotos`;
          return;
        }
      }
      if (res) {
        const pts = res.occurrence.points_awarded;
        const ptsMsg = pts > 0 ? ` +${pts} pts` : '';
        const photoMsg = uploaded ? ` · ${uploaded} foto${uploaded > 1 ? 's' : ''}` : '';
        toast(`¡Hecha!${ptsMsg}${photoMsg}`, 'success');
      } else if (uploaded) {
        toast(`Fotos subidas (${uploaded})`, 'success');
      }
      finished = true;
      modal.close();
      await onChanged();
    } catch (err) {
      toast(errorMessage(err), 'error');
      setButtonLoading(okBtn, false);
    }
  });
}

// ---------------------------------------------------------------------------
// Añadir fotos a una tarea ya completada
// ---------------------------------------------------------------------------
function pickAndUploadPhotos(occId, ctx, onChanged) {
  const maxPhotos = Number(ctx.state.features?.max_photos_per_task || 6);
  const maxBytes = Number(ctx.state.features?.max_photo_bytes || 10 * 1024 * 1024);
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.setAttribute('capture', 'environment');
  input.className = 'hidden-input';
  input.addEventListener('cancel', () => input.remove());
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const picked = Array.from(input.files || []);
    input.remove();
    if (!picked.length) return;
    const accepted = [];
    for (const file of picked) {
      if (accepted.length >= maxPhotos) { toast(`Máximo ${maxPhotos} fotos por tarea`, 'error'); break; }
      if (!isProbablyImageFile(file)) { toast(`«${file.name}» no es una imagen`, 'error'); continue; }
      accepted.push(file);
    }
    if (!accepted.length) return;
    toast(accepted.length > 1 ? `Preparando ${accepted.length} fotos…` : 'Preparando foto…', '', 1800);
    try {
      const fd = await prepareUploadFormData(accepted, maxBytes);
      await upload(`/occurrences/${occId}/photos`, fd);
      toast(accepted.length > 1 ? 'Fotos añadidas' : 'Foto añadida', 'success');
      await onChanged();
    } catch (err) {
      toast(errorMessage(err), 'error', 6000);
    }
  });
  input.click();
}

// ---------------------------------------------------------------------------
// Visor de una foto
// ---------------------------------------------------------------------------
async function openPhotoModal(occId, photoId, ctx, onChanged) {
  let occ;
  try {
    occ = (await get(`/occurrences/${occId}`)).occurrence;
  } catch (err) {
    toast(errorMessage(err), 'error');
    return;
  }
  const photo = (occ.photos || []).find((p) => p.id === Number(photoId));
  if (!photo) {
    toast('La foto ya no está disponible', 'error');
    await onChanged();
    return;
  }
  const me = ctx.state.user;
  const canDelete = me.role === 'admin' || (photo.uploader_id === me.id && occ.can_add_photo);
  const modal = openModal({
    title: esc(occ.task_title),
    size: 'modal-lg',
    body: `
      <div class="photo-viewer">${photoImgHtml(photo, occ.task_title)}</div>
      <div class="photo-meta small muted">
        Subida por <b>${esc(photo.uploader_name)}</b> · ${esc(fmtDateTime(photo.created_at))}${(occ.photos || []).length > 1 ? ` · ${occ.photos.length} fotos en esta tarea` : ''}
      </div>`,
    foot: `${canDelete ? `<button type="button" class="btn btn-danger" data-delete-photo>${icon('trash', 'icon-sm')} Eliminar foto</button>` : ''}
           <button type="button" class="btn btn-ghost" data-modal-close>Cerrar</button>`,
  });
  const delBtn = modal.$('[data-delete-photo]');
  if (delBtn) {
    delBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Eliminar foto',
        message: '¿Seguro que quieres eliminar esta foto? No se puede deshacer.',
        confirmText: 'Eliminar',
        danger: true,
      });
      if (!ok) return;
      delBtn.disabled = true;
      try {
        await del(`/occurrences/${occId}/photos/${photo.id}`);
        toast('Foto eliminada');
        modal.close();
        await onChanged();
      } catch (err) {
        toast(errorMessage(err), 'error');
        delBtn.disabled = false;
      }
    });
  }
}

export function bindOccurrenceActions(root, ctx, onChanged) {
  if (root.dataset.occBound === '1') return;
  root.dataset.occBound = '1';
  root.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-action]');
    if (!btn || !root.contains(btn)) return;
    const occEl = btn.closest('[data-occ]');
    if (!occEl) return;
    const id = occEl.dataset.occ;
    const action = btn.dataset.action;
    if (action === 'reassign') {
      openReassignModal(occEl, ctx, onChanged);
      return;
    }
    if (action === 'photo') {
      openPhotoModal(id, btn.dataset.photoId, ctx, onChanged);
      return;
    }
    if (action === 'complete') {
      openCompleteModal(occEl, ctx, onChanged);
      return;
    }
    if (action === 'add-photo') {
      pickAndUploadPhotos(id, ctx, onChanged);
      return;
    }
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      let toastMsg = '';
      if (action === 'undo') {
        await post(`/occurrences/${id}/uncomplete`, {});
        toast('Tarea desmarcada');
      } else if (action === 'skip') {
        await post(`/occurrences/${id}/skip`, { skipped: true });
        toast('Tarea omitida');
      } else if (action === 'unskip') {
        await post(`/occurrences/${id}/skip`, { skipped: false });
        toast('Tarea reactivada');
      } else {
        return;
      }
      await onChanged();
    } catch (err) {
      toast(errorMessage(err), 'error');
      btn.disabled = false;
    }
  });
}

export function openReassignModal(occEl, ctx, onChanged) {
  const occId = occEl.dataset.occ;
  const currentAssignee = Number(occEl.dataset.assignee);
  const active = (ctx.state.users || []).filter((u) => u.active && u.role !== 'viewer');
  const options = active.map((u) => `<option value="${u.id}" ${u.id === currentAssignee ? 'selected' : ''}>${esc(u.name)}</option>`).join('');
  const modal = openModal({
    title: 'Reasignar tarea',
    size: 'modal-sm',
    body: `
      <div class="stack">
        <p class="muted small">${esc(occEl.dataset.title || 'Tarea')}</p>
        <div class="field">
          <label class="field-label" for="reassign-select">Nuevo responsable</label>
          <select id="reassign-select" class="select">${options}</select>
        </div>
        <p class="field-hint">Solo cambia esta aparición concreta; la rotación de la tarea no se modifica.</p>
      </div>`,
    foot: `<button type="button" class="btn btn-ghost" data-modal-close>Cancelar</button>
           <button type="button" class="btn btn-primary" data-reassign-ok>Reasignar</button>`,
  });
  const okBtn = modal.$('[data-reassign-ok]');
  okBtn.addEventListener('click', async () => {
    const select = modal.$('#reassign-select');
    const assigneeId = Number(select.value);
    if (assigneeId === currentAssignee) { modal.close(); return; }
    okBtn.disabled = true;
    try {
      await post(`/occurrences/${occId}/reassign`, { assignee_id: assigneeId });
      toast('Tarea reasignada');
      modal.close();
      await onChanged();
    } catch (err) {
      toast(errorMessage(err), 'error');
      okBtn.disabled = false;
    }
  });
}

// ---------------------------------------------------------------------------
// Modal con el detalle de un día (para el calendario)
// ---------------------------------------------------------------------------
export function openDayModal(dateIso, occurrences, ctx, reloadDay) {
  let current = occurrences;
  const modal = openModal({
    title: esc(fmtDayLong(dateIso)),
    size: '',
    body: `<div data-day-list></div>`,
  });
  const listEl = modal.$('[data-day-list]');

  function render(list) {
    current = list;
    if (!list.length) {
      listEl.innerHTML = '<div class="empty"><span class="empty-emoji">🌤️</span>No hay tareas programadas para este día.</div>';
      return;
    }
    const pending = list.filter((o) => o.status === 'pending');
    const others = list.filter((o) => o.status !== 'pending');
    let html = '';
    if (pending.length) {
      html += `<div class="occ-list">${pending.map((o) => occurrenceItemHtml(o)).join('')}</div>`;
    }
    if (others.length) {
      html += `${pending.length ? '<div class="divider"></div>' : ''}<div class="occ-list">${others.map((o) => occurrenceItemHtml(o)).join('')}</div>`;
    }
    listEl.innerHTML = html;
  }

  bindOccurrenceActions(listEl, ctx, async () => {
    const fresh = await reloadDay(dateIso);
    render(fresh);
  });
  render(current);
}
