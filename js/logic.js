// Logique pure : aucun accès réseau ni DOM. Testée avec `npm test`.

const TZ = 'Europe/Paris';
const FORGOTTEN_MINUTES = 16 * 60;
const MAX_MINUTES = 24 * 60;

const dateFmt = new Intl.DateTimeFormat('fr-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Durée travaillée en minutes (pause déduite), ou null si le service est en cours. */
export function durationMinutes(shift) {
  if (!shift.end_at) return null;
  const span = Math.round((new Date(shift.end_at) - new Date(shift.start_at)) / 60000);
  return Math.max(0, span - (shift.pause_minutes || 0));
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
export function validateShift({ start_at, end_at, pause_minutes = 0 }) {
  if (!start_at || isNaN(new Date(start_at))) return "Il faut une heure d'arrivée.";
  if (!end_at) return null;
  if (isNaN(new Date(end_at))) return "L'heure de départ n'est pas valide.";
  const minutes = (new Date(end_at) - new Date(start_at)) / 60000;
  if (minutes <= 0) return "Le départ doit être après l'arrivée.";
  if (minutes > MAX_MINUTES) return 'Un service ne peut pas dépasser 24 h.';
  if (!(pause_minutes >= 0) || pause_minutes >= minutes) return 'La pause doit être plus courte que le service.';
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

// ---------- Calendrier (dates "AAAA-MM-JJ" à Paris) ----------
const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTH_NAMES = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

function keyParts(key) { return key.split('-').map(Number); }
function addDaysKey(key, n) {
  const [y, m, d] = keyParts(key);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function keyToFr(key) { const [y, m, d] = key.split('-'); return `${d}/${m}/${y}`; }
function dayOfWeek(key) { const [y, m, d] = keyParts(key); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }
function lastDayOfMonth(monthKey) { const [y, m] = keyParts(monthKey); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); }

/** Numéro de semaine ISO (S1 = semaine du premier jeudi de l'année). */
function isoWeek(key) {
  const [y, m, d] = keyParts(key);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + 3 - ((t.getUTCDay() + 6) % 7));
  const jan4 = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
}

const partsFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
function parisOffsetMinutes(ms) {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
  return Math.round((asUtc - Math.floor(ms / 60000) * 60000) / 60000);
}
/** Instant (ms) correspondant à une heure locale de Paris. */
function parisLocalMs(key, h, min) {
  const [y, m, d] = keyParts(key);
  const guess = Date.UTC(y, m - 1, d, h, min);
  const first = guess - parisOffsetMinutes(guess) * 60000;
  return guess - parisOffsetMinutes(first) * 60000;
}

const holidayCache = new Map();
/** Jours fériés français (métropole) de l'année, en "AAAA-MM-JJ". */
export function frenchHolidays(year) {
  if (holidayCache.has(year)) return holidayCache.get(year);
  // Dimanche de Pâques (algorithme de Meeus/Jones/Butcher)
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  const easter = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const set = new Set([
    ...['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'].map((md) => `${year}-${md}`),
    addDaysKey(easter, 1),  // lundi de Pâques
    addDaysKey(easter, 39), // Ascension
    addDaysKey(easter, 50), // lundi de Pentecôte
  ]);
  holidayCache.set(year, set);
  return set;
}
const isHoliday = (key) => frenchHolidays(Number(key.slice(0, 4))).has(key);

function overlapMinutes(shift, fromMs, toMs) {
  const a = Math.max(new Date(shift.start_at).getTime(), fromMs);
  const b = Math.min(new Date(shift.end_at).getTime(), toMs);
  return Math.max(0, (b - a) / 60000);
}
function eachKey(fromKey, toKey, fn) {
  for (let k = fromKey; k <= toKey; k = addDaysKey(k, 1)) fn(k);
}

/** Minutes travaillées entre 22h et 7h (heure de Paris). */
export function nightMinutes(shift) {
  if (!shift.end_at) return 0;
  let t = 0;
  eachKey(addDaysKey(parisDateKey(shift.start_at), -1), parisDateKey(shift.end_at), (k) => {
    t += overlapMinutes(shift, parisLocalMs(k, 22, 0), parisLocalMs(addDaysKey(k, 1), 7, 0));
  });
  return Math.round(t);
}
function minutesOnDays(shift, predicate) {
  if (!shift.end_at) return 0;
  let t = 0;
  eachKey(parisDateKey(shift.start_at), parisDateKey(shift.end_at), (k) => {
    if (predicate(k)) t += overlapMinutes(shift, parisLocalMs(k, 0, 0), parisLocalMs(addDaysKey(k, 1), 0, 0));
  });
  return Math.round(t);
}
/** Minutes travaillées un dimanche. */
export const sundayMinutes = (shift) => minutesOnDays(shift, (k) => dayOfWeek(k) === 0);
/** Minutes travaillées un jour férié. */
export const holidayMinutes = (shift) => minutesOnDays(shift, isHoliday);

// ---------- Export Excel ----------
const WEEKLY_LIMIT_MINUTES = 35 * 60;

/**
 * Feuilles de l'export mensuel : [{ name, rows }].
 * Totaux, Par semaine, une feuille par employé ayant au moins un service, Infos.
 * `shifts` peut déborder du mois : seules les semaines entières s'en servent.
 */
export function buildExportSheets(employees, shifts, monthKey, now = new Date()) {
  const dec = toDecimalHours;
  const monthShifts = shiftsInMonth(shifts, monthKey);
  const worked = new Set(monthShifts.map((s) => s.employee_id));
  const listed = employees
    .filter((e) => !e.archived || worked.has(e.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const withShifts = listed.filter((e) => worked.has(e.id));

  // Totaux
  const totaux = [['Employé', 'Services', 'Jours travaillés', 'Heures (hh:mm)', 'Heures (décimal)', 'dont nuit 22h-7h', 'dont dimanche', 'dont jours fériés', 'Services en cours (non comptés)']];
  const sum = { count: 0, days: 0, minutes: 0, night: 0, sunday: 0, holiday: 0, open: 0 };
  for (const e of listed) {
    const st = { count: 0, days: new Set(), minutes: 0, night: 0, sunday: 0, holiday: 0, open: 0 };
    for (const s of monthShifts.filter((x) => x.employee_id === e.id)) {
      const d = durationMinutes(s);
      if (d === null) { st.open += 1; continue; }
      st.count += 1;
      st.days.add(parisDateKey(s.start_at));
      st.minutes += d;
      st.night += nightMinutes(s);
      st.sunday += sundayMinutes(s);
      st.holiday += holidayMinutes(s);
    }
    totaux.push([e.name, st.count, st.days.size, formatHM(st.minutes), dec(st.minutes), dec(st.night), dec(st.sunday), dec(st.holiday), st.open]);
    sum.count += st.count; sum.days += st.days.size; sum.minutes += st.minutes;
    sum.night += st.night; sum.sunday += st.sunday; sum.holiday += st.holiday; sum.open += st.open;
  }
  totaux.push(['TOTAL', sum.count, sum.days, formatHM(sum.minutes), dec(sum.minutes), dec(sum.night), dec(sum.sunday), dec(sum.holiday), sum.open]);

  // Par semaine : semaines civiles (lundi-dimanche) qui touchent le mois, comptées en entier
  const lastDay = lastDayOfMonth(monthKey);
  const mondays = [];
  for (let k = weekDays(`${monthKey}-01`)[0]; k <= lastDay; k = addDaysKey(k, 7)) mondays.push(k);
  const weekly = [['Employé', 'Semaine', 'Du', 'Au', 'Heures (décimal)', 'Au-delà de 35 h', 'Remarque']];
  for (const e of withShifts) {
    for (const monday of mondays) {
      const sunday = addDaysKey(monday, 6);
      const minutes = shifts
        .filter((s) => s.employee_id === e.id && s.end_at && parisDateKey(s.start_at) >= monday && parisDateKey(s.start_at) <= sunday)
        .reduce((t, s) => t + durationMinutes(s), 0);
      if (!minutes) continue;
      const straddles = monday.slice(0, 7) !== monthKey || sunday.slice(0, 7) !== monthKey;
      weekly.push([e.name, `S${isoWeek(monday)}`, keyToFr(monday), keyToFr(sunday), dec(minutes),
        dec(Math.max(0, minutes - WEEKLY_LIMIT_MINUTES)), straddles ? 'Semaine à cheval sur deux mois (semaine entière comptée)' : '']);
    }
  }

  const used = new Set(['par semaine', 'infos']);
  const sheets = [{ name: 'Totaux', rows: totaux }, { name: 'Par semaine', rows: weekly }];

  // Détail par employé
  for (const e of withShifts) {
    const rows = [['Date', 'Jour', 'Arrivée', 'Départ', 'Pause (min)', 'Durée (hh:mm)', 'Durée (décimal)', 'dont nuit 22h-7h', 'Dimanche / férié']];
    let minutes = 0, night = 0, pauses = 0;
    for (const s of monthShifts.filter((x) => x.employee_id === e.id)) {
      const key = parisDateKey(s.start_at);
      const d = durationMinutes(s);
      if (d === null) {
        rows.push([keyToFr(key), DAY_NAMES[dayOfWeek(key)], parisTime(s.start_at), 'en cours', '', '', '', '', '']);
        continue;
      }
      const n = nightMinutes(s);
      const flag = [holidayMinutes(s) ? 'Férié' : '', sundayMinutes(s) ? 'Dimanche' : ''].filter(Boolean).join(' + ');
      rows.push([keyToFr(key), DAY_NAMES[dayOfWeek(key)], parisTime(s.start_at), parisTime(s.end_at), s.pause_minutes || 0, formatHM(d), dec(d), dec(n), flag]);
      minutes += d; night += n; pauses += s.pause_minutes || 0;
    }
    rows.push(['Total', '', '', '', pauses, formatHM(minutes), dec(minutes), dec(night), '']);
    sheets.push({ name: sheetName(e.name, used), rows });
  }

  const [y, m] = keyParts(monthKey);
  sheets.push({ name: 'Infos', rows: [
    ['Benbow - relevé des heures'],
    ['Période', `${MONTH_NAMES[m - 1]} ${y}`],
    ['Généré le', `${parisDateFr(now.toISOString())} à ${parisTime(now.toISOString())}`],
    [],
    ['Règles de calcul'],
    ['Pointage', "« J'arrive », « Je pars » et les pauses sont notés à la minute près, sans arrondi."],
    ['Rattachement', "Un service compte pour le jour (et la semaine) de son arrivée, même s'il finit après minuit."],
    ['Pauses', 'Pauses déclarées par les employés, déduites des heures travaillées (pas des heures de nuit, dimanche et férié, faute de connaître leur moment).'],
    ['Heures de nuit', 'Heures de présence entre 22h et 7h.'],
    ['Dimanche / férié', 'Heures travaillées un dimanche ou un jour férié (jours fériés français).'],
    ['Au-delà de 35 h', 'Indicatif : heures au-delà de 35 h par semaine civile (lundi-dimanche), avant application de la convention collective.'],
    ['Services en cours', 'Services sans heure de départ : non comptés dans les totaux.'],
  ] });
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

/** Heure exacte à la minute : on retire seulement les secondes (18h14m59s → 18h14). */
export function toMinute(date) {
  return new Date(Math.floor(date.getTime() / 60000) * 60000);
}

// ---- Fiche d'heure individuelle (modèle du patron) ----
const hourFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
/** Heure de Paris en décimal : 18h30 -> 18.5. */
function parisDecimalHour(iso) {
  const p = Object.fromEntries(hourFmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return Math.round((Number(p.hour) + Number(p.minute) / 60) * 100) / 100;
}
/** Numéro de date Excel (jours depuis le 30/12/1899). */
function excelSerial(key) {
  const [y, m, d] = keyParts(key);
  return Date.UTC(y, m - 1, d) / 86400000 + 25569;
}
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);

/**
 * Une ligne par jour du mois : heure de début / fin (décimales), pause (h) = trous entre services,
 * total journalier (h). Jour sans service : REPOS. Service en cours : non compté.
 */
/**
 * Jours du mois d'un employé : { key, kind:'repos'|'open'|'worked', note, startIso, endIso, pauseMin, workedMin }.
 * Pause = temps entre la première arrivée et le dernier départ moins le temps travaillé.
 */
function monthDays(employee, shifts, monthKey) {
  const mine = shiftsInMonth(shifts.filter((s) => s.employee_id === employee.id), monthKey);
  const byDay = new Map();
  for (const s of mine) {
    const k = parisDateKey(s.start_at);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(s);
  }
  const days = [];
  for (let key = `${monthKey}-01`, last = lastDayOfMonth(monthKey); key <= last; key = addDaysKey(key, 1)) {
    const list = byDay.get(key) || [];
    if (!list.length) { days.push({ key, kind: 'repos', note: 'REPOS' }); continue; }
    const open = list.find((s) => !s.end_at);
    if (open) { days.push({ key, kind: 'open', note: `en cours depuis ${parisTime(open.start_at).replace(':', 'h')} (non compté)` }); continue; }
    const lastEnd = list.reduce((a, s) => (new Date(s.end_at) > new Date(a) ? s.end_at : a), list[0].end_at);
    const workedMin = list.reduce((a, s) => a + durationMinutes(s), 0); // pauses déjà déduites
    const span = Math.round((new Date(lastEnd) - new Date(list[0].start_at)) / 60000);
    days.push({
      key, kind: 'worked', startIso: list[0].start_at, endIso: lastEnd, pauseMin: span - workedMin, workedMin,
      note: list.length > 1 ? `${list.length} services` : '',
    });
  }
  return days;
}

export function buildTimesheet(employee, shifts, monthKey) {
  const [y, m] = keyParts(monthKey);
  const monthName = MONTH_NAMES[m - 1];
  const days = monthDays(employee, shifts, monthKey).map((d) => {
    const serial = excelSerial(d.key);
    if (d.kind !== 'worked') return { serial, start: null, end: null, pause: null, total: 0, note: d.note };
    return {
      serial, start: parisDecimalHour(d.startIso), end: parisDecimalHour(d.endIso),
      pause: toDecimalHours(d.pauseMin), total: toDecimalHours(d.workedMin), note: d.note,
    };
  });
  const total = Math.round(days.reduce((a, d) => a + d.total, 0) * 100) / 100;
  const label = `${cap(monthName)} ${y}`;
  const who = employee.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\/:*?"<>|]/g, '').toUpperCase();
  return { sheetName: label, title: `Mois de ${monthName.toUpperCase()}`, fileName: `Fiche d'heure ${who} - ${label}.xlsx`, days, total };
}

/** Pause totale (min) une fois la pause en cours terminée à `now` (à la minute près). */
export function pauseAfterResume(shift, now = new Date()) {
  const base = shift.pause_minutes || 0;
  if (!shift.pause_started_at) return base;
  const running = Math.max(0, (now - new Date(shift.pause_started_at)) / 60000);
  return base + Math.round(running);
}

/** Texte de la notification « service en cours » (null si pas de service ouvert). */
export function serviceNotification(shift) {
  if (!shift || shift.end_at) return null;
  const start = parisTime(shift.start_at);
  if (shift.pause_started_at) {
    return { title: `En pause depuis ${parisTime(shift.pause_started_at)}`, body: `Service commencé à ${start}. Pense à « Reprendre » en revenant.` };
  }
  const p = shift.pause_minutes || 0;
  const pause = p ? `Pause déjà prise : ${p < 60 ? `${p} min` : formatHM(p)}. ` : '';
  return { title: `En service depuis ${start}`, body: `${pause}Appuie pour ouvrir le pointage.` };
}

// ---- Signature des heures du mois ----

/** Ce que l'employé voit et signe : jours du mois en heures lisibles (Paris), total en minutes. */
export function timesheetSnapshot(employee, shifts, monthKey) {
  const raw = monthDays(employee, shifts, monthKey);
  const days = raw.map((d) => d.kind === 'worked'
    ? { date: d.key, start: parisTime(d.startIso), end: parisTime(d.endIso), pause_min: d.pauseMin, total_min: d.workedMin, note: d.note }
    : { date: d.key, start: null, end: null, pause_min: null, total_min: 0, note: d.note });
  return {
    month: monthKey, name: employee.name, days,
    total_min: days.reduce((a, d) => a + d.total_min, 0),
    open: raw.some((d) => d.kind === 'open'),
  };
}

/** Empreinte SHA-256 (hex) des heures signées ; le prénom n'en fait pas partie. */
export async function snapshotHash(snapshot) {
  const text = JSON.stringify({ month: snapshot.month, days: snapshot.days, total_min: snapshot.total_min });
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 'none' (pas signé), 'signed' (signature à jour) ou 'stale' (heures modifiées depuis). */
export function signatureState(signature, currentHash) {
  if (!signature) return 'none';
  return signature.snapshot_hash === currentHash ? 'signed' : 'stale';
}

const DAY_START_HOUR = 6;
const hh = (iso) => parisTime(iso).replace(':', 'h');

/**
 * Frise d'une journée (de 6h à 6h le lendemain, Paris). Positions en minutes depuis 6h.
 * Employés actifs, plus les archivés qui ont travaillé ce jour-là.
 */
export function dayTimeline(shifts, employees, dayKey, now = new Date()) {
  const t0 = parisLocalMs(dayKey, DAY_START_HOUR, 0);
  const t1 = parisLocalMs(addDaysKey(dayKey, 1), DAY_START_HOUR, 0);
  const rel = (ms) => Math.round((ms - t0) / 60000);
  const mine = shifts
    .filter((s) => { const ms = new Date(s.start_at).getTime(); return ms >= t0 && ms < t1; })
    .sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
  let from = 240, to = 1200;
  const rows = employees.map((employee) => {
    const bars = mine.filter((s) => s.employee_id === employee.id).map((s) => {
      const open = !s.end_at;
      const startMin = rel(new Date(s.start_at).getTime());
      const endMin = Math.max(startMin, rel(open ? now.getTime() : new Date(s.end_at).getTime()));
      const pause = s.pause_minutes ? ` · pause ${s.pause_minutes} min` : '';
      from = Math.min(from, Math.floor(startMin / 60) * 60);
      to = Math.max(to, Math.ceil(endMin / 60) * 60);
      return {
        shift: s, startMin, endMin, open,
        pauseFromMin: open && s.pause_started_at ? rel(new Date(s.pause_started_at).getTime()) : null,
        label: open ? `${hh(s.start_at)} → en cours` : `${hh(s.start_at)} → ${hh(s.end_at)}${pause} · ${formatHM(durationMinutes(s))}`,
      };
    });
    return { employee, bars };
  }).filter((r) => !r.employee.archived || r.bars.length);
  return { from: Math.max(0, from), to: Math.min(1440 * 2, to), rows };
}

export function defaultSignMessage(monthKey) {
  const [y, m] = keyParts(monthKey);
  return `Salut à tous, merci de vérifier et signer vos heures de ${MONTH_NAMES[m - 1]} ${y} sur le site. Didier`;
}

export function whatsappLink(message, url) {
  return `https://wa.me/?text=${encodeURIComponent(`${message}\n${url}`)}`;
}

/** Ligne ajoutée à la fiche Excel d'un employé qui a signé. */
export function signatureLine(name, signature) {
  const who = String(name).toUpperCase();
  const at = `${parisDateFr(signature.signed_at)} à ${parisTime(signature.signed_at).replace(':', 'h')}`;
  return `Signé électroniquement par ${who} le ${at} (réf. ${String(signature.id).slice(0, 8)})`;
}

/** Mois à faire signer par défaut : le mois précédent jusqu'au 9 du mois, ensuite le mois en cours. */
export function defaultSignMonth(now = new Date()) {
  const key = parisDateKey(now.toISOString());
  const [y, m, d] = keyParts(key);
  if (d >= 10) return key.slice(0, 7);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
