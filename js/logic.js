// Logique pure : aucun accès réseau ni DOM. Testée avec `npm test`.

const TZ = 'Europe/Paris';
const FORGOTTEN_MINUTES = 16 * 60;
const MAX_MINUTES = 24 * 60;

const dateFmt = new Intl.DateTimeFormat('fr-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Durée en minutes (arrondie), ou null si le service est en cours. */
export function durationMinutes(shift) {
  if (!shift.end_at) return null;
  return Math.round((new Date(shift.end_at) - new Date(shift.start_at)) / 60000);
}

export function formatHM(minutes) {
  const m = Math.max(0, Math.round(minutes));
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
}

export function toDecimalHours(minutes) {
  return Math.round((minutes / 60) * 100) / 100;
}

/** "AAAA-MM-JJ" à Paris. */
export function parisDateKey(iso) {
  return dateFmt.format(new Date(iso));
}

/** "AAAA-MM" à Paris. */
export function parisMonthKey(iso) {
  return parisDateKey(iso).slice(0, 7);
}

/** "HH:MM" à Paris. */
export function parisTime(iso) {
  return timeFmt.format(new Date(iso));
}

/** "JJ/MM/AAAA" à Paris. */
export function parisDateFr(iso) {
  const [y, m, d] = parisDateKey(iso).split('-');
  return `${d}/${m}/${y}`;
}

/** Services dont l'arrivée tombe dans le mois (heure de Paris), triés par arrivée. */
export function shiftsInMonth(shifts, monthKey) {
  return shifts
    .filter((s) => parisMonthKey(s.start_at) === monthKey)
    .sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
}

/** Map employee_id -> { count, minutes } pour les services terminés du mois. */
export function monthTotals(shifts, monthKey) {
  const totals = new Map();
  for (const s of shiftsInMonth(shifts, monthKey)) {
    const d = durationMinutes(s);
    if (d === null) continue;
    const t = totals.get(s.employee_id) || { count: 0, minutes: 0 };
    t.count += 1;
    t.minutes += d;
    totals.set(s.employee_id, t);
  }
  return totals;
}

/** Service resté ouvert depuis plus de 16 h. */
export function isForgottenOpen(shift, now = new Date()) {
  if (shift.end_at) return false;
  return (now - new Date(shift.start_at)) / 60000 > FORGOTTEN_MINUTES;
}

/** Message d'erreur en français, ou null si le service est valide. */
export function validateShift({ start_at, end_at }) {
  if (!start_at || isNaN(new Date(start_at))) return "Il faut une heure d'arrivée.";
  if (!end_at) return null;
  if (isNaN(new Date(end_at))) return "L'heure de départ n'est pas valide.";
  const minutes = (new Date(end_at) - new Date(start_at)) / 60000;
  if (minutes <= 0) return "Le départ doit être après l'arrivée.";
  if (minutes > MAX_MINUTES) return 'Un service ne peut pas dépasser 24 h.';
  return null;
}

export function exportFileName(monthKey) {
  return `Benbow-heures-${monthKey}.xlsx`;
}

function sheetName(name, used) {
  let base = String(name).replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Employé';
  let candidate = base;
  for (let i = 2; used.has(candidate.toLowerCase()) || candidate.toLowerCase() === 'totaux'; i++) {
    candidate = `${base.slice(0, 31 - String(i).length - 1)} ${i}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Feuilles de l'export mensuel : [{ name, rows }].
 * Totaux = employés actifs + archivés ayant travaillé ce mois ; une feuille par employé ayant ≥ 1 service.
 */
export function buildExportSheets(employees, shifts, monthKey) {
  const monthShifts = shiftsInMonth(shifts, monthKey);
  const totals = monthTotals(shifts, monthKey);
  const worked = new Set(monthShifts.map((s) => s.employee_id));
  const listed = employees
    .filter((e) => !e.archived || worked.has(e.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));

  const totauxRows = [['Employé', 'Nb de services', 'Heures (hh:mm)', 'Heures (décimal)']];
  for (const e of listed) {
    const t = totals.get(e.id) || { count: 0, minutes: 0 };
    totauxRows.push([e.name, t.count, formatHM(t.minutes), toDecimalHours(t.minutes)]);
  }

  const used = new Set();
  const sheets = [{ name: 'Totaux', rows: totauxRows }];
  for (const e of listed.filter((e) => worked.has(e.id))) {
    const rows = [['Date', 'Arrivée', 'Départ', 'Durée']];
    for (const s of monthShifts.filter((s) => s.employee_id === e.id)) {
      const d = durationMinutes(s);
      rows.push([
        parisDateFr(s.start_at),
        parisTime(s.start_at),
        s.end_at ? parisTime(s.end_at) : 'en cours',
        d === null ? '' : formatHM(d),
      ]);
    }
    const t = totals.get(e.id) || { minutes: 0 };
    rows.push(['Total', '', '', formatHM(t.minutes)]);
    sheets.push({ name: sheetName(e.name, used), rows });
  }
  return sheets;
}

/** Les 7 jours ("AAAA-MM-JJ") du lundi au dimanche de la semaine contenant dateKey. */
export function weekDays(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  const monday = d - ((base.getUTCDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(y, m - 1, monday + i)).toISOString().slice(0, 10));
}

/** Résumé d'une semaine : heures par jour (services terminés), services en cours signalés. */
export function weekSummary(shifts, dayKeys) {
  const days = dayKeys.map((key) => ({ key, minutes: 0, count: 0, open: false }));
  const byKey = new Map(days.map((d) => [d.key, d]));
  let count = 0;
  for (const s of shifts) {
    const day = byKey.get(parisDateKey(s.start_at));
    if (!day) continue;
    day.count += 1;
    const d = durationMinutes(s);
    if (d === null) { day.open = true; continue; }
    day.minutes += d;
    count += 1;
  }
  return {
    days,
    totalMinutes: days.reduce((t, d) => t + d.minutes, 0),
    count,
  };
}

/** Arrondit à la demi-heure la plus proche (18h14 → 18h00, 18h15 → 18h30). */
export function roundToHalfHour(date) {
  const step = 30 * 60000;
  return new Date(Math.round(date.getTime() / step) * step);
}
