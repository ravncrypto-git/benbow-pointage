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
    s(1, 'j', '2026-11-12T17:00:00Z', '2026-11-13T01:05:00Z'), // jeu 18:00-02:05 : 485, nuit 245
    s(2, 'j', '2026-11-14T17:00:00Z', null),                   // sam en cours
    s(3, 'z', '2026-11-02T17:00:00Z', '2026-11-02T20:00:00Z'), // lun 180
    s(4, 'v', '2026-11-11T17:00:00Z', '2026-11-11T22:00:00Z'), // 11 novembre 18-23 : 300, nuit 60, férié 300
    s(5, 'v', '2026-11-22T09:00:00Z', '2026-11-22T11:00:00Z'), // dim 10-12 : 120 dimanche
  ];
  const sheets = buildExportSheets(employees, shifts, '2026-11', new Date('2026-12-01T09:30:00Z'));
  assert.deepEqual(sheets.map((x) => x.name), ['Totaux', 'Par semaine', 'Josh', 'Victor', 'Zoé', 'Infos']);
  assert.deepEqual(sheets[0].rows, [
    ['Employé', 'Services', 'Jours travaillés', 'Heures (hh:mm)', 'Heures (décimal)', 'dont nuit 22h-7h', 'dont dimanche', 'dont jours fériés', 'Services en cours (non comptés)'],
    ['Josh', 1, 1, '8h05', 8.08, 4.08, 0, 0, 1],
    ['Victor', 2, 2, '7h00', 7, 1, 2, 5, 0],
    ['Zoé', 1, 1, '3h00', 3, 0, 0, 0, 0],
    ['TOTAL', 4, 4, '18h05', 18.08, 5.08, 2, 5, 1],
  ]);
  assert.deepEqual(sheets[1].rows, [
    ['Employé', 'Semaine', 'Du', 'Au', 'Heures (décimal)', 'Au-delà de 35 h', 'Remarque'],
    ['Josh', 'S46', '09/11/2026', '15/11/2026', 8.08, 0, ''],
    ['Victor', 'S46', '09/11/2026', '15/11/2026', 5, 0, ''],
    ['Victor', 'S47', '16/11/2026', '22/11/2026', 2, 0, ''],
    ['Zoé', 'S45', '02/11/2026', '08/11/2026', 3, 0, ''],
  ]);
  assert.deepEqual(sheets[2].rows, [
    ['Date', 'Jour', 'Arrivée', 'Départ', 'Pause (min)', 'Durée (hh:mm)', 'Durée (décimal)', 'dont nuit 22h-7h', 'Dimanche / férié'],
    ['12/11/2026', 'jeudi', '18:00', '02:05', 0, '8h05', 8.08, 4.08, ''],
    ['14/11/2026', 'samedi', '18:00', 'en cours', '', '', '', '', ''],
    ['Total', '', '', '', 0, '8h05', 8.08, 4.08, ''],
  ]);
  assert.deepEqual(sheets[3].rows.slice(1, 3).map((r) => [r[0], r[1], r[8]]), [
    ['11/11/2026', 'mercredi', 'Férié'],
    ['22/11/2026', 'dimanche', 'Dimanche'],
  ]);
  const infos = sheets[5].rows.map((r) => r.join(' '));
  assert.ok(infos.includes('Période novembre 2026'));
  assert.ok(infos.includes('Généré le 01/12/2026 à 10:30'));
});

test('Par semaine : heures au-delà de 35 h et semaine à cheval', () => {
  const emp = [{ id: 'a', name: 'Ana', color: '#000', archived: false }];
  // 5 services de 8 h du lundi 23/11 au vendredi 27/11 = 40 h
  const list = [23, 24, 25, 26, 27].map((d, i) => s(i, 'a', `2026-11-${d}T09:00:00Z`, `2026-11-${d}T17:00:00Z`));
  // semaine du 30/11 au 06/12 : 4 h le 30/11 et 4 h le 01/12 (hors mois mais compte pour la semaine)
  list.push(s(10, 'a', '2026-11-30T09:00:00Z', '2026-11-30T13:00:00Z'));
  list.push(s(11, 'a', '2026-12-01T09:00:00Z', '2026-12-01T13:00:00Z'));
  const rows = buildExportSheets(emp, list, '2026-11')[1].rows.slice(1);
  assert.deepEqual(rows, [
    ['Ana', 'S48', '23/11/2026', '29/11/2026', 40, 5, ''],
    ['Ana', 'S49', '30/11/2026', '06/12/2026', 8, 0, 'Semaine à cheval sur deux mois (semaine entière comptée)'],
  ]);
  // le service de décembre n'entre pas dans les totaux du mois
  assert.equal(buildExportSheets(emp, list, '2026-11')[0].rows[1][3], '44h00');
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

import { nightMinutes, sundayMinutes, holidayMinutes, frenchHolidays } from '../js/logic.js';

test('nightMinutes : heures entre 22h et 7h (heure de Paris)', () => {
  assert.equal(nightMinutes(s(1, 'a', '2026-11-12T17:00:00Z', '2026-11-13T01:00:00Z')), 240); // 18h-2h
  assert.equal(nightMinutes(s(1, 'a', '2026-11-12T04:00:00Z', '2026-11-12T08:00:00Z')), 120); // 5h-9h
  assert.equal(nightMinutes(s(1, 'a', '2026-11-12T09:00:00Z', '2026-11-12T17:00:00Z')), 0);   // 10h-18h
  assert.equal(nightMinutes(s(1, 'a', '2026-10-24T20:00:00Z', '2026-10-25T01:00:00Z')), 300); // nuit du changement d'heure
  assert.equal(nightMinutes(s(1, 'a', '2026-11-12T17:00:00Z', null)), 0);
});

test('jours fériés français', () => {
  const h = frenchHolidays(2026);
  for (const d of ['2026-01-01', '2026-04-06', '2026-05-01', '2026-05-08', '2026-05-14', '2026-05-25', '2026-07-14', '2026-08-15', '2026-11-01', '2026-11-11', '2026-12-25']) {
    assert.ok(h.has(d), d);
  }
  assert.equal(h.size, 11);
  assert.ok(frenchHolidays(2027).has('2027-03-29')); // lundi de Pâques 2027
});

test('sundayMinutes et holidayMinutes', () => {
  assert.equal(sundayMinutes(s(1, 'a', '2026-11-21T17:00:00Z', '2026-11-22T01:00:00Z')), 120); // sam 18h -> dim 2h
  assert.equal(sundayMinutes(s(1, 'a', '2026-11-20T17:00:00Z', '2026-11-20T22:00:00Z')), 0);
  assert.equal(holidayMinutes(s(1, 'a', '2026-11-10T21:00:00Z', '2026-11-11T01:00:00Z')), 120); // 10/11 22h -> 11/11 2h : 0h-2h fériées
  assert.equal(holidayMinutes(s(1, 'a', '2026-12-25T09:00:00Z', '2026-12-25T13:00:00Z')), 240);
});

import { buildTimesheet } from '../js/logic.js';

test('buildTimesheet : fiche d\'heure du modèle (une ligne par jour du mois)', () => {
  const emp = { id: 'n', name: 'Noé' };
  const shifts = [
    s(1, 'n', '2026-11-03T18:00:00Z', '2026-11-04T01:00:00Z'),          // mar 3 : 19h -> 2h
    s(2, 'n', '2026-11-09T17:30:00Z', '2026-11-10T01:00:00Z'),          // lun 9 : 18h30 -> 2h
    s(3, 'n', '2026-11-12T10:00:00Z', '2026-11-12T13:00:00Z'),          // jeu 12 : 11h-14h
    s(4, 'n', '2026-11-12T17:00:00Z', '2026-11-12T22:00:00Z'),          //          + 18h-23h (pause 4h)
    s(5, 'n', '2026-11-30T17:00:00Z', null),                            // lun 30 : en cours
    s(6, 'x', '2026-11-03T18:00:00Z', '2026-11-04T01:00:00Z'),          // autre employé
    s(7, 'n', '2026-10-31T18:00:00Z', '2026-11-01T01:00:00Z'),          // octobre : ignoré
  ];
  const t = buildTimesheet(emp, shifts, '2026-11');
  assert.equal(t.sheetName, 'Novembre 2026');
  assert.equal(t.title, 'Mois de NOVEMBRE');
  assert.equal(t.fileName, "Fiche d'heure NOE - Novembre 2026.xlsx");
  assert.equal(t.days.length, 30);
  assert.equal(t.days[0].serial, 46327); // 01/11/2026 en date Excel
  assert.deepEqual(t.days[0], { serial: 46327, start: null, end: null, pause: null, total: 0, note: 'REPOS' });
  assert.deepEqual(t.days[2], { serial: 46329, start: 19, end: 2, pause: 0, total: 7, note: '' });
  assert.deepEqual(t.days[8], { serial: 46335, start: 18.5, end: 2, pause: 0, total: 7.5, note: '' });
  assert.deepEqual(t.days[11], { serial: 46338, start: 11, end: 23, pause: 4, total: 8, note: '2 services' });
  assert.deepEqual(t.days[29], { serial: 46356, start: null, end: null, pause: null, total: 0, note: 'en cours depuis 18h00 (non compté)' });
  assert.equal(t.total, 22.5);
});

test('pause : déduite de la durée, validée, et reportée dans la fiche d\'heure', () => {
  const p = (start, end, pause) => ({ ...s(9, 'n', start, end), pause_minutes: pause });
  assert.equal(durationMinutes(p('2026-11-03T18:00:00Z', '2026-11-04T01:00:00Z', 30)), 390);
  assert.equal(durationMinutes(p('2026-11-03T18:00:00Z', null, 30)), null);
  assert.equal(validateShift({ start_at: '2026-11-03T18:00:00Z', end_at: '2026-11-03T19:00:00Z', pause_minutes: 60 }), 'La pause doit être plus courte que le service.');
  assert.equal(validateShift({ start_at: '2026-11-03T18:00:00Z', end_at: '2026-11-03T19:00:00Z', pause_minutes: -5 }), 'La pause doit être plus courte que le service.');
  assert.equal(validateShift({ start_at: '2026-11-03T18:00:00Z', end_at: '2026-11-03T19:00:00Z', pause_minutes: 45 }), null);
  const t = buildTimesheet({ id: 'n', name: 'Noé' }, [p('2026-11-03T18:00:00Z', '2026-11-04T01:00:00Z', 30)], '2026-11');
  assert.deepEqual(t.days[2], { serial: 46329, start: 19, end: 2, pause: 0.5, total: 6.5, note: '' });
  const sheets = buildExportSheets([{ id: 'n', name: 'Noé', archived: false }], [p('2026-11-03T18:00:00Z', '2026-11-04T01:00:00Z', 30)], '2026-11');
  assert.equal(sheets[0].rows[1][4], 6.5);
  const detail = sheets.find((x) => x.name === 'Noé').rows;
  assert.deepEqual(detail[0].slice(0, 6), ['Date', 'Jour', 'Arrivée', 'Départ', 'Pause (min)', 'Durée (hh:mm)']);
  assert.deepEqual(detail[1].slice(2, 7), ['19:00', '02:00', 30, '6h30', 6.5]);
});

import { pauseAfterResume } from '../js/logic.js';

test('pauseAfterResume : ajoute la pause en cours (arrondie à 5 min) au total', () => {
  const sh = { pause_minutes: 15, pause_started_at: '2026-11-03T20:00:00Z' };
  assert.equal(pauseAfterResume(sh, new Date('2026-11-03T20:22:00Z')), 35);  // 22 -> 20 min
  assert.equal(pauseAfterResume(sh, new Date('2026-11-03T20:23:00Z')), 40);  // 23 -> 25 min
  assert.equal(pauseAfterResume({ pause_minutes: 0, pause_started_at: null }, new Date()), 0);
  assert.equal(pauseAfterResume({ pause_started_at: '2026-11-03T20:00:00Z' }, new Date('2026-11-03T20:01:00Z')), 0);
});

import { serviceNotification } from '../js/logic.js';

test('serviceNotification : texte de la notification de service', () => {
  assert.equal(serviceNotification(null), null);
  assert.equal(serviceNotification({ start_at: '2026-11-03T18:00:00Z', end_at: '2026-11-04T01:00:00Z' }), null);
  assert.deepEqual(serviceNotification({ start_at: '2026-11-03T18:00:00Z', end_at: null, pause_minutes: 0 }),
    { title: 'En service depuis 19:00', body: 'Appuie pour ouvrir le pointage.' });
  assert.deepEqual(serviceNotification({ start_at: '2026-11-03T18:00:00Z', end_at: null, pause_minutes: 20 }),
    { title: 'En service depuis 19:00', body: 'Pause déjà prise : 20 min. Appuie pour ouvrir le pointage.' });
  assert.deepEqual(serviceNotification({ start_at: '2026-11-03T18:00:00Z', end_at: null, pause_minutes: 0, pause_started_at: '2026-11-03T20:10:00Z' }),
    { title: 'En pause depuis 21:10', body: 'Service commencé à 19:00. Pense à « Reprendre » en revenant.' });
});
