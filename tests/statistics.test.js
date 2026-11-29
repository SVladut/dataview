import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClubStatistics, filterClubs } from '../public/statistics-model.js';

function fixture() {
  return { updatedAt: '2026-11-30T10:00:00Z', detailsPublished: true,
    athletes: [{ id: 'a', name: 'Ana Test', club: 'Club A' }, { id: 'b', name: 'Bogdan Test', club: 'Club A' }, { id: 'c', name: 'Carmen Test', club: 'Club B' }],
    categories: [{ id: 'MKAT1', name: 'MKAT1' }, { id: 'MT1', name: 'MT1' }, { id: 'MKTEAM1', name: 'MKTEAM1', kind: 'team' }],
    registrations: [{ athleteId: 'a', categoryId: 'MKAT1' }, { athleteId: 'a', categoryId: 'MKAT1' }, { athleteId: 'a', categoryId: 'MT1' },
      { athleteId: 'a', categoryId: 'MKTEAM1', team: 1 }, { athleteId: 'b', categoryId: 'MKTEAM1', team: 1 }, { athleteId: 'c', categoryId: 'MT1' }],
    billing: { source: 'database', currency: 'RON', clubs: [
      { name: ' CLUB A ', individualMinor: 10000, teamMinor: 15000, totalMinor: 25000 },
      { name: 'Club C', individualMinor: 0, teamMinor: 5000, totalMinor: 5000 },
    ] } };
}

test('counts each athlete once per club and each distinct category once per athlete', () => {
  const stats = buildClubStatistics(fixture());
  assert.equal(stats.athleteCount, 3); assert.equal(stats.registrationCount, 5);
  const club = stats.clubs.find(club => club.id === 'club a');
  assert.equal(club.athleteCount, 2); assert.equal(club.registrationCount, 4);
  assert.equal(club.athletes.find(athlete => athlete.id === 'a').registrationCount, 3);
  assert.equal(club.payment.totalMinor, 25000); assert.equal(stats.totalMinor, 30000);
});

test('preserves payment-only clubs and distinguishes missing fees from actual zero', () => {
  const data = fixture();
  const stats = buildClubStatistics(data);
  assert.equal(stats.clubs.find(club => club.id === 'club c').athleteCount, 0);
  assert.equal(stats.clubs.find(club => club.id === 'club b').payment, null);
  data.billing.clubs.push({ name: 'Club B', individualMinor: 0, teamMinor: 0, totalMinor: 0 });
  assert.equal(buildClubStatistics(data).clubs.find(club => club.id === 'club b').payment.totalMinor, 0);
});

test('searches club and athlete together and sorts by actual club totals', () => {
  const { clubs } = buildClubStatistics(fixture());
  assert.equal(filterClubs(clubs, 'club a ana').length, 1);
  assert.equal(filterClubs(clubs, 'ana carmen').length, 0);
  assert.equal(filterClubs(clubs, 'traseu').length, 2);
  assert.equal(filterClubs(clubs, '', 'amount-desc')[0].id, 'club a');
});

test('rejects inconsistent monetary totals and duplicated clubs', () => {
  const data = fixture(); data.billing.clubs[0].totalMinor++;
  assert.throws(() => buildClubStatistics(data), /invalid/);
  const duplicate = fixture(); duplicate.billing.clubs.push(duplicate.billing.clubs[0]);
  assert.throws(() => buildClubStatistics(duplicate), /duplicate/);
});
