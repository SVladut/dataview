import test from 'node:test';
import assert from 'node:assert/strict';
import { changeCourseRun, courseElapsed, courseRanking, courseRun, courseTime, emptyRun, formatCourseTime, nextCourseAthlete } from '../public/course-model.js';
import { readCourse, restoreCourse, updateCourse } from '../public/course-session.js';

test('the stopwatch resumes after a stop and applies mistakes only when saving', () => {
  let run = changeCourseRun(emptyRun, { type: 'toggle' }, 1000);
  assert.equal(courseElapsed(run, 2234), 1234);
  assert.throws(() => changeCourseRun(run, { type: 'finish', count: 2 }, 2234));
  run = changeCourseRun(run, { type: 'toggle' }, 2234);
  assert.equal(courseElapsed(run, 9900), 1234);
  run = changeCourseRun(run, { type: 'toggle' }, 10000);
  run = changeCourseRun(run, { type: 'toggle' }, 11000);
  assert.throws(() => changeCourseRun(run, { type: 'finish', count: -1 }));
  assert.throws(() => changeCourseRun(run, { type: 'finish', count: 1.5 }));
  run = changeCourseRun(run, { type: 'finish', count: 2 }, 12000);
  assert.equal(courseTime(run), 823);
  assert.equal(formatCourseTime(courseTime(run)), '00:08,23');
  assert.equal(run.finishedAt, 12000);
  assert.throws(() => changeCourseRun(run, { type: 'toggle' }));
});

test('saved results rank by penalized time and award two bronze places when four athletes finish', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const category = { id: 'MT1', fullName: 'Traseu Masculin Sub 6 ani',
    participants: ['a','b','c','d'].map(id => ({ id, name: id.toUpperCase(), club: 'Club' })) };
  restoreCourse(category, storage);
  function save(id, time, mistakes) {
    updateCourse(category.id, id, { type: 'toggle' }, storage, 1000);
    const running = readCourse(category.id, storage);
    assert.equal(courseElapsed(courseRun(running, id), 1000 + time), time);
    updateCourse(category.id, id, { type: 'toggle' }, storage, 1000 + time);
    updateCourse(category.id, id, { type: 'finish', count: mistakes }, storage, 1100 + time);
  }
  save('a', 5000, 2);
  save('b', 6500, 0);
  save('d', 8000, 1);
  const incomplete = readCourse(category.id, storage);
  assert.equal(nextCourseAthlete(incomplete, 'd').id, 'c');
  assert.deepEqual(courseRanking(incomplete).map(row => row.place), [1, 2, 3]);
  save('c', 12000, 0);
  const restored = restoreCourse(category, storage);
  assert.equal(nextCourseAthlete(restored, 'd'), null);
  assert.deepEqual(courseRanking(restored).map(row => [row.entrant.id, row.place, row.time]),
    [['b', 1, 650], ['d', 2, 1100], ['a', 3, 1100], ['c', 3, 1200]]);
  const reset = updateCourse(category.id, 'a', { type: 'reset' }, storage);
  assert.equal(nextCourseAthlete(reset, 'd').id, 'a');
  assert.equal(courseRanking(reset).length, 3);
});
