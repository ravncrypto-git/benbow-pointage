import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  timesheetSnapshot, snapshotHash, signatureState, dayTimeline, defaultSignMessage, whatsappLink,
} from '../js/logic.js';

const noe = { id: 'n', name: 'Noé', color: '#8B5CF6', archived: false };
const josh = { id: 'j', name: 'Josh', color: '#F97316', archived: false };
const old = { id: 'o', name: 'Ancien', color: '#999999', archived: true };
const sh = (id, emp, start, end, extra = {}) => ({ id, employee_id: emp, start_at: start, end_at: end, pause_minutes: 0, pause_started_at: null, ...extra });

// 18:14 → 01:32 (Paris, UTC+1) le 3 novembre, pause 13 min
const nov3 = sh('a', 'n', '2026-11-03T17:14:00Z', '2026-11-04T00:32:00Z', { pause_minutes: 13 });

test('timesheetSnapshot : jour travaillé, jours REPOS, total', () => {
  const snap = timesheetSnapshot(noe, [nov3], '2026-11');
  assert.equal(snap.month, '2026-11');
  assert.equal(snap.name, 'Noé');
  assert.equal(snap.days.length, 30);
  assert.deepEqual(snap.days[2], { date: '2026-11-03', start: '18:14', end: '01:32', pause_min: 13, total_min: 425, note: '' });
  assert.deepEqual(snap.days[0], { date: '2026-11-01', start: null, end: null, pause_min: null, total_min: 0, note: 'REPOS' });
  assert.equal(snap.total_min, 425);
  assert.equal(snap.open, false);
});

test('timesheetSnapshot : service en cours signalé et non compté', () => {
  const snap = timesheetSnapshot(noe, [nov3, sh('b', 'n', '2026-11-10T17:00:00Z', null)], '2026-11');
  assert.equal(snap.open, true);
  assert.equal(snap.total_min, 425);
  assert.match(snap.days[9].note, /en cours/);
});

test('timesheetSnapshot : deux services le même jour, pause = trou', () => {
  const snap = timesheetSnapshot(noe, [
    sh('a', 'n', '2026-11-05T10:00:00Z', '2026-11-05T13:00:00Z'),
    sh('b', 'n', '2026-11-05T17:00:00Z', '2026-11-05T22:00:00Z', { pause_minutes: 10 }),
  ], '2026-11');
  assert.deepEqual(snap.days[4], { date: '2026-11-05', start: '11:00', end: '23:00', pause_min: 250, total_min: 470, note: '2 services' });
});

test('snapshotHash : stable, sensible aux heures, insensible au prénom', async () => {
  const a = timesheetSnapshot(noe, [nov3], '2026-11');
  const h = await snapshotHash(a);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(await snapshotHash(timesheetSnapshot(noe, [nov3], '2026-11')), h);
  assert.equal(await snapshotHash({ ...a, name: 'Noé B.' }), h);
  assert.notEqual(await snapshotHash({ ...a, total_min: 426 }), h);
});

test('signatureState', () => {
  assert.equal(signatureState(null, 'h'), 'none');
  assert.equal(signatureState({ snapshot_hash: 'h' }, 'h'), 'signed');
  assert.equal(signatureState({ snapshot_hash: 'x' }, 'h'), 'stale');
});

test('dayTimeline : barre d’un service du soir, en minutes depuis minuit', () => {
  const t = dayTimeline([sh('a', 'n', '2026-12-02T17:14:00Z', '2026-12-03T00:32:00Z', { pause_minutes: 13 })], [noe, josh], '2026-12-02');
  const bar = t.rows.find((r) => r.employee.id === 'n').bars[0];
  assert.equal(bar.startMin, 1094);
  assert.equal(bar.endMin, 1532);
  assert.equal(bar.open, false);
  assert.equal(bar.label, '18h14 → 01h32 · pause 13 min · 7h05');
  assert.deepEqual(t.rows.find((r) => r.employee.id === 'j').bars, []);
});

test('dayTimeline : un service appartient au jour où il commence (calendrier)', () => {
  const s1 = sh('c', 'n', '2026-12-03T00:30:00Z', '2026-12-03T02:00:00Z'); // 1h30 → 3h le 3 déc.
  assert.equal(dayTimeline([s1], [noe], '2026-12-02').rows[0].bars.length, 0);
  assert.equal(dayTimeline([s1], [noe], '2026-12-03').rows[0].bars[0].startMin, 90);
});

test('dayTimeline : service en cours et pause en cours', () => {
  const now = new Date('2026-12-02T19:00:00Z'); // 20h Paris
  const t = dayTimeline([sh('d', 'n', '2026-12-02T17:14:00Z', null, { pause_started_at: '2026-12-02T18:00:00Z' })], [noe], '2026-12-02', now);
  const bar = t.rows[0].bars[0];
  assert.equal(bar.endMin, 1200);
  assert.equal(bar.open, true);
  assert.equal(bar.pauseFromMin, 1140);
  assert.equal(bar.label, '18h14 → en cours');
});

test('dayTimeline : de 0h à 4h le lendemain, élargie si on finit plus tard', () => {
  const empty = dayTimeline([], [noe], '2026-12-02');
  assert.deepEqual([empty.from, empty.to], [0, 1680]);
  const late = dayTimeline([sh('e', 'n', '2026-12-02T17:00:00Z', '2026-12-03T04:10:00Z')], [noe], '2026-12-02'); // jusqu'à 5h10
  assert.deepEqual([late.from, late.to], [0, 1800]);
});

test('dayTimeline : archivé seulement s’il a travaillé ce jour-là', () => {
  assert.deepEqual(dayTimeline([], [noe, old], '2026-12-02').rows.map((r) => r.employee.id), ['n']);
  const t = dayTimeline([sh('f', 'o', '2026-12-02T17:00:00Z', '2026-12-02T20:00:00Z')], [noe, old], '2026-12-02');
  assert.deepEqual(t.rows.map((r) => r.employee.id), ['n', 'o']);
});

test('defaultSignMessage et whatsappLink', () => {
  assert.equal(defaultSignMessage('2026-11'), 'Salut à tous, merci de vérifier et signer vos heures de novembre 2026 sur le site. Didier');
  assert.equal(whatsappLink('a b', 'https://x'), 'https://wa.me/?text=a%20b%0Ahttps%3A%2F%2Fx');
});

test('signatureLine : texte de la fiche signée (heure de Paris)', async () => {
  const { signatureLine } = await import('../js/logic.js');
  assert.equal(
    signatureLine('Noé', { id: 'abcd1234-ffff', signed_at: '2026-12-01T17:40:00Z' }),
    'Signé électroniquement par NOÉ le 01/12/2026 à 18h40 (réf. abcd1234)',
  );
});

test('defaultSignMonth : mois précédent jusqu’au 9, puis mois courant', async () => {
  const { defaultSignMonth } = await import('../js/logic.js');
  assert.equal(defaultSignMonth(new Date('2026-12-03T12:00:00Z')), '2026-11');
  assert.equal(defaultSignMonth(new Date('2027-01-09T12:00:00Z')), '2026-12');
  assert.equal(defaultSignMonth(new Date('2026-12-10T12:00:00Z')), '2026-12');
});
