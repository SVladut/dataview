import test from 'node:test';
import assert from 'node:assert/strict';
import { formatClubStatistics, filterClubs } from '../public/statistics-model.js';

const fixture = {
  athletes: [{ id: 'a', name: 'Ana Test' }, { id: 'b', name: 'Carmen Test' }],
  categories: [{ id: 'MKAT1', name: 'MKAT1' }, { id: 'MT1', name: 'MT1' }],
  report: {
    totals: { athleteCount: 2, registrationCount: 3, populatedCategoryCount: 2 },
    currency: 'RON', billingAvailable: true, totalMinor: 30000,
    clubs: [
      { id: 'club a', name: 'Club A', athletes: [{ id: 'a', categoryIds: ['MT1', 'MKAT1'] }], athleteCount: 1,
        registrationCount: 2, payment: { individualMinor: 10000, teamMinor: 15000, totalMinor: 25000 } },
      { id: 'club b', name: 'Club B', athletes: [{ id: 'b', categoryIds: ['MT1'] }], athleteCount: 1, registrationCount: 1, payment: null },
      { id: 'club c', name: 'Club C', athletes: [], athleteCount: 0, registrationCount: 0,
        payment: { individualMinor: 0, teamMinor: 5000, totalMinor: 5000 } },
    ],
  },
};

test('formats the server report without recalculating totals or payments', () => {
  const stats = formatClubStatistics(fixture);
  assert.equal(stats.athleteCount, 2);
  assert.equal(stats.registrationCount, 3);
  assert.equal(stats.totalMinor, 30000);
  assert.equal(stats.clubs[1].payment, null);
  assert.equal(stats.clubs[2].payment.totalMinor, 5000);
  assert.equal(stats.clubs[0].athletes[0].categories[1].fullName, 'Traseu Masculin Sub 6 ani 10–9 KYU');
});

test('searches club and athlete together and sorts by server totals', () => {
  const { clubs } = formatClubStatistics(fixture);
  assert.equal(filterClubs(clubs, 'club a ana').length, 1);
  assert.equal(filterClubs(clubs, 'ana carmen').length, 0);
  assert.equal(filterClubs(clubs, 'traseu').length, 2);
  assert.equal(filterClubs(clubs, '', 'amount-desc')[0].id, 'club a');
});
