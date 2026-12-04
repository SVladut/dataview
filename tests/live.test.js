import test from 'node:test';
import assert from 'node:assert/strict';
import { liveMats, liveOverview, timeLabel } from '../public/live-model.js';

const table = { lunchStart: '12:30', lunchEnd: '13:00', categories: [
  ['A1', 'A', '12:00', '12:15'], ['A2', 'A', '12:20', '12:30'], ['A3', 'A', '13:00', '13:15'],
  ['B1', 'B', '12:00', '12:20'],
].map(([categoryId, tatami, start, end]) => ({ categoryId, tatami, start, end })) };
const instant = time => Date.parse('2026-12-05T' + time + ':00+02:00');
const result = (categoryId, time) => ({ categoryId, completedAt: instant(time) });
const views = (rows, time) => liveMats(table, rows, instant(time));

test('all three surfaces follow the timetable even before the first result', () => {
  const [a, b, c] = views([result('withdrawn', '12:00')], '12:40');
  assert.deepEqual([a.total, b.total, c.total], [3, 1, 0]);
  assert.equal(a.status, 'În așteptarea rezultatelor');
  assert.equal(timeLabel(a.eta), '13:15');
  assert.equal(timeLabel(c.eta), '—');
});

test('pace uses completed slots, pauses during lunch and grows late when results are overdue', () => {
  const rows = [result('A1', '12:10')];
  assert.equal(views(rows, '12:12')[0].pace, '5 min avans');
  const atLunch = views(rows, '12:40')[0];
  assert.equal(atLunch.status, 'Pauză de masă');
  assert.equal(timeLabel(atLunch.eta), '13:15');
  assert.equal(views(rows, '12:59')[0].eta, atLunch.eta);
  assert.equal(views(rows, '13:07')[0].pace, '7 min întârziere');
});

test('out-of-order and withdrawn completions count by id and the actual finish stays fixed', () => {
  const rows = [result('A3', '12:10'), result('B1', '12:13')];
  const [a, b] = views(rows, '12:16');
  assert.equal(a.done, 1);
  assert.equal(a.percent, 33);
  assert.equal(a.categories[0].completedAt, undefined);
  assert.equal(b.percent, 100);
  assert.equal(b.pace, '7 min avans');
  assert.equal(views(rows, '18:00')[1].eta, b.eta);
  assert.equal(views(rows.slice(1), '12:16')[0].percent, 0);
});

function overview(changes, rows, at) {
  const schedule = { ...table, categories: changes.map(([categoryId, tatami, start, end]) => ({ categoryId, tatami, start, end })) };
  const now = instant(at);
  return liveOverview(schedule, liveMats(schedule, rows, now), now);
}

const afternoon = [
  ['A1', 'A', '14:00', '15:00'], ['B1', 'B', '14:00', '15:00'], ['C1', 'C', '14:00', '15:00'],
  ['C2', 'C', '15:05', '16:00'], ['C3', 'C', '16:05', '17:00'], ['C4', 'C', '17:05', '18:00'],
];

test('overall projection shows the planned end, current allocation and potential redistribution', () => {
  const before = overview(afternoon, [], '08:00');
  assert.equal(before.pace, 'Estimare după program');
  assert.equal(timeLabel(before.eta), '18:00');
  assert.equal(timeLabel(before.redistributed), '16:00');

  const rows = ['A1', 'B1', 'C1'].map(id => result(id, '15:00'));
  const live = overview(afternoon, rows, '15:00');
  assert.equal(live.pace, 'La timp');
  assert.equal(timeLabel(live.planned), '18:00');
  assert.equal(timeLabel(live.eta), '18:00');
  assert.equal(timeLabel(live.redistributed), '16:00');
  assert.equal(live.saving, '2 h mai devreme');

  const moved = afternoon.slice(0, 4).concat([['C3', 'A', '15:05', '16:00'], ['C4', 'B', '15:05', '16:00']]);
  const revised = overview(moved, rows, '15:00');
  assert.equal(timeLabel(revised.planned), '16:00');
  assert.equal(timeLabel(revised.eta), '16:00');
  assert.equal(revised.redistributed, null);
});

test('overall pace reports a late forecast and freezes at the actual finish', () => {
  const rows = [result('A1', '15:00'), result('B1', '15:00'), result('C1', '15:30')];
  const live = overview(afternoon, rows, '15:30');
  assert.equal(timeLabel(live.eta), '18:30');
  assert.equal(live.pace, '30 min întârziere');
  assert.equal(timeLabel(live.redistributed), '16:30');
  const finishedRows = rows.concat([result('C2', '16:00'), result('C3', '16:50'), result('C4', '17:40')]);
  const finished = overview(afternoon, finishedRows, '20:00');
  assert.equal(finished.finished, true);
  assert.equal(timeLabel(finished.eta), '17:40');
  assert.equal(finished.pace, '20 min avans');
  assert.equal(finished.redistributed, null);
});

test('redistribution keeps categories whole and does not schedule them through lunch', () => {
  const midday = [
    ['A1', 'A', '11:45', '12:00'], ['C1', 'C', '11:45', '12:05'],
    ['C2', 'C', '12:10', '12:25'], ['C3', 'C', '13:00', '13:20'],
  ];
  const rows = [result('A1', '12:00'), result('C1', '12:05')];
  assert.equal(timeLabel(overview(midday, rows, '12:10').redistributed), '12:30');
  assert.equal(overview(midday, rows, '12:15').redistributed, null);
  assert.equal(overview(midday, [...rows, result('C2', '12:25')], '13:00').redistributed, null);
  assert.equal(overview([], [], '15:00'), null);
});
