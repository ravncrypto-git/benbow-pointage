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

import { weekDays, weekSummary } from '../js/logic.js';

test('weekDays : lundi → dimanche', () => {
  assert.deepEqual(weekDays('2026-11-22'), ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22']);
  assert.equal(weekDays('2026-11-16')[0], '2026-11-16');
  // semaine à cheval sur deux mois
  assert.deepEqual(weekDays('2026-12-02').slice(0, 2), ['2026-11-30', '2026-12-01']);
});

test('weekSummary', () => {
  const days = weekDays('2026-11-18');
  const list = [
    s(1, 'a', '2026-11-16T17:00:00Z', '2026-11-17T01:00:00Z'), // lun 18h-2h : 480
    s(2, 'a', '2026-11-16T10:00:00Z', '2026-11-16T12:00:00Z'), // lun 11h-13h : 120
    s(3, 'a', '2026-11-20T17:00:00Z', null),                   // ven en cours
    s(4, 'a', '2026-11-15T17:00:00Z', '2026-11-15T20:00:00Z'), // dimanche d'avant
  ];
  const w = weekSummary(list, days);
  assert.equal(w.days.length, 7);
  assert.deepEqual(w.days[0], { key: '2026-11-16', minutes: 600, count: 2, open: false });
  assert.deepEqual(w.days[4], { key: '2026-11-20', minutes: 0, count: 1, open: true });
  assert.equal(w.totalMinutes, 600);
  assert.equal(w.count, 2);       // services terminés
});

import { roundToHalfHour } from '../js/logic.js';

test('roundToHalfHour : à la demi-heure la plus proche', () => {
  const r = (iso) => roundToHalfHour(new Date(iso)).toISOString();
  assert.equal(r('2026-11-22T17:14:59Z'), '2026-11-22T17:00:00.000Z'); // 18h14 -> 18h00
  assert.equal(r('2026-11-22T17:15:00Z'), '2026-11-22T17:30:00.000Z'); // 18h15 -> 18h30
  assert.equal(r('2026-11-22T17:44:00Z'), '2026-11-22T17:30:00.000Z'); // 18h44 -> 18h30
  assert.equal(r('2026-11-22T17:46:00Z'), '2026-11-22T18:00:00.000Z'); // 18h46 -> 19h00
  assert.equal(r('2026-11-22T22:50:00Z'), '2026-11-22T23:00:00.000Z'); // 23h50 -> minuit
  assert.equal(r('2026-11-22T17:30:00Z'), '2026-11-22T17:30:00.000Z');
});
