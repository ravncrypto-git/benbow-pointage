// Mode démo (mémoire seule dans Node) : mêmes règles que les fonctions Supabase.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as db from '../js/db-demo.js';

const sig = (pin, extra = {}) => ({ employeeId: 'e4', pin, month: '2026-11', snapshot: { month: '2026-11', days: [], total_min: 0 }, totalHours: 0, hash: 'h1', png: 'data:image/png;base64,AAAA', ...extra });

test('signature : premier code créé, puis vérifié', async () => {
  assert.equal(await db.pinStatus('e4'), false);
  await assert.rejects(db.signMonth(sig('12')), /4 chiffres/);
  const s = await db.signMonth(sig('1111'));
  assert.ok(s.id && s.signed_at);
  assert.equal(await db.pinStatus('e4'), true);
  await assert.rejects(db.signMonth(sig('2222')), /Code incorrect\./);
  await db.signMonth(sig('1111', { hash: 'h2' }));
  const list = await db.listSignatures({ month: '2026-11' });
  assert.equal(list.length, 2);
  assert.equal(list[0].snapshot_hash, 'h2'); // la plus récente d'abord
  assert.equal((await db.listSignatures({ employeeId: 'e4' })).length, 2);
  assert.equal((await db.listHistory())[0].action, 'signature');
});

test('réinitialisation du code par Didier', async () => {
  await assert.rejects(db.resetEmployeePin('faux-code', 'e4'), /Code incorrect\./);
  await db.resetEmployeePin('didier123', 'e4');
  assert.equal(await db.pinStatus('e4'), false);
  await db.signMonth(sig('3333')); // nouveau code choisi
  assert.equal((await db.listHistory()).some((h) => h.action === 'code'), true);
});

test('demandes de signature', async () => {
  assert.equal(await db.latestSignatureRequest(), null);
  await db.createSignatureRequest('2026-10', 'vieux', 'Didier');
  const r = await db.createSignatureRequest('2026-11', 'Signez svp', 'Didier');
  assert.equal(r.month, '2026-11');
  assert.equal((await db.latestSignatureRequest()).message, 'Signez svp');
  assert.equal((await db.listHistory())[0].action, 'demande');
});

test('annulation des demandes (code Didier requis)', async () => {
  await db.createSignatureRequest('2026-11', 'test', 'Didier');
  await assert.rejects(db.cancelSignatureRequests('mauvais1'), /Code incorrect\./);
  assert.notEqual(await db.latestSignatureRequest(), null);
  await db.cancelSignatureRequests('didier123');
  assert.equal(await db.latestSignatureRequest(), null);
  const h = (await db.listHistory())[0];
  assert.equal(h.action, 'annulation');
  assert.equal(h.details.month, '2026-11');
});

test('supprimer un employé : effacé s’il n’a rien, sinon retiré (heures gardées)', async () => {
  const neuf = await db.addEmployee('Test', '#000000');
  assert.equal(await db.removeEmployee(neuf.id, 'Didier'), 'deleted');
  assert.equal((await db.listEmployees({ includeArchived: true })).some((e) => e.id === neuf.id), false);
  const h = (await db.listHistory())[0];
  assert.equal(h.action, 'employé');
  assert.deepEqual([h.details.name, h.details.deleted], ['Test', true]);

  const ancien = await db.addEmployee('Ancien', '#000000');
  await db.createShift(ancien.id, '2026-11-02T17:00:00Z', '2026-11-02T22:00:00Z', 'Didier');
  assert.equal(await db.removeEmployee(ancien.id, 'Didier'), 'archived');
  const e = (await db.listEmployees({ includeArchived: true })).find((x) => x.id === ancien.id);
  assert.equal(e.archived, true);
  assert.equal((await db.listShifts({ from: '2026-11-01T00:00:00Z', to: '2026-12-01T00:00:00Z' })).some((s) => s.employee_id === ancien.id), true);

  // e4 a des signatures (tests précédents) : jamais effacé
  assert.equal(await db.removeEmployee('e4', 'Didier'), 'archived');
});

// En dernier : le blocage dure 15 minutes.
test('code Didier : bon, mauvais, blocage après 5 erreurs', async () => {
  assert.equal(await db.pinStatus('boss'), true);
  await db.checkBossPin('didier123');
  await assert.rejects(db.checkBossPin('mauvais1'), /Code incorrect\./);
  for (let i = 0; i < 4; i++) await db.checkBossPin('mauvais1').catch(() => {});
  await assert.rejects(db.checkBossPin('didier123'), /Trop d'essais, réessaie dans 15 minutes\./);
});

