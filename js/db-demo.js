// Mode démo : même interface que db.js, données dans le localStorage du navigateur.
const KEY = 'benbow.demo';
const COLORS = [['Victor', '#3B82F6'], ['Josh', '#F97316'], ['Eliot', '#22C55E'], ['Noé', '#8B5CF6'], ['Geraldine', '#EC4899']];
let mem = null;
const DEMO_BOSS_PIN = 'didier123';

function load() {
  if (mem) return mem;
  try { mem = JSON.parse(localStorage.getItem(KEY)); } catch { mem = null; }
  if (!mem) {
    mem = { employees: COLORS.map(([name, color], i) => ({ id: `e${i + 1}`, name, color, archived: false, created_at: i })), shifts: [], history: [] };
  }
  // Code Didier de démo : didier123 (codes en clair : sans importance en démo).
  mem.pins ??= { boss: DEMO_BOSS_PIN };
  mem.pinFailures ??= [];
  mem.requests ??= [];
  mem.signatures ??= [];
  return mem;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* mémoire seule */ } }
const uid = () => Math.random().toString(36).slice(2, 10);
const clone = (x) => JSON.parse(JSON.stringify(x));
function log(actor_name, action, shift_id, details) {
  load().history.push({ id: uid(), actor_name, action, shift_id, details, created_at: new Date().toISOString() });
}
function find(id) {
  const s = load().shifts.find((x) => x.id === id);
  if (!s) throw new Error('Service introuvable.');
  return s;
}

export async function listEmployees({ includeArchived = false } = {}) {
  await simulate('listEmployees');
  return clone(load().employees.filter((e) => includeArchived || !e.archived));
}
export async function addEmployee(name, color) {
  await simulate('addEmployee');
  const e = { id: uid(), name, color, archived: false, created_at: Date.now() };
  load().employees.push(e); save(); return clone(e);
}
export async function updateEmployee(id, patch) {
  await simulate('updateEmployee');
  const e = load().employees.find((x) => x.id === id);
  Object.assign(e, patch); save(); return clone(e);
}
export async function listShifts({ from, to }) {
  await simulate('listShifts');
  return clone(load().shifts.filter((s) => s.start_at >= from && s.start_at < to)
    .sort((a, b) => a.start_at.localeCompare(b.start_at)));
}
export async function getOpenShift(employeeId) {
  await simulate('getOpenShift');
  return clone(load().shifts.find((s) => s.employee_id === employeeId && !s.end_at) || null);
}
export async function clockIn(employeeId, actorName, startAt = new Date().toISOString()) {
  await simulate('clockIn');
  if (await getOpenShift(employeeId)) throw new Error('Tu as déjà un service en cours.');
  const s = { id: uid(), employee_id: employeeId, start_at: startAt, end_at: null };
  load().shifts.push(s); log(actorName, 'arrivée', s.id, { employee_id: employeeId, after: clone(s) }); save();
  return clone(s);
}
export async function clockOut(shiftId, actorName, endAt = new Date().toISOString(), pause_minutes = 0) {
  await simulate('clockOut');
  const s = find(shiftId); s.end_at = endAt; s.pause_minutes = pause_minutes; s.pause_started_at = null;
  log(actorName, 'départ', s.id, { employee_id: s.employee_id, after: clone(s) }); save();
  return clone(s);
}
export async function startPause(id, actorName, at = new Date().toISOString()) {
  await simulate('startPause');
  const s = find(id); s.pause_started_at = at;
  log(actorName, 'pause', s.id, { employee_id: s.employee_id, after: clone(s) }); save();
  return clone(s);
}
export async function endPause(id, pause_minutes, actorName) {
  await simulate('endPause');
  const s = find(id); s.pause_minutes = pause_minutes; s.pause_started_at = null;
  log(actorName, 'reprise', s.id, { employee_id: s.employee_id, after: clone(s) }); save();
  return clone(s);
}
export async function createShift(employeeId, start_at, end_at, actorName, pause_minutes = 0) {
  await simulate('createShift');
  if (!end_at && (await getOpenShift(employeeId))) throw new Error('Tu as déjà un service en cours.');
  const s = { id: uid(), employee_id: employeeId, start_at, end_at, pause_minutes };
  load().shifts.push(s); log(actorName, 'ajout', s.id, { employee_id: employeeId, after: clone(s) }); save();
  return clone(s);
}
export async function updateShift(id, { start_at, end_at, pause_minutes = 0 }, actorName) {
  await simulate('updateShift');
  const s = find(id); const before = clone(s);
  if (!end_at && load().shifts.some((x) => x.id !== id && x.employee_id === s.employee_id && !x.end_at)) {
    throw new Error('Tu as déjà un service en cours.');
  }
  Object.assign(s, { start_at, end_at, pause_minutes }); if (end_at) s.pause_started_at = null;
  log(actorName, 'modification', id, { employee_id: s.employee_id, before, after: clone(s) }); save();
  return clone(s);
}
export async function deleteShift(id, actorName) {
  await simulate('deleteShift');
  const before = clone(find(id));
  mem.shifts = mem.shifts.filter((x) => x.id !== id);
  log(actorName, 'suppression', id, { employee_id: before.employee_id, before }); save();
}
export async function listHistory(limit = 100) {
  await simulate('listHistory');
  return clone(load().history.slice().reverse().slice(0, limit));
}

// ---- Simulation réseau (tests) : localStorage 'benbow.demo.sim' = {"latency":800,"fail":["deleteShift"]} ----
function simConfig() {
  try { return JSON.parse(localStorage.getItem('benbow.demo.sim')) || {}; } catch { return {}; }
}
async function simulate(name) {
  const { latency = 0, fail = [] } = simConfig();
  if (latency) await new Promise((r) => setTimeout(r, latency));
  if (fail.includes(name)) throw new Error('Oups, problème de connexion. Réessaie dans un instant.');
}

export async function clearHistory(actorName) {
  await simulate('clearHistory');
  load().history = [];
  log(actorName, 'vidage', null, null); save();
}

// ---- Codes et signatures (mêmes règles que supabase/migration-signatures.sql) ----
const BLOCK_MS = 15 * 60000;
function verifyPin(owner, pin) {
  const m = load();
  if (owner === 'boss') { if (typeof pin !== 'string' || pin.length < 6 || pin.length > 64) return 'Code incorrect.'; }
  else if (!/^[0-9]{4}$/.test(pin || '')) return 'Le code doit faire 4 chiffres.';
  const recent = m.pinFailures.filter((f) => f.owner === owner && Date.now() - f.at < BLOCK_MS);
  if (recent.length >= 5) return "Trop d'essais, réessaie dans 15 minutes.";
  if (m.pins[owner] !== pin) { m.pinFailures.push({ owner, at: Date.now() }); save(); return 'Code incorrect.'; }
  m.pinFailures = m.pinFailures.filter((f) => f.owner !== owner); save();
  return null;
}
function orThrow(err) { if (err) throw new Error(err); }

export async function pinStatus(owner) {
  await simulate('pinStatus');
  return Object.hasOwn(load().pins, owner);
}
export async function checkBossPin(pin) {
  await simulate('checkBossPin');
  orThrow(verifyPin('boss', pin));
}
export async function setBossPin(oldPin, newPin) {
  await simulate('setBossPin');
  orThrow(verifyPin('boss', oldPin));
  if (typeof newPin !== 'string' || newPin.length < 6 || newPin.length > 64) throw new Error('Le nouveau code doit faire au moins 6 caractères.');
  load().pins.boss = newPin; save();
}
export async function resetEmployeePin(bossPin, employeeId) {
  await simulate('resetEmployeePin');
  orThrow(verifyPin('boss', bossPin));
  const m = load();
  delete m.pins[employeeId];
  m.pinFailures = m.pinFailures.filter((f) => f.owner !== employeeId);
  log('Didier', 'code', null, { employee_id: employeeId }); save();
}
export async function signMonth({ employeeId, pin, month, snapshot, totalHours, hash, png }) {
  await simulate('signMonth');
  const m = load();
  const emp = m.employees.find((e) => e.id === employeeId);
  if (!emp) throw new Error('Employé introuvable.');
  if (!/^\d{4}-\d{2}$/.test(month || '')) throw new Error('Mois invalide.');
  if (!String(png || '').startsWith('data:image/png;base64,')) throw new Error('Signature invalide.');
  if (Object.hasOwn(m.pins, employeeId)) orThrow(verifyPin(employeeId, pin));
  else if (!/^[0-9]{4}$/.test(pin || '')) throw new Error('Le code doit faire 4 chiffres.');
  else m.pins[employeeId] = pin;
  const s = {
    id: `${uid()}${uid()}`, employee_id: employeeId, month, snapshot: clone(snapshot), total_hours: totalHours,
    snapshot_hash: hash, signature_png: png, user_agent: globalThis.navigator?.userAgent || '', signed_at: new Date().toISOString(),
  };
  m.signatures.push(s);
  log(emp.name, 'signature', null, { employee_id: employeeId, month }); save();
  return { id: s.id, signed_at: s.signed_at };
}
export async function listSignatures({ month, employeeId } = {}) {
  await simulate('listSignatures');
  return clone(load().signatures
    .filter((s) => (!month || s.month === month) && (!employeeId || s.employee_id === employeeId))
    .sort((a, b) => b.signed_at.localeCompare(a.signed_at)));
}
export async function latestSignatureRequest() {
  await simulate('latestSignatureRequest');
  const r = load().requests;
  return r.length ? clone(r[r.length - 1]) : null;
}
export async function createSignatureRequest(month, message, actorName) {
  await simulate('createSignatureRequest');
  const r = { id: uid(), month, message, created_at: new Date().toISOString() };
  load().requests.push(r);
  log(actorName, 'demande', null, { month }); save();
  return clone(r);
}
export async function cancelSignatureRequests(bossPin) {
  await simulate('cancelSignatureRequests');
  orThrow(verifyPin('boss', bossPin));
  const m = load();
  const last = m.requests[m.requests.length - 1];
  m.requests = [];
  log('Didier', 'annulation', null, { month: last?.month ?? null }); save();
}
/** Supprime l'employé s'il n'a ni service ni signature ('deleted'), sinon le retire en gardant ses heures ('archived'). */
export async function removeEmployee(id, actorName) {
  await simulate('removeEmployee');
  const m = load();
  const e = m.employees.find((x) => x.id === id);
  if (!e) throw new Error('Employé introuvable.');
  const used = m.shifts.some((s) => s.employee_id === id) || m.signatures.some((s) => s.employee_id === id);
  if (used) e.archived = true;
  else m.employees = m.employees.filter((x) => x.id !== id);
  log(actorName, 'employé', null, { employee_id: id, name: e.name, deleted: !used }); save();
  return used ? 'archived' : 'deleted';
}
