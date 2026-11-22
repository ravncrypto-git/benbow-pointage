import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  durationMinutes, formatHM, toDecimalHours,
  parisDateKey, parisMonthKey, parisTime,
  shiftsInMonth, monthTotals, isForgottenOpen, validateShift,
} from '../js/logic.js';

const s = (id, emp, start, end) => ({ id, employee_id: emp, start_at: start, end_at: end });

test('durationMinutes', () => {
  assert.equal(durationMinutes(s(1, 'a', '2026-11-12T17:00:00Z', '2026-11-13T01:05:00Z')), 485);
  assert.equal(durationMinutes(s(1, 'a', '2026-11-12T17:00:00Z', null)), null);
});

test('formatHM et toDecimalHours', () => {
  assert.equal(formatHM(485), '8h05');
  assert.equal(formatHM(0), '0h00');
  assert.equal(toDecimalHours(485), 8.08);
});

test('dates Paris', () => {
  assert.equal(parisMonthKey('2026-10-31T21:00:00Z'), '2026-10');
  assert.equal(parisDateKey('2026-11-12T23:30:00Z'), '2026-11-13');
  assert.equal(parisTime('2026-11-12T17:05:00Z'), '18:05');
});

test('service à cheval sur deux mois compte pour le mois de début', () => {
  // 31/10 22h Paris (UTC+1 après le changement d'heure) -> 01/11 02h
  const sh = s(1, 'a', '2026-10-31T21:00:00Z', '2026-11-01T01:00:00Z');
  assert.equal(shiftsInMonth([sh], '2026-10').length, 1);
  assert.equal(shiftsInMonth([sh], '2026-11').length, 0);
});

test('nuit du changement d heure', () => {
  const sh = s(1, 'a', '2026-10-24T20:00:00Z', '2026-10-25T01:00:00Z');
  assert.equal(durationMinutes(sh), 300);
  assert.equal(parisDateKey(sh.start_at), '2026-10-24');
});

test('shiftsInMonth trie par début', () => {
  const a = s(1, 'a', '2026-11-20T17:00:00Z', null);
  const b = s(2, 'a', '2026-11-02T17:00:00Z', '2026-11-02T20:00:00Z');
  assert.deepEqual(shiftsInMonth([a, b], '2026-11').map(x => x.id), [2, 1]);
});

test('monthTotals ignore les services ouverts', () => {
  const list = [
    s(1, 'a', '2026-11-02T17:00:00Z', '2026-11-02T20:00:00Z'), // 180
    s(2, 'a', '2026-11-03T17:00:00Z', '2026-11-03T18:30:00Z'), // 90
    s(3, 'a', '2026-11-04T17:00:00Z', null),
    s(4, 'b', '2026-10-04T17:00:00Z', '2026-10-04T18:00:00Z'),
  ];
  const t = monthTotals(list, '2026-11');
  assert.deepEqual(t.get('a'), { count: 2, minutes: 270 });
  assert.equal(t.has('b'), false);
});

test('isForgottenOpen', () => {
  const now = new Date('2026-11-13T12:00:00Z');
  assert.equal(isForgottenOpen(s(1, 'a', '2026-11-12T19:00:00Z', null), now), true);
  assert.equal(isForgottenOpen(s(1, 'a', '2026-11-12T21:00:00Z', null), now), false);
  assert.equal(isForgottenOpen(s(1, 'a', '2026-11-12T19:00:00Z', '2026-11-12T20:00:00Z'), now), false);
});

test('validateShift', () => {
  assert.equal(validateShift({ start_at: '2026-11-12T20:00:00Z', end_at: '2026-11-12T19:00:00Z' }), "Le départ doit être après l'arrivée.");
  assert.equal(validateShift({ start_at: '', end_at: null }), "Il faut une heure d'arrivée.");
  assert.equal(validateShift({ start_at: '2026-11-12T10:00:00Z', end_at: '2026-11-13T10:01:00Z' }), 'Un service ne peut pas dépasser 24 h.');
  assert.equal(validateShift({ start_at: '2026-11-12T17:00:00Z', end_at: '2026-11-13T01:00:00Z' }), null);
  assert.equal(validateShift({ start_at: '2026-11-12T17:00:00Z', end_at: null }), null);
});

import { buildExportSheets, exportFileName } from '../js/logic.js';

test('exportFileName', () => {
  assert.equal(exportFileName('2026-11'), 'Benbow-heures-2026-11.xlsx');
});

test('buildExportSheets', () => {
  const employees = [
    { id: 'v', name: 'Victor', color: '#000', archived: false },
    { id: 'j', name: 'Josh', color: '#000', archived: false },
    { id: 'z', name: 'Zoé', color: '#000', archived: true },
    { id: 'x', name: 'Xavier', color: '#000', archived: true },
  ];
  const shifts = [
    s(1, 'j', '2026-11-12T17:00:00Z', '2026-11-13T01:05:00Z'), // 485 -> 18:00-02:05
    s(2, 'j', '2026-11-14T17:00:00Z', null),
    s(3, 'z', '2026-11-02T17:00:00Z', '2026-11-02T20:00:00Z'), // 180
  ];
  const sheets = buildExportSheets(employees, shifts, '2026-11');
  assert.deepEqual(sheets.map((x) => x.name), ['Totaux', 'Josh', 'Zoé']);
  assert.deepEqual(sheets[0].rows, [
    ['Employé', 'Nb de services', 'Heures (hh:mm)', 'Heures (décimal)'],
    ['Josh', 1, '8h05', 8.08],
    ['Victor', 0, '0h00', 0],
    ['Zoé', 1, '3h00', 3],
  ]);
  assert.deepEqual(sheets[1].rows, [
    ['Date', 'Arrivée', 'Départ', 'Durée'],
    ['12/11/2026', '18:00', '02:05', '8h05'],
    ['14/11/2026', '18:00', 'en cours', ''],
    ['Total', '', '', '8h05'],
  ]);
});
