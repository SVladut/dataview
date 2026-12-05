import test from 'node:test';
import assert from 'node:assert/strict';
import { operatorQueue, podiumReleased } from '../public/operator-model.js';

test('operator queue preserves timetable order and resumes categories waiting for review', () => {
  const categories = [
    { categoryId: 'FT1', tatami: 'A', participantCount: 6 },
    { categoryId: 'FKAT2A', tatami: 'B', participantCount: 5 },
    { categoryId: 'FKAT2B', tatami: 'B', participantCount: 4 },
    { categoryId: 'FKAT1', tatami: 'B', participantCount: 1 },
    { categoryId: 'MT3', tatami: 'B', participantCount: 1 },
    { categoryId: 'FKAT3', tatami: 'B', participantCount: 8 },
    { categoryId: 'FKATOPEN2A', tatami: 'B', participantCount: 1 },
  ];
  const progress = [
    { categoryId: 'FKAT2A', status: 'awaiting-print' },
    { categoryId: 'FKAT2B', status: 'review-required' },
  ];
  const queue = operatorQueue(categories, progress, '2');
  assert.deepEqual(queue.map(row => [row.categoryId, row.status]), [
    ['FKAT2A', 'awaiting-print'], ['FKAT2B', 'review-required'], ['FKAT1', 'no-matches'],
    ['MT3', 'scheduled'], ['FKAT3', 'scheduled'], ['FKATOPEN2A', 'scheduled'],
  ]);
  assert.equal(queue.find(row => row.actionable).categoryId, 'FKAT2B');
  progress[1].status = 'printed';
  assert.equal(operatorQueue(categories, progress, '2').find(row => row.actionable).categoryId, 'MT3');
});

test('managed screens wait for approval and publication while other screens keep their podiums', () => {
  assert.equal(podiumReleased(undefined, true, false), true);
  assert.equal(podiumReleased('pending', false, false), false);
  assert.equal(podiumReleased('pending', true, true), false);
  assert.equal(podiumReleased('confirmed', false, false), true);
  assert.equal(podiumReleased('confirmed', true, false), false);
  assert.equal(podiumReleased('confirmed', true, true), true);
});
