import test from 'node:test';
import assert from 'node:assert/strict';
import { bracketEntrants, shuffleEntrants, createBracket, bracketRounds, selectWinner, podiumPlaces, splitEntrants, groupSuffix } from '../public/bracket-model.js';

const entrants = count => Array.from({ length: count }, (_, i) => ({ id: `athlete-${i}`, name: `Sportiv ${i}`, club: 'Club', members: [] }));

function recordRemainingMatches(state) {
  for (let round = 0; round < Math.log2(state.slots.length); round++) {
    for (const [index, match] of bracketRounds(state)[round].entries()) {
      if (!match.automatic && !match.winner) {
        state = selectWinner(state, round, index, match.sides[0].entrant.id);
      }
    }
  }
  return state;
}

test('podium ranks the finalists and gives both defeated semifinalists equal third place', () => {
  const [a, b, c, d, e, f, g, h] = entrants(8);
  const state = { slots: [a, b, c, d, e, f, g, h], winners: {
    '0-0': b.id, '0-1': c.id, '0-2': e.id, '0-3': h.id,
    '1-0': c.id, '1-1': e.id,
  } };
  assert.deepEqual(podiumPlaces(state), []);
  const complete = selectWinner(state, 2, 0, e.id);
  assert.deepEqual(podiumPlaces(complete), [
    { place: 1, entrant: e }, { place: 2, entrant: c },
    { place: 3, entrant: b }, { place: 3, entrant: h },
  ]);
  assert.deepEqual(podiumPlaces(complete, 3), [
    { place: 1, entrant: e }, { place: 2, entrant: c },
    { place: 3, entrant: b }, { place: 3, entrant: h }, { place: 3, entrant: f },
  ]);
  assert.deepEqual(podiumPlaces(selectWinner(complete, 1, 1, h.id)), []);
});

test('podium omits places without a defeated opponent, including automatic byes', () => {
  for (const [count, places] of [[0, []], [1, []], [2, [1, 2]], [3, [1, 2, 3]]]) {
    assert.deepEqual(podiumPlaces(recordRemainingMatches(createBracket(entrants(count)))).map(result => result.place), places);
  }
});

test('a third bronze requires a played quarterfinal, even when the champion had a bye', () => {
  const [a, b, c, d, e] = entrants(5);
  const complete = recordRemainingMatches({ slots: [a, null, b, null, c, d, e, null], winners: {} });
  assert.deepEqual(podiumPlaces(complete, 3), [
    { place: 1, entrant: a }, { place: 2, entrant: c },
    { place: 3, entrant: b }, { place: 3, entrant: e }, { place: 3, entrant: d },
  ]);
  const four = recordRemainingMatches({ slots: [a, null, b, null, c, null, e, null], winners: {} });
  assert.deepEqual(podiumPlaces(four, 3).map(result => result.place), [1, 2, 3, 3]);
});

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function clubEntrants(counts) {
  return counts.flatMap((count, club) => entrants(count).map(person => ({ ...person,
    id: `${club}-${person.id}`, club: `Club ${club}` })));
}

test('balances split sizes and keeps clubmates in different groups wherever possible', () => {
  const people = clubEntrants([9, 5, 3, 3]);
  const groups = splitEntrants(people, 4, seededRandom(12));
  assert.deepEqual(groups.map(group => group.length), [5, 5, 5, 5]);
  assert.deepEqual(groups.flat().map(person => person.id).sort(), people.map(person => person.id).sort());
  for (const club of new Set(people.map(person => person.club))) {
    const sizes = groups.map(group => group.filter(person => person.club === club).length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
  }
  assert.deepEqual(splitEntrants(people.slice(0, 19), 4).map(group => group.length), [5, 5, 5, 4]);
  assert.throws(() => splitEntrants(people, 21));
  assert.deepEqual([0, 3, 25, 26, 51, 52].map(groupSuffix), ['A', 'D', 'Z', 'AA', 'AZ', 'BA']);
});

function meetingRound(first, second) {
  // Două poziții se întâlnesc în primul tur în care au același meci părinte.
  let round = 1;
  while (Math.floor(first / 2 ** round) !== Math.floor(second / 2 ** round)) round++;
  return round;
}

test('two clubmates meet only in the final and three or four no earlier than semifinals', () => {
  for (let seed = 1; seed <= 40; seed++) {
    for (const counts of [[2, 2, 2, 2], [3, 3, 2], [4, 4], [4, 3, 2], [2, 6]]) {
      const { slots } = createBracket(clubEntrants(counts), seededRandom(seed));
      const final = Math.log2(slots.length);
      counts.forEach((count, club) => {
        if (count > 4) return;
        const positions = slots.flatMap((person, i) => person?.club === `Club ${club}` ? [i] : []);
        for (let i = 0; i < positions.length; i++) {
          for (let j = i + 1; j < positions.length; j++) {
            assert.ok(meetingRound(positions[i], positions[j]) >= final - (count > 2 ? 1 : 0), `${counts}, seed ${seed}`);
          }
        }
      });
    }
  }
});

test('all clubs achieve their latest possible first meeting, including dominant clubs and byes', () => {
  function* partitions(total, maximum = total) {
    if (!total) { yield []; return; }
    for (let count = Math.min(total, maximum); count >= 1; count--) {
      for (const rest of partitions(total - count, count)) yield [count, ...rest];
    }
  }
  for (let total = 2; total <= 20; total++) {
    for (const counts of partitions(total)) {
      const people = clubEntrants(counts);
      const { slots } = createBracket(people, seededRandom(total * 31 + counts.length));
      assert.deepEqual(slots.filter(Boolean).map(person => person.id).sort(), people.map(person => person.id).sort());
      for (let i = 0; i < slots.length; i += 2) assert.ok(slots[i] || slots[i + 1]);
      counts.forEach((count, club) => {
        if (count < 2) return;
        const positions = slots.flatMap((person, i) => person?.club === `Club ${club}` ? [i] : []);
        let earliest = Infinity;
        for (let i = 0; i < positions.length; i++) {
          for (let j = i + 1; j < positions.length; j++) earliest = Math.min(earliest, meetingRound(positions[i], positions[j]));
        }
        // Pentru k colegi sunt necesare cel puțin următoarele 2^ceil(log2(k)) ramuri.
        const latestPossible = Math.log2(slots.length) - Math.ceil(Math.log2(count)) + 1;
        assert.equal(earliest, latestPossible, `Club ${club}, distribuție ${counts}`);
      });
    }
  }
});

test('normalizes club spelling, preserves entrants and still randomizes protected draws', () => {
  const people = clubEntrants([2, 1, 1, 1, 1, 1, 1]);
  people[0].club = '  CLUB   Brașov ';
  people[1].club = 'club brasov';
  const original = structuredClone(people);
  const draws = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const { slots } = createBracket(people, seededRandom(seed));
    const a = slots.findIndex(person => person?.id === people[0].id);
    const b = slots.findIndex(person => person?.id === people[1].id);
    assert.equal(meetingRound(a, b), 3);
    draws.add(slots.map(person => person?.id ?? '-').join(','));
  }
  assert.ok(draws.size > 1);
  assert.deepEqual(people, original);
});

test('covers every entrant exactly once, balances byes and completes non-power-of-two fields', () => {
  for (const count of [0, 1, 2, 3, 5, 6, 9, 17, 32, 65]) {
    const people = entrants(count);
    const state = createBracket(people);
    assert.deepEqual(state.slots.filter(Boolean).map(person => person.id).sort(), people.map(person => person.id).sort());
    if (!count) { assert.deepEqual(bracketRounds(state), []); continue; }
    const rounds = bracketRounds(state);
    assert.equal(rounds.length, Math.log2(state.slots.length));
    assert.ok(rounds[0].every(match => match.sides.some(side => side.entrant)));
    assert.equal(rounds[0].filter(match => match.automatic).length, state.slots.length - count);
    const completed = bracketRounds(recordRemainingMatches(state));
    assert.ok(completed.flat().every(match => match.resolved));
    assert.ok(people.some(person => person.id === completed.at(-1)[0].winner.id));
    assert.equal(completed.flat().filter(match => !match.automatic).length, count - 1);
  }
});

test('changing an earlier result invalidates affected later matches and preserves the other half', () => {
  const complete = recordRemainingMatches(createBracket(entrants(8)));
  const before = bracketRounds(complete);
  assert.equal(selectWinner(complete, 0, 0, before[0][0].winner.id), complete);
  const alternative = before[0][0].sides[1].entrant.id;
  const changed = selectWinner(complete, 0, 0, alternative);
  const after = bracketRounds(changed);
  assert.equal(after[0][0].winner.id, alternative);
  assert.equal(after[1][0].winner, null);
  assert.equal(after[2][0].winner, null);
  assert.equal(after[1][1].winner.id, before[1][1].winner.id);
  assert.equal(bracketRounds(complete)[2][0].winner.id, before[2][0].winner.id);
});

test('rejects premature, unrelated and automatic winner selections', () => {
  const state = createBracket(entrants(5));
  const rounds = bracketRounds(state);
  const person = state.slots.find(Boolean);
  const pending = rounds[1].findIndex(match => !match.ready);
  assert.ok(pending >= 0);
  assert.throws(() => selectWinner(state, 1, pending, person.id), /pregătit/);
  const automatic = rounds[0].findIndex(match => match.automatic);
  assert.ok(automatic >= 0);
  assert.throws(() => selectWinner(state, 0, automatic, rounds[0][automatic].winner.id), /pregătit/);
  const index = rounds[0].findIndex(match => !match.automatic);
  assert.throws(() => selectWinner(state, 0, index, 'unknown'));
  assert.throws(() => createBracket([entrants(1)[0], entrants(1)[0]]), /duplicați/);
});

test('recording remaining matches preserves previously recorded results', () => {
  const state = createBracket(entrants(8));
  const picked = state.slots[1].id;
  const partial = selectWinner(state, 0, 0, picked);
  const result = recordRemainingMatches(partial);
  assert.equal(bracketRounds(result)[0][0].winner.id, picked);
  assert.ok(bracketRounds(result).at(-1)[0].winner);
  const shuffled = shuffleEntrants(entrants(8), () => 0);
  assert.equal(new Set(shuffled.map(person => person.id)).size, 8);
  assert.notDeepEqual(shuffled, entrants(8));
});

test('uses actual team registrations as entrants and handles unpublished or missing groups', () => {
  const a = { id: 'a', name: 'Ana', club: 'Club Brașov', team: 1 };
  const b = { id: 'b', name: 'Ioana', club: 'Club Brasov', team: 1 };
  const c = { id: 'c', name: 'Mara', club: 'Club Sibiu', team: 4 };
  const laterTeam = { ...a, team: 12 };
  const category = { facets: { format: 'team' }, participants: [a, b, a, c, laterTeam] };
  const teams = bracketEntrants(category);
  assert.deepEqual(teams.map(({ id, name }) => [id, name]), [
    ['1', 'Club Brașov 1'], ['4', 'Club Sibiu 1'], ['12', 'Club Brașov 2'],
  ]);
  assert.deepEqual(teams[0].members, ['Ana', 'Ioana']);
  assert.deepEqual(teams[2].members, ['Ana']);
  assert.equal(bracketEntrants({ ...category, participants: [laterTeam] })[0].name, 'Club Brașov 1');
  assert.deepEqual(bracketEntrants({ ...category, detailsPublished: false }), []);
  assert.deepEqual(bracketEntrants({ ...category, participants: [{ ...a, team: null }] }), []);
  assert.equal(bracketEntrants({ ...category, facets: { format: 'individual' } }).length, 3);
});
