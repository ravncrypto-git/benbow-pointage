// Onglet Journée de la page Didier : frise des services d'une journée (0h → 4h le lendemain).
import { dayTimeline, parisDateKey } from './logic.js';

const dayFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short' });
const addDays = (key, n) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
/** Journée de travail en cours : avant 4h du matin, c'est encore la soirée de la veille. */
const workDayKey = () => parisDateKey(new Date(Date.now() - 4 * 3600000).toISOString());
const hourLabel = (min) => `${Math.floor(min / 60) % 24}h`;

export function initDay({ db, $, safely, escapeHtml, openShiftDialog, panels, BOSS }) {
  const day = { key: workDayKey(), req: 0, shifts: [] };

  panels.day = async () => {
    const token = ++day.req;
    const key = day.key;
    const label = dayFmt.format(new Date(`${key}T12:00:00Z`));
    $('#day-label').textContent = label.charAt(0).toUpperCase() + label.slice(1);
    let employees = [];
    const loaded = await safely(async () => {
      const [emps, shifts] = await Promise.all([
        db.listEmployees({ includeArchived: true }),
        db.listShifts({ from: `${addDays(key, -1)}T00:00:00Z`, to: `${addDays(key, 2)}T00:00:00Z` }),
      ]);
      employees = emps;
      day.shifts = shifts;
      return true;
    });
    if (token !== day.req) return;
    if (!loaded) { $('#day-timeline').innerHTML = '<p class="muted">Impossible de charger cette journée.</p>'; return; }
    const t = dayTimeline(day.shifts, employees, key);
    const pct = (min) => ((min - t.from) / (t.to - t.from)) * 100;
    const ticks = [];
    for (let m = t.from; m <= t.to; m += 240) ticks.push(`<span style="left:${pct(m)}%">${hourLabel(m)}</span>`);
    $('#day-timeline').innerHTML = `
      <div class="tl-axis">${ticks.join('')}</div>
      ${t.rows.map(({ employee, bars }) => `
        <div class="tl-row" data-emp="${escapeHtml(employee.id)}">
          <div class="tl-name"><span class="dot" style="background:${escapeHtml(employee.color)}"></span>${escapeHtml(employee.name)}</div>
          <div class="tl-track" style="background-size:${100 / ((t.to - t.from) / 120)}% 100%">
            ${bars.map((bar) => {
              const pause = bar.pauseFromMin === null ? ''
                : `<i class="tl-pause" style="left:${((bar.pauseFromMin - bar.startMin) / Math.max(1, bar.endMin - bar.startMin)) * 100}%"></i>`;
              return `<button class="tl-bar${bar.open ? ' open' : ''}" data-shift="${escapeHtml(bar.shift.id)}" title="${escapeHtml(bar.label)}"
                style="left:${pct(bar.startMin)}%;width:${Math.max(1, pct(bar.endMin) - pct(bar.startMin))}%;background:${escapeHtml(employee.color)}">${pause}</button>`;
            }).join('')}
          </div>
          <div class="tl-label muted small">${bars.length ? bars.map((bar) => escapeHtml(bar.label)).join('<br>') : 'repos'}</div>
        </div>`).join('')}`;
  };

  $('#day-timeline').addEventListener('click', (e) => {
    const btn = e.target.closest('.tl-bar');
    if (!btn) return;
    const shift = day.shifts.find((s) => s.id === btn.dataset.shift);
    if (shift) openShiftDialog({ shift, employeeId: shift.employee_id, onDone: () => panels.day(), actor: BOSS });
  });
  $('#day-prev').addEventListener('click', () => { day.key = addDays(day.key, -1); panels.day(); });
  $('#day-next').addEventListener('click', () => { day.key = addDays(day.key, 1); panels.day(); });
  $('#day-today').addEventListener('click', () => { day.key = workDayKey(); panels.day(); });
}
