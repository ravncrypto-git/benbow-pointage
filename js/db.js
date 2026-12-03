// Accès aux données Supabase. Toutes les fonctions lèvent une Error en français en cas d'échec.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function check({ data, error }) {
  if (error) {
    console.error(error);
    if (error.code === '23505') throw new Error('Tu as déjà un service en cours.');
    if (error.code === '23514') throw new Error("Le départ doit être après l'arrivée.");
    throw new Error('Oups, problème de connexion. Réessaie dans un instant.');
  }
  return data;
}

async function log(actorName, action, shiftId, details) {
  // L'historique ne doit jamais bloquer l'action principale.
  const { error } = await sb.from('history').insert({ actor_name: actorName, action, shift_id: shiftId, details });
  if (error) console.error('historique', error);
}

// ---- Employés ----
export async function listEmployees({ includeArchived = false } = {}) {
  let q = sb.from('employees').select('id,name,color,archived').order('created_at').order('name');
  if (!includeArchived) q = q.eq('archived', false);
  return check(await q);
}

export async function addEmployee(name, color) {
  return check(await sb.from('employees').insert({ name, color }).select().single());
}

export async function updateEmployee(id, patch) {
  return check(await sb.from('employees').update(patch).eq('id', id).select().single());
}

/**
 * Supprime l'employé s'il n'a ni service ni signature ('deleted').
 * Sinon la base refuse (clé étrangère) : on le retire en gardant ses heures ('archived').
 */
export async function removeEmployee(id, actorName) {
  const emp = check(await sb.from('employees').select('id,name').eq('id', id).single());
  const { error } = await sb.from('employees').delete().eq('id', id);
  if (error && error.code !== '23503') check({ error });
  const deleted = !error;
  if (!deleted) check(await sb.from('employees').update({ archived: true }).eq('id', id));
  await log(actorName, 'employé', null, { employee_id: id, name: emp.name, deleted });
  return deleted ? 'deleted' : 'archived';
}

// ---- Services ----
const SHIFT_COLS = 'id,employee_id,start_at,end_at,pause_minutes,pause_started_at';

export async function listShifts({ from, to }) {
  return check(await sb.from('shifts').select(SHIFT_COLS).gte('start_at', from).lt('start_at', to).order('start_at'));
}

export async function getOpenShift(employeeId) {
  const rows = check(await sb.from('shifts').select(SHIFT_COLS).eq('employee_id', employeeId).is('end_at', null).limit(1));
  return rows[0] || null;
}

export async function clockIn(employeeId, actorName, startAt = new Date().toISOString()) {
  if (await getOpenShift(employeeId)) throw new Error('Tu as déjà un service en cours.');
  const shift = check(await sb.from('shifts').insert({ employee_id: employeeId, start_at: startAt }).select(SHIFT_COLS).single());
  await log(actorName, 'arrivée', shift.id, { employee_id: employeeId, after: shift });
  return shift;
}

export async function clockOut(shiftId, actorName, endAt = new Date().toISOString(), pause_minutes = 0) {
  const shift = check(await sb.from('shifts').update({ end_at: endAt, pause_minutes, pause_started_at: null, updated_at: new Date().toISOString() }).eq('id', shiftId).select(SHIFT_COLS).single());
  await log(actorName, 'départ', shift.id, { employee_id: shift.employee_id, after: shift });
  return shift;
}

// Pause : début (pause_started_at) puis reprise (durée ajoutée à pause_minutes).
export async function startPause(id, actorName, at = new Date().toISOString()) {
  const shift = check(await sb.from('shifts').update({ pause_started_at: at, updated_at: new Date().toISOString() }).eq('id', id).select(SHIFT_COLS).single());
  await log(actorName, 'pause', id, { employee_id: shift.employee_id, after: shift });
  return shift;
}

export async function endPause(id, pause_minutes, actorName) {
  const shift = check(await sb.from('shifts').update({ pause_minutes, pause_started_at: null, updated_at: new Date().toISOString() }).eq('id', id).select(SHIFT_COLS).single());
  await log(actorName, 'reprise', id, { employee_id: shift.employee_id, after: shift });
  return shift;
}

export async function createShift(employeeId, start_at, end_at, actorName, pause_minutes = 0) {
  const shift = check(await sb.from('shifts').insert({ employee_id: employeeId, start_at, end_at, pause_minutes }).select(SHIFT_COLS).single());
  await log(actorName, 'ajout', shift.id, { employee_id: employeeId, after: shift });
  return shift;
}

export async function updateShift(id, { start_at, end_at, pause_minutes = 0 }, actorName) {
  const before = check(await sb.from('shifts').select(SHIFT_COLS).eq('id', id).single());
  const shift = check(await sb.from('shifts').update({ start_at, end_at, pause_minutes, ...(end_at ? { pause_started_at: null } : {}), updated_at: new Date().toISOString() }).eq('id', id).select(SHIFT_COLS).single());
  await log(actorName, 'modification', id, { employee_id: shift.employee_id, before, after: shift });
  return shift;
}

export async function deleteShift(id, actorName) {
  const before = check(await sb.from('shifts').select(SHIFT_COLS).eq('id', id).single());
  check(await sb.from('shifts').delete().eq('id', id));
  await log(actorName, 'suppression', id, { employee_id: before.employee_id, before });
}

// ---- Historique ----
export async function listHistory(limit = 100) {
  return check(await sb.from('history').select('id,actor_name,action,shift_id,details,created_at').order('created_at', { ascending: false }).limit(limit));
}

export async function clearHistory(actorName) {
  check(await sb.from('history').delete().not('id', 'is', null));
  await log(actorName, 'vidage', null, null);
}

// ---- Codes et signatures (fonctions SQL de supabase/migration-signatures.sql) ----
// Les fonctions renvoient { ok, error } au lieu de lever : on transforme l'erreur métier ici.
async function rpc(name, args) {
  const data = check(await sb.rpc(name, args));
  if (!data?.ok) throw new Error(data?.error || 'Oups, problème de connexion. Réessaie dans un instant.');
  return data;
}

export async function pinStatus(owner) {
  return (await rpc('pin_status', { p_owner: owner })).exists;
}
export async function checkBossPin(pin) {
  await rpc('check_boss_pin', { p_pin: pin });
}
export async function setBossPin(oldPin, newPin) {
  await rpc('set_boss_pin', { p_old: oldPin, p_new: newPin });
}
export async function resetEmployeePin(bossPin, employeeId) {
  await rpc('reset_employee_pin', { p_boss_pin: bossPin, p_employee: employeeId });
}
export async function signMonth({ employeeId, pin, month, snapshot, totalHours, hash, png }) {
  const data = await rpc('sign_month', {
    p_employee: employeeId, p_pin: pin, p_month: month, p_snapshot: snapshot,
    p_total: totalHours, p_hash: hash, p_png: png, p_ua: navigator.userAgent,
  });
  return data.signature;
}

const SIG_COLS = 'id,employee_id,month,snapshot,total_hours,snapshot_hash,signature_png,signed_at';
export async function listSignatures({ month, employeeId } = {}) {
  let q = sb.from('signatures').select(SIG_COLS).order('signed_at', { ascending: false });
  if (month) q = q.eq('month', month);
  if (employeeId) q = q.eq('employee_id', employeeId);
  return check(await q);
}

export async function latestSignatureRequest() {
  const rows = check(await sb.from('signature_requests').select('id,month,message,created_at').order('created_at', { ascending: false }).limit(1));
  return rows[0] || null;
}
export async function createSignatureRequest(month, message, actorName) {
  const r = check(await sb.from('signature_requests').insert({ month, message }).select('id,month,message,created_at').single());
  await log(actorName, 'demande', null, { month });
  return r;
}
/** Retire toutes les demandes de signature (le bandeau disparaît chez tout le monde). Code Didier requis. */
export async function cancelSignatureRequests(bossPin) {
  await rpc('cancel_signature_requests', { p_boss_pin: bossPin });
}
