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
  assert.equal(courseTime(run), 423);
  assert.equal(formatCourseTime(courseTime(run)), '00:04,23');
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
  save('d', 6000, 1);
  const incomplete = readCourse(category.id, storage);
  assert.equal(nextCourseAthlete(incomplete, 'd').id, 'c');
  assert.deepEqual(courseRanking(incomplete).map(row => row.place), [1, 2, 3]);
  save('c', 12000, 0);
  const restored = restoreCourse(category, storage);
  assert.equal(nextCourseAthlete(restored, 'd'), null);
  assert.deepEqual(courseRanking(restored).map(row => [row.entrant.id, row.place, row.time]),
    [['b', 1, 650], ['d', 2, 700], ['a', 3, 700], ['c', 3, 1200]]);
  const reset = updateCourse(category.id, 'a', { type: 'reset' }, storage);
  assert.equal(nextCourseAthlete(reset, 'd').id, 'a');
  assert.equal(courseRanking(reset).length, 3);
});

test('the fifth fastest athlete earns the last bronze when three bronzes are confirmed', () => {
  const athletes = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id }));
  const runs = Object.fromEntries(athletes.map(({ id }, index) => [id, {
    ...emptyRun, finished: true, elapsedMs: 1000 * (index + 1),
  }]));
  const course = { athletes: [...athletes].reverse(), runs };
  assert.deepEqual(courseRanking(course).map(row => row.place), [1, 2, 3, 3, 5, 6]);
  assert.deepEqual(courseRanking({ ...course, bronzeLimit: 3 }).map(row => [row.entrant.id, row.place]),
    [['a', 1], ['b', 2], ['c', 3], ['d', 3], ['e', 3], ['f', 6]]);
});

test('course controls respond immediately while delayed saves preserve click times and recover from failures', async t => {
  const elements = new Map();
  const frames = new Map();
  let frameId = 0;
  let now = 1000;
  let state;
  const writes = [];
  const response = (body, status = 200) => ({
    ok: status < 400, status, json: async () => structuredClone(body),
  });
  const element = id => {
    if (!elements.has(id)) {
      const listeners = new Map();
      elements.set(id, {
        textContent: '', dataset: {}, hidden: false, disabled: false, value: '0', valueAsNumber: 0,
        classList: { toggle() {} },
        addEventListener(type, listener) { listeners.set(type, listener); },
        click() { if (!this.disabled) listeners.get('click')?.(); },
        submit() { listeners.get('submit')?.({ preventDefault() {} }); },
      });
    }
    return elements.get(id);
  };
  const globals = {
    document: { getElementById: element, addEventListener() {} },
    location: { search: '', href: 'http://localhost/score.html' },
    matchMedia: () => ({ matches: true }),
    requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame: id => frames.delete(id),
    fetch: async (_url, options) => {
      if (options.method !== 'PUT') return response(state);
      const body = JSON.parse(options.body);
      return new Promise(resolve => writes.push({
        body,
        accept() {
          state = { revision: state.revision + 1, document: body.document };
          resolve(response(state));
        },
        fail(status = 503) { resolve(response({ detail: 'Salvare respinsă' }, status)); },
      }));
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  t.mock.method(Date, 'now', () => now);
  const { setupCourseScore } = await import('../public/course-score.js');
  const { syncCategory } = await import('../public/competition-api.js?v=10');
  const categoryId = 'course-controls-test';
  state = { revision: 1, document: { course: { version: 1, categoryId, categoryName: 'Traseu',
    athletes: [{ id: 'a', name: 'Ana', club: 'Club' }], runs: {} } } };
  await syncCategory(categoryId);
  const controls = setupCourseScore(false, { clear() {}, render() { return false; } });
  controls.load(categoryId, 'a');
  const toggle = element('course-toggle');
  const timer = element('course-timer');
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const paintAt = time => {
    now = time;
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(callback => callback());
  };
  const acceptWrite = async () => {
    assert.ok(writes.length, 'a save should be awaiting the server');
    writes.shift().accept();
    await settle();
  };

  toggle.click();
  assert.match(toggle.textContent, /Oprește/);
  paintAt(2234);
  assert.equal(timer.textContent, '00:01,23');
  controls.load(categoryId, 'a');
  assert.match(toggle.textContent, /Oprește/, 'polling must preserve the local start');
  toggle.click();
  assert.match(toggle.textContent, /Reia/);
  paintAt(4000);
  assert.equal(timer.textContent, '00:01,23', 'the local stop must freeze the displayed time');
  await settle();
  assert.equal(writes[0].body.document.course.runs.a.startedAt, 1000);
  await acceptWrite();
  controls.load(categoryId, 'a');
  assert.match(toggle.textContent, /Reia/, 'the start response must not overwrite the queued stop');
  assert.equal(writes[0].body.document.course.runs.a.elapsedMs, 1234);
  await acceptWrite();
  assert.equal(timer.textContent, '00:01,23');

  now = 6000;
  toggle.click();
  paintAt(6750);
  toggle.click();
  assert.equal(timer.textContent, '00:01,98');
  element('course-mistakes').valueAsNumber = 2;
  element('course-save').submit();
  assert.equal(toggle.disabled, true, 'finalizing must block further stopwatch actions');
  now = 9000;
  await settle();
  await acceptWrite();
  await acceptWrite();
  await acceptWrite();
  assert.equal(state.document.course.runs.a.elapsedMs, 1984);
  assert.equal(state.document.course.runs.a.mistakes, 2);
  assert.equal(state.document.course.runs.a.finished, true);
  assert.equal(timer.textContent, '00:03,98');

  // Return to a fresh run, then reject a start with another action queued.
  state = { revision: state.revision + 1, document: { ...state.document,
    course: { ...state.document.course, runs: {} } } };
  await syncCategory(categoryId);
  controls.load(categoryId, 'a');
  now = 10000;
  toggle.click();
  paintAt(11000);
  toggle.click();
  await settle();
  writes.shift().fail();
  await settle();
  assert.equal(writes.length, 0, 'a failed save must discard the queued stop');
  assert.equal(timer.textContent, '00:00,00');
  assert.match(toggle.textContent, /Pornește/);
  assert.match(element('course-message').textContent, /Salvarea nu a fost confirmată/);

  // A conflicting operator update must replace the preview with confirmed state.
  now = 12000;
  toggle.click();
  await settle();
  state = { revision: state.revision + 1, document: { ...state.document,
    course: { ...state.document.course, runs: { a: { ...emptyRun, elapsedMs: 2345 } } } } };
  writes.shift().fail(409);
  await settle();
  assert.equal(timer.textContent, '00:02,34');
  assert.match(toggle.textContent, /Reia/);
  assert.match(element('course-message').textContent, /Salvarea nu a fost confirmată/);
  controls.hide();
});
