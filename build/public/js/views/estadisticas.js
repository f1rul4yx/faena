// Vista de estadísticas: ranking, gráfico diario y resumen por tarea
import { get, errorMessage } from '../api.js';
import {
  icon, esc, avatarHtml, safeColor, hexToRgba, toast, fmtShortDate,
} from '../ui.js';

const state = { period: 'week' };
const PERIODS = [
  ['week', 'Semana'],
  ['month', 'Mes'],
  ['all', 'Todo'],
];
const MEDALS = ['🥇', '🥈', '🥉'];

function pctText(rate) {
  return rate == null ? '—' : `${Math.round(rate * 100)}%`;
}

function rankHtml(index, member) {
  if (member.done > 0 && index < MEDALS.length) return MEDALS[index];
  return String(index + 1);
}

function leaderHtml(member, index, me) {
  const color = safeColor(member.color);
  const ratePct = member.rate == null ? 0 : Math.round(member.rate * 100);
  const meta = [
    `Hechas: <b>${member.done}</b>`,
    `A tiempo: ${member.on_time}`,
  ];
  if (member.late > 0) meta.push(`Tarde: ${member.late}`);
  if (member.overdue > 0) meta.push(`<span style="color:var(--danger)">Atrasadas: ${member.overdue}</span>`);
  if (member.skipped > 0) meta.push(`Omitidas: ${member.skipped}`);
  meta.push(`Cumplimiento: <b>${pctText(member.rate)}</b>`);
  const metaHtml = meta.map((item) => `<span>${item}</span>`).join('');
  return `
    <div class="leader-card ${index === 0 && member.done > 0 ? 'top' : ''}">
      <div class="rank" aria-hidden="true">${rankHtml(index, member)}</div>
      ${avatarHtml({ name: member.name, color, emoji: member.emoji }, 'avatar-md')}
      <div class="leader-info">
        <div class="leader-name-row">
          <span class="leader-name">${esc(member.name)}${member.user_id === me.id ? ' <span class="muted small">(tú)</span>' : ''}${member.active ? '' : ' <span class="pill pill-muted">Inactivo</span>'}</span>
          <span class="leader-points">${member.points}<small>pts</small></span>
        </div>
        <div class="leader-meta">${metaHtml}</div>
        <div class="progress leader-bar" title="Cumplimiento: ${pctText(member.rate)}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${ratePct}">
          <div class="progress-bar" style="width:${ratePct}%;--bar-color:${color}"></div>
        </div>
      </div>
    </div>`;
}

function barsHtml(daily, period) {
  if (!daily.length) return '';
  const cols = daily.map((d) => {
    const pct = d.total > 0 ? Math.round((d.done / d.total) * 100) : 0;
    const cls = d.total > 0 && d.done === d.total ? 'full' : (d.total === 0 ? 'empty' : '');
    const label = fmtShortDate(d.date);
    const tip = `${label}: ${d.done} de ${d.total} hechas`;
    return `
      <div class="bar-col" title="${esc(tip)}">
        <div class="bar-track"><div class="bar-fill ${cls}" style="height:${Math.max(pct, 3)}%"></div></div>
        <div class="bar-label">${Number(d.date.slice(8, 10))}</div>
      </div>`;
  }).join('');
  const note = period === 'all' ? 'Se muestran los últimos 30 días con actividad.' : 'Altura = porcentaje de tareas completadas cada día.';
  return `
    <div class="section-head">
      <div>
        <div class="section-title">${icon('chart', 'icon-sm')} Evolución diaria</div>
        <div class="section-sub">${note}</div>
      </div>
    </div>
    <div class="card card-pad"><div class="bars">${cols}</div></div>`;
}

function taskStatHtml(task) {
  const color = safeColor(task.color);
  const ratePct = task.rate == null ? 0 : Math.round(task.rate * 100);
  const meta = [`Hechas: ${task.done}`];
  if (task.late > 0) meta.push(`Tarde: ${task.late}`);
  if (task.overdue > 0) meta.push(`Atrasadas: ${task.overdue}`);
  if (task.skipped > 0) meta.push(`Omitidas: ${task.skipped}`);
  const metaHtml = meta.map((item) => `<span>${item}</span>`).join('');
  return `
    <div class="task-stat">
      <span class="task-emoji" style="background:${hexToRgba(color, 0.16)};width:38px;height:38px;font-size:1.2rem" aria-hidden="true">${esc(task.emoji || '✓')}</span>
      <div class="task-stat-body">
        <div class="task-stat-title">
          ${esc(task.title)}
          ${task.active ? '' : '<span class="pill pill-muted">Archivada</span>'}
          ${task.points ? `<span class="pill pill-primary">+${task.points} pts</span>` : ''}
        </div>
        <div class="occ-meta" style="margin-top:3px">${metaHtml}</div>
        <div class="progress" style="margin-top:6px" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${ratePct}">
          <div class="progress-bar" style="width:${ratePct}%;--bar-color:${color}"></div>
        </div>
      </div>
      <div class="task-stat-nums">${pctText(task.rate)}<small>${task.done}/${task.done + task.overdue}</small></div>
    </div>`;
}

function paint(viewEl, ctx, data) {
  const me = ctx.state.user;
  // Ajustamos el periodo activo por si el servidor normaliza algo
  const seg = PERIODS.map(([key, label]) =>
    `<button type="button" class="${data.period === key ? 'active' : ''}" data-period="${key}">${label}</button>`).join('');
  const totals = data.totals;
  const range = data.from === data.to ? fmtShortDate(data.from) : `${fmtShortDate(data.from)} – ${fmtShortDate(data.to)}`;

  let html = `
    <div class="page-head">
      <div>
        <h1 class="page-title">Estadísticas</h1>
        <p class="page-sub">Cómo va el reparto de tareas entre todos.</p>
      </div>
    </div>
    <div class="row-between wrap" style="margin-bottom:14px">
      <div class="segmented" role="tablist" aria-label="Periodo">${seg}</div>
      <span class="muted small">${esc(range)}</span>
    </div>
    <div class="stat-tiles">
      <div class="stat-tile primary"><div class="stat-tile-value">${totals.done}</div><div class="stat-tile-label">Tareas hechas</div></div>
      <div class="stat-tile"><div class="stat-tile-value">${pctText(totals.rate)}</div><div class="stat-tile-label">Cumplimiento</div></div>
      <div class="stat-tile ${totals.overdue > 0 ? 'danger' : 'success'}"><div class="stat-tile-value">${totals.overdue}</div><div class="stat-tile-label">Atrasadas</div></div>
      <div class="stat-tile"><div class="stat-tile-value">${totals.points}</div><div class="stat-tile-label">Puntos repartidos</div></div>
    </div>`;

  html += `
    <div class="section-head">
      <div>
        <div class="section-title">${icon('users', 'icon-sm')} Por integrante</div>
        <div class="section-sub">Ordenado por puntos conseguidos en el periodo</div>
      </div>
    </div>`;
  if (data.members.length) {
    html += `<div class="leader-list">${data.members.map((m, i) => leaderHtml(m, i, me)).join('')}</div>`;
  } else {
    html += '<div class="card card-pad empty"><span class="empty-emoji">📊</span>Todavía no hay tareas en este periodo.</div>';
  }

  html += barsHtml(data.daily || [], data.period);

  if (data.tasks.length) {
    html += `
      <div class="section-head">
        <div>
          <div class="section-title">${icon('tasks', 'icon-sm')} Por tarea</div>
          <div class="section-sub">Cumplimiento de cada tarea en el periodo</div>
        </div>
      </div>
      <div class="stack-sm">${data.tasks.map(taskStatHtml).join('')}</div>`;
  }

  html += `<p class="muted tiny mt-24">El cumplimiento se calcula como tareas hechas ÷ (hechas + atrasadas). Las tareas omitidas no cuentan.</p>`;
  viewEl.innerHTML = html;
}

async function loadAndPaint(viewEl, ctx, period) {
  const data = await get(`/stats?period=${encodeURIComponent(period)}`);
  if (!viewEl.isConnected) return;
  state.period = data.period;
  paint(viewEl, ctx, data);
}

function bindOnce(viewEl, ctx) {
  if (viewEl.dataset.statsBound === '1') return;
  viewEl.dataset.statsBound = '1';
  viewEl.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-period]');
    if (!btn) return;
    const period = btn.dataset.period;
    if (period === state.period) return;
    viewEl.style.opacity = '.55';
    try {
      await loadAndPaint(viewEl, ctx, period);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      viewEl.style.opacity = '';
    }
  });
}

export async function render(viewEl, ctx) {
  bindOnce(viewEl, ctx);
  viewEl.innerHTML = '<div class="loading-inline"><span class="spinner"></span> Calculando estadísticas…</div>';
  try {
    await loadAndPaint(viewEl, ctx, state.period);
  } catch (err) {
    viewEl.innerHTML = `<div class="card card-pad empty">${esc(errorMessage(err))}</div>`;
  }
}
