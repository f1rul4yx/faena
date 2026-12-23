// Vista "Hoy": tareas del día seleccionado, atrasadas y progreso de la familia
import { get, errorMessage } from '../api.js';
import {
  icon, esc, avatarHtml, toast, relDayLabel, fmtDayLong, addDaysIso, fmtShortDate, safeColor,
} from '../ui.js';
import { occurrenceItemHtml, bindOccurrenceActions } from '../components.js';

const state = { date: null };

export function resetHoy() {
  state.date = null;
}

function statusRank(occ) {
  return { pending: 0, done: 1, skipped: 2 }[occ.status] ?? 3;
}

function sortItems(items) {
  return items.slice().sort((a, b) => statusRank(a) - statusRank(b) || a.id - b.id);
}

function counts(items) {
  const active = items.filter((o) => o.status !== 'skipped');
  return { done: active.filter((o) => o.status === 'done').length, total: active.length };
}

function groupByAssignee(items, members) {
  const order = members.map((m) => m.user_id);
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.assignee_id)) groups.set(item.assignee_id, []);
    groups.get(item.assignee_id).push(item);
  }
  return Array.from(groups.entries())
    .map(([userId, list]) => ({ userId, items: sortItems(list) }))
    .sort((a, b) => {
      const ia = order.indexOf(a.userId);
      const ib = order.indexOf(b.userId);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
}

function memberStripHtml(data, me) {
  return data.members.map((m) => {
    const complete = m.assigned > 0 && m.done === m.assigned;
    const pct = m.assigned > 0 ? Math.round((m.done / m.assigned) * 100) : 0;
    const color = safeColor(m.color);
    const nums = m.assigned > 0 ? `${m.done}/${m.assigned}` : '—';
    return `
      <div class="member-progress ${m.user_id === me.id ? 'me' : ''} ${complete ? 'complete' : ''}" title="${esc(`${m.name}: ${m.done} de ${m.assigned} tareas hechas`)}">
        <div class="member-progress-top">
          ${avatarHtml({ name: m.name, color, emoji: m.emoji }, 'avatar-sm')}
          <span class="member-progress-name">${esc(m.name)}${m.user_id === me.id ? ' <span class="muted">(tú)</span>' : ''}</span>
          <span class="member-progress-nums">${nums}</span>
        </div>
        <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${m.assigned || 0}" aria-valuenow="${m.done}">
          <div class="progress-bar" style="width:${pct}%;--bar-color:${color}"></div>
        </div>
      </div>`;
  }).join('');
}

function groupHtml(user, items, me, users) {
  const c = counts(items);
  const complete = c.total > 0 && c.done === c.total;
  const first = items[0] || {};
  // Si la lista de usuarios en memoria aún no incluye a esta persona, usamos los datos de la propia tarea
  const info = users.find((u) => u.id === user.id) || {
    name: first.assignee_name || '?',
    color: first.assignee_color,
    emoji: first.assignee_emoji,
  };
  return `
    <div class="group">
      <div class="group-head">
        ${avatarHtml(info, 'avatar-sm')}
        <span class="group-title">${esc(info.name)}${user.id === me.id ? ' <span class="muted">(tú)</span>' : ''}</span>
        <span class="group-count">${c.total > 0 ? `${c.done}/${c.total}${complete ? ' ✓' : ''}` : '—'}</span>
      </div>
      <div class="occ-list">${items.map((o) => occurrenceItemHtml(o, { showAssignee: false })).join('')}</div>
    </div>`;
}

export async function render(viewEl, ctx) {
  viewEl.innerHTML = '<div class="loading-inline"><span class="spinner"></span> Cargando el día…</div>';
  let data = null;
  try {
    data = await get(`/overview${state.date ? `?date=${state.date}` : ''}`);
  } catch (err) {
    viewEl.innerHTML = `<div class="card card-pad empty">${esc(errorMessage(err))}</div>`;
    return;
  }
  if (!viewEl.isConnected) return;
  state.date = data.date === data.today ? null : data.date;
  if (ctx.state) ctx.state.today = data.today;

  const reload = async (dateOverride) => {
    if (!viewEl.isConnected) return;
    const target = dateOverride === undefined ? state.date : dateOverride;
    try {
      const fresh = await get(`/overview${target ? `?date=${target}` : ''}`);
      if (!viewEl.isConnected) return;
      state.date = fresh.date === fresh.today ? null : fresh.date;
      paint(viewEl, ctx, fresh, reload);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  bindOccurrenceActions(viewEl, ctx, async () => { await reload(); });
  paint(viewEl, ctx, data, reload);
}

function paint(viewEl, ctx, data, reload) {
  const me = ctx.state.user;
  const users = ctx.state.users || [];
  const today = data.today;
  const isToday = data.date === today;
  const items = data.items || [];
  const overdue = data.overdue || [];

  const pendingCount = items.filter((o) => o.status === 'pending' && o.assignee_id === me.id).length;

  let html = `
    <div class="card day-nav">
      <button type="button" class="icon-btn" data-day="-1" aria-label="Día anterior">${icon('left')}</button>
      <div class="day-nav-center">
        <div class="day-title">${isToday ? 'Hoy' : esc(relDayLabel(data.date, today))}</div>
        <div class="day-sub">${esc(fmtDayLong(data.date))}</div>
      </div>
      <button type="button" class="icon-btn" data-day="1" aria-label="Día siguiente">${icon('right')}</button>
      ${isToday ? '' : '<button type="button" class="btn btn-soft btn-sm" data-goto-today>Hoy</button>'}
    </div>
    <div class="family-strip">${memberStripHtml(data, me)}</div>`;

  if (overdue.length) {
    html += `
      <div class="section-head">
        <div>
          <div class="section-title">${icon('clock', 'icon-sm')} Atrasadas <span class="pill pill-danger">${overdue.length}</span></div>
          <div class="section-sub">Pendientes de días anteriores</div>
        </div>
      </div>
      <div class="occ-list" data-overdue-list>
        ${overdue.map((o) => occurrenceItemHtml(o, { dateLabel: fmtShortDate(o.due_date) })).join('')}
      </div>`;
  }

  if (!items.length) {
    html += `<div class="card card-pad empty mt-16"><span class="empty-emoji">🏖️</span>No hay tareas programadas para este día.</div>`;
  } else if (me.role === 'viewer') {
    html += `
      <div class="section-head">
        <div>
          <div class="section-title">Tareas del día</div>
          <div class="section-sub">Solo lectura: puedes ver el progreso de todos</div>
        </div>
      </div>`;
    const groups = groupByAssignee(items, data.members);
    html += groups.map((g) => {
      const list = g.items;
      return groupHtml({ id: g.userId }, list, me, users);
    }).join('');
  } else {
    const mine = sortItems(items.filter((o) => o.assignee_id === me.id));
    const others = items.filter((o) => o.assignee_id !== me.id);
    const c = counts(mine);
    html += `
      <div class="section-head">
        <div>
          <div class="section-title">Mis tareas</div>
          <div class="section-sub">${pendingCount === 0 && c.total > 0 ? '¡Todo hecho por tu parte! 🎉' : c.total > 0 ? `${c.done} de ${c.total} completadas` : 'Sin tareas asignadas'}</div>
        </div>
      </div>`;
    if (mine.length) {
      html += `<div class="occ-list">${mine.map((o) => occurrenceItemHtml(o, { showAssignee: false })).join('')}</div>`;
    } else {
      html += `<div class="card card-pad empty"><span class="empty-emoji">🎉</span>No tienes tareas asignadas para este día.</div>`;
    }
    if (others.length) {
      html += `
        <div class="section-head">
          <div>
            <div class="section-title">Los demás</div>
            <div class="section-sub">Así va el resto de la casa</div>
          </div>
        </div>`;
      const groups = groupByAssignee(others, data.members);
      html += groups.map((g) => groupHtml({ id: g.userId }, g.items, me, users)).join('');
    }
  }

  viewEl.innerHTML = html;

  viewEl.querySelectorAll('[data-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const delta = Number(btn.dataset.day);
      const next = addDaysIso(data.date, delta);
      reload(next === today ? null : next);
    });
  });
  const todayBtn = viewEl.querySelector('[data-goto-today]');
  if (todayBtn) todayBtn.addEventListener('click', () => reload(null));
}
