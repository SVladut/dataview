import test from 'node:test';
import assert from 'node:assert/strict';
import { liveMats, timeLabel } from '../public/live-model.js';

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
