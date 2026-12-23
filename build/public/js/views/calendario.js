// Vista de calendario mensual con historial y detalle por día
import { get, errorMessage } from '../api.js';
import {
  icon, esc, fmtMonth, fmtDayLong, parseISODate, toISODate, safeColor, WEEKDAYS, toast,
} from '../ui.js';
import { openDayModal } from '../components.js';

const state = { month: null };
let current = null;

export function resetCalendar() {
  state.month = null;
  current = null;
}

function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function daySummary(occs, dateIso, today) {
  const active = occs.filter((o) => o.status !== 'skipped');
  const done = active.filter((o) => o.status === 'done').length;
  const total = active.length;
  const pendingPast = occs.some((o) => o.status === 'pending' && dateIso < today);
  let cls = 'future';
  if (total > 0 && done === total) cls = 'all-done';
  else if (pendingPast) cls = 'missed';
  else if (dateIso < today) cls = 'missed';
  else if (dateIso === today) cls = done > 0 ? 'partial' : 'future';
  return { done, total, cls, skipped: occs.length - active.length };
}

function dayCellHtml(dateIso, occs, data, weekStart) {
  void weekStart;
  const today = data.today;
  const classes = ['cal-cell'];
  if (dateIso === today) classes.push('today');
  if (dateIso < today) classes.push('past');
  if (!occs.length) classes.push('no-tasks');
  const num = Number(dateIso.slice(8, 10));
  const summary = daySummary(occs, dateIso, today);
  let pill = '';
  if (summary.total > 0) {
    pill = `<span class="cal-pill ${summary.cls}">${summary.done}/${summary.total}</span>`;
  } else if (occs.length > 0) {
    pill = '<span class="cal-pill future">—</span>';
  }
  const shown = occs.slice(0, 7);
  const dots = shown.map((o) => {
    const cls = ['cal-dot'];
    if (o.status === 'done') cls.push('done');
    else if (o.status === 'skipped') cls.push('skipped');
    if (o.overdue) cls.push('overdue');
    return `<span class="${cls.join(' ')}" style="--dot-color:${safeColor(o.assignee_color)}"></span>`;
  }).join('');
  const extra = occs.length > shown.length ? `<span class="tiny muted">+${occs.length - shown.length}</span>` : '';
  const label = `${fmtDayLong(dateIso)}${summary.total > 0 ? `: ${summary.done} de ${summary.total} tareas hechas` : ': sin tareas'}`;
  return `
    <button type="button" class="${classes.join(' ')}" data-date="${dateIso}" aria-label="${esc(label)}" title="${esc(label)}">
      <span class="cal-daynum">${num}</span>
      ${pill}
      ${occs.length ? `<span class="cal-dots">${dots}${extra}</span>` : ''}
    </button>`;
}

function paint(viewEl, ctx, data) {
  void ctx;
  const weekStart = Number(ctx.state.household?.week_start ?? 0);
  const [year, month] = data.month.split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const first = new Date(year, month - 1, 1);
  const firstIso = (first.getDay() + 6) % 7; // 0 = lunes
  const leading = (firstIso - weekStart + 7) % 7;

  const headers = [];
  for (let i = 0; i < 7; i += 1) {
    headers.push(`<div class="cal-weekday">${WEEKDAYS[(weekStart + i) % 7]}</div>`);
  }
  const blanks = Array.from({ length: leading }, () => '<div class="cal-blank" aria-hidden="true"></div>').join('');
  let cells = '';
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateIso = `${data.month}-${String(day).padStart(2, '0')}`;
    cells += dayCellHtml(dateIso, (data.days && data.days[dateIso]) || [], data, weekStart);
  }
  const isCurrentMonth = data.month === data.today.slice(0, 7);

  viewEl.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Calendario</h1>
        <p class="page-sub">Historial de tareas: toca un día para ver quién hizo qué.</p>
      </div>
    </div>
    <div class="cal-toolbar">
      <div class="row">
        <button type="button" class="icon-btn" data-cal-nav="-1" aria-label="Mes anterior">${icon('left')}</button>
        <div class="cal-month">${esc(fmtMonth(data.month))}</div>
        <button type="button" class="icon-btn" data-cal-nav="1" aria-label="Mes siguiente">${icon('right')}</button>
      </div>
      ${isCurrentMonth ? '' : `<button type="button" class="btn btn-soft btn-sm" data-goto-current>${icon('calendar', 'icon-sm')} Mes actual</button>`}
    </div>
    <div class="card cal-card">
      <div class="cal-grid">
        ${headers.join('')}
        ${blanks}
        ${cells}
      </div>
    </div>
    <div class="cal-legend">
      <span><i style="background:var(--success-soft);box-shadow:inset 0 0 0 1px var(--success)"></i> Todo hecho</span>
      <span><i style="background:var(--warn-soft);box-shadow:inset 0 0 0 1px var(--warn)"></i> En curso</span>
      <span><i style="background:var(--danger-soft);box-shadow:inset 0 0 0 1px var(--danger)"></i> Quedó pendiente</span>
      <span><i style="background:var(--surface-3);box-shadow:inset 0 0 0 1px var(--border-strong)"></i> Próximamente</span>
      <span><i style="border-radius:50%;background:#6366f1"></i> Color = integrante</span>
    </div>`;
}

async function loadAndPaint(viewEl, ctx, monthParam) {
  const query = monthParam ? `?month=${encodeURIComponent(monthParam)}` : '';
  const data = await get(`/calendar${query}`);
  if (!viewEl.isConnected) return null;
  state.month = data.month === data.today.slice(0, 7) ? null : data.month;
  current = data;
  paint(viewEl, ctx, data);
  return data;
}

function bindOnce(viewEl, ctx) {
  if (viewEl.dataset.calBound === '1') return;
  viewEl.dataset.calBound = '1';
  viewEl.addEventListener('click', async (event) => {
    const navBtn = event.target.closest('[data-cal-nav]');
    if (navBtn && current) {
      const target = shiftMonth(current.month, Number(navBtn.dataset.calNav));
      try {
        await loadAndPaint(viewEl, ctx, target === current.today.slice(0, 7) ? null : target);
      } catch (err) { toast(errorMessage(err), 'error'); }
      return;
    }
    if (event.target.closest('[data-goto-current]')) {
      try { await loadAndPaint(viewEl, ctx, null); } catch (err) { toast(errorMessage(err), 'error'); }
      return;
    }
    const cell = event.target.closest('.cal-cell[data-date]');
    if (cell && current) {
      const dateIso = cell.dataset.date;
      openDayModal(dateIso, (current.days && current.days[dateIso]) || [], ctx, async (dayIso) => {
        const fresh = await loadAndPaint(viewEl, ctx, state.month);
        return (fresh && fresh.days && fresh.days[dayIso]) || [];
      });
    }
  });
}

export async function render(viewEl, ctx) {
  bindOnce(viewEl, ctx);
  viewEl.innerHTML = '<div class="loading-inline"><span class="spinner"></span> Cargando calendario…</div>';
  try {
    await loadAndPaint(viewEl, ctx, state.month);
  } catch (err) {
    viewEl.innerHTML = `<div class="card card-pad empty">${esc(errorMessage(err))}</div>`;
  }
}
