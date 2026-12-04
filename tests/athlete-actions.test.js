import assert from 'node:assert/strict';
import test from 'node:test';
import { rosterWithoutAthlete } from '../public/athlete-actions.js';
import { rosterWithAthlete } from '../public/athlete-addition.js';

const club = 'ACS Masaki Făgăraș';
const team = { id: '6', name: `${club} 4`, club,
  members: ['CHIȚU DARIA', 'FLOREA EVELIN', 'MORUZ ANA'], memberClubs: [club, club, club] };

test('removes just the selected individual while preserving everyone else', () => {
  const entrants = [{ id: 'a', name: 'FLOREA EVELIN' }, { id: 'b', name: 'Alt sportiv' }];
  assert.deepEqual(rosterWithoutAthlete(entrants, { id: 'a' }), [entrants[1]]);
  assert.equal(entrants.length, 2);
  assert.deepEqual(rosterWithoutAthlete([entrants[0]], { id: 'a' }), []);
  assert.throws(() => rosterWithoutAthlete(entrants, { id: 'missing' }));
});

test('removes a team member even when their source registration was deleted manually', () => {
  const peer = { ...team, id: '7', members: ['Altă echipă'] };
  const athlete = { id: JSON.stringify(['FKTEAM4', '6', 'FLOREA EVELIN', club, 1]), team: '6', name: 'FLOREA EVELIN', club };
  const remaining = rosterWithoutAthlete([team, peer], athlete);
  assert.deepEqual(remaining[0], { ...team, members: ['CHIȚU DARIA', 'MORUZ ANA'], memberClubs: [club, club] });
  assert.equal(remaining[1], peer);
  assert.equal(team.members.length, 3);
  assert.equal(team.memberClubs.length, 3);
});

test('removes the empty team only after its last member is removed', () => {
  const last = { ...team, members: ['FLOREA EVELIN'], memberClubs: [club] };
  assert.deepEqual(rosterWithoutAthlete([last], { team: 6, name: 'FLOREA EVELIN', club }), []);
  const legacy = { ...last, memberClubs: undefined };
  assert.deepEqual(rosterWithoutAthlete([legacy], { team: '6', name: 'FLOREA EVELIN', club }), []);
});

test('requires a matching member and club in the selected team', () => {
  assert.throws(() => rosterWithoutAthlete([team], { team: '7', name: 'FLOREA EVELIN', club }));
  assert.throws(() => rosterWithoutAthlete([team], { team: '6', name: 'FLOREA EVELIN', club: 'Alt club' }));
});

test('adds an individual to a fresh bracket roster without changing existing entries', () => {
  const entrant = { id: 'a', name: 'Sportiv existent', club, members: [] };
  const athlete = { id: 'new', name: 'Sportiv nou', club };
  assert.deepEqual(rosterWithAthlete([entrant], athlete), [entrant, { ...athlete, members: [] }]);
  assert.deepEqual(rosterWithAthlete([entrant], athlete, true), [entrant, athlete]);
  assert.throws(() => rosterWithAthlete([entrant], { ...athlete, id: 'a' }));
});

test('adds one team member, preserving the team identity and previous members', () => {
  const added = rosterWithAthlete([team], { id: 'new', name: 'Sportiv nou', club, team: '6' })[0];
  assert.equal(added.id, team.id);
  assert.equal(added.name, team.name);
  assert.deepEqual(added.members, [...team.members, 'Sportiv nou']);
  assert.deepEqual(added.memberClubs, [...team.memberClubs, club]);
  assert.equal(team.members.length, 3);
  assert.deepEqual(rosterWithAthlete([], { id: 'new', name: 'Sportiv nou', club, team: 6 }), [
    { id: '6', name: `${club} 6`, club, members: ['Sportiv nou'], memberClubs: [club] },
  ]);
});
