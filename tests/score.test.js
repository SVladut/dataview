import test from 'node:test';
import assert from 'node:assert/strict';
import { createScore, changeScore, remainingTime, formatTime, kataFlagWinner } from '../public/score-model.js';
import { newDraw, saveDraw, restoreDraw, readDraw, drawKey, scoreKey, bracketMatchScores, matchContext, prepareMatch, currentScore, updateMatch, upcomingMatch } from '../public/score-session.js';
import { bracketRounds, podiumPlaces } from '../public/bracket-model.js';
import { diplomaPages } from '../public/diploma-pdf.js';
import { withoutGroupSuffix } from '../public/category-names.js';

test('public category labels omit the group suffix and leave other suffixes unchanged', () => {
  assert.equal(withoutGroupSuffix('Kata Feminin 11–12 ani 8–7 KYU · Grupa A'),
    'Kata Feminin 11–12 ani 8–7 KYU');
  assert.equal(withoutGroupSuffix('Kata Feminin 11–12 ani 8–7 KYU · Grupa AB'),
    'Kata Feminin 11–12 ani 8–7 KYU');
  assert.equal(withoutGroupSuffix('Kata Feminin 11–12 ani 8–7 KYU · Începători'),
    'Kata Feminin 11–12 ani 8–7 KYU · Începători');
});

test('diplomas have one page per medalist and inherit the team place and member club', () => {
  const places = [
    { place: 1, entrant: { name: 'Ștefan Test', club: 'Club A', members: [] } },
    { place: 3, entrant: { name: 'Echipa 2', club: 'Club A · Club B', members: ['Ana Țară', 'Ioana Mureș'],
      memberClubs: ['Club A', 'Club B'] } },
    { place: 3, entrant: { name: 'Echipa 3', club: 'Club C', members: ['Radu Pop'] } },
    { place: 4, entrant: { name: 'Sportiv fără medalie', club: 'Club C' } },
  ];
  assert.deepEqual(diplomaPages(places), [
    { name: 'ȘTEFAN TEST', club: 'Club A', place: 1 },
    { name: 'ANA ȚARĂ', club: 'Club A', place: 3 },
    { name: 'IOANA MUREȘ', club: 'Club B', place: 3 },
    { name: 'RADU POP', club: 'Club C', place: 3 },
  ]);
});

const context = { categoryId: 'MKU1', drawId: 'draw', matchId: '0-0', epoch: 0,
  red: { id: 'red' }, blue: { id: 'blue' } };
const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
};

test('clock uses a deadline so hidden windows and late subscribers show the same remaining time', () => {
  let match = changeScore(createScore(context), { type: 'start' }, 1000);
  assert.equal(remainingTime(match, 12500), 48500);
  assert.equal(formatTime(remainingTime(match, 12500)), '00:49');
  match = changeScore(match, { type: 'pause' }, 12500);
  assert.equal(remainingTime(match, 80000), 48500);
  match = changeScore(match, { type: 'start' }, 90000);
  match = changeScore(match, { type: 'adjust', seconds: 1 }, 90500);
  assert.equal(remainingTime(match, 90500), 49000);
  assert.equal(remainingTime(match, 200000), 0);
  match = changeScore(match, { type: 'expire' }, 200000);
  assert.equal(match.running, false);
  assert.equal(match.winner, null);
  assert.equal(formatTime(0), '00:00');
});

test('scores never go negative, penalty circles toggle independently and only the operator confirms a winner', () => {
  let match = createScore(context);
  match = changeScore(match, { type: 'score', side: 'red', amount: -1 });
  assert.equal(match.scores.red, 0);
  match = changeScore(match, { type: 'score', side: 'blue', amount: 1 });
  match = changeScore(match, { type: 'penalty', side: 'red', index: 3 });
  assert.equal(match.penalties.red[3], true);
  assert.equal(match.penalties.blue[3], false);
  assert.equal(match.winner, null);
  match = changeScore(match, { type: 'finish', side: 'red' });
  assert.equal(match.winner, 'red');
  assert.equal(match.running, false);
  assert.throws(() => changeScore(match, { type: 'score', side: 'red', amount: 1 }));
  match = changeScore(match, { type: 'reset' });
  assert.equal(match.winner, null);
  assert.deepEqual(match.scores, { red: 0, blue: 0 });
  assert.ok(match.penalties.red.every(active => !active));
});

test('duration changes require a stopped clock and invalid score commands are rejected', () => {
  let match = changeScore(createScore(context), { type: 'duration', seconds: 90 });
  assert.equal(match.remainingMs, 90000);
  match = changeScore(match, { type: 'start' });
  assert.throws(() => changeScore(match, { type: 'duration', seconds: 120 }));
  assert.throws(() => changeScore(match, { type: 'score', side: 'wrong', amount: 1 }));
  assert.throws(() => changeScore(match, { type: 'penalty', side: 'red', index: 6 }));
  assert.throws(() => changeScore(match, { type: 'adjust', seconds: 999 }));
});

test('individual, Open and team Kata split three flags and confirm only the majority', () => {
  for (const categoryId of ['FKAT1AB', 'MKATOPEN2', 'MKTEAM1A']) {
    let match = createScore({ ...context, categoryId });
    assert.equal(match.remainingMs, 0);
    assert.equal(kataFlagWinner(match), null);
    assert.throws(() => changeScore(match, { type: 'finish', side: 'red' }));
    assert.throws(() => changeScore(match, { type: 'start' }));
    assert.throws(() => changeScore(match, { type: 'penalty', side: 'blue', index: 0 }));
    for (const [side, opponent] of [['red', 'blue'], ['blue', 'red']]) {
      for (const amount of [1, 2, 3]) {
        match = changeScore(match, { type: 'flags', side, amount });
        assert.deepEqual(match.scores, { [side]: amount, [opponent]: 3 - amount });
        assert.equal(kataFlagWinner(match), amount === 1 ? opponent : side);
        assert.equal(match.winner, null);
      }
    }
    assert.throws(() => changeScore(match, { type: 'finish', side: 'red' }));
    match = changeScore(match, { type: 'finish', side: 'blue' });
    assert.equal(match.winner, 'blue');
    assert.throws(() => changeScore(match, { type: 'flags', side: 'red', amount: 3 }));
    match = changeScore(match, { type: 'reset' });
    assert.equal(kataFlagWinner(match), null);
    assert.deepEqual(match.scores, { red: 0, blue: 0 });
  }
  assert.throws(() => changeScore(createScore(context), { type: 'flags', side: 'red', amount: 2 }));
});

test('the first Kata vote replaces a legacy live score and stops its old clock', () => {
  const legacy = changeScore(createScore(context), { type: 'start' }, 1000);
  legacy.categoryId = 'FKAT1A';
  legacy.scores.red = 5;
  legacy.penalties.blue[0] = true;
  assert.equal(kataFlagWinner(legacy), null);
  const voted = changeScore(legacy, { type: 'flags', side: 'red', amount: 3 }, 2000);
  assert.deepEqual(voted.scores, { red: 3, blue: 0 });
  assert.equal(voted.running, false);
  assert.equal(voted.deadline, null);
  assert.equal(voted.remainingMs, 0);
  assert.ok(voted.penalties.blue.every(active => !active));
});

function fixture() {
  const category = { id: 'MKU1', fullName: 'Kumite Masculin 8–9 ani 8–7 KYU' };
  const entrants = Array.from({ length: 4 }, (_, i) => ({ id: `a${i}`, name: `Sportiv ${i}`, club: `Club ${i}`, members: [] }));
  const store = storage();
  const draw = saveDraw(newDraw(category, entrants), store);
  return { category, entrants, store, draw };
}

test('the complemented Kata vote survives navigation and sends its winner through the bracket', () => {
  const { entrants } = fixture();
  const store = storage();
  const category = { id: 'FKATOPEN1A', fullName: 'Kata Open' };
  const draw = saveDraw(newDraw(category, entrants), store);
  const match = prepareMatch(draw, '0-0', store);
  updateMatch(category.id, draw.drawId, '0-0', { type: 'flags', side: 'red', amount: 1 }, store);
  const saved = currentScore(category.id, draw.drawId, '0-0', store);
  assert.deepEqual(saved.scores, { red: 1, blue: 2 });
  updateMatch(category.id, draw.drawId, '0-0', { type: 'finish', side: 'blue' }, store);
  const latest = readDraw(category.id, store);
  assert.equal(latest.state.winners['0-0'], match.blue.id);
  assert.deepEqual(latest.results['0-0'].scores, { red: 1, blue: 2 });
});

test('draw, scores and confirmed winners survive navigation and advance the correct red/blue entrant', () => {
  const { category, entrants, store, draw } = fixture();
  assert.equal(restoreDraw(category, [...entrants].reverse(), store).drawId, draw.drawId);
  const first = prepareMatch(draw, '0-0', store);
  const update = action => updateMatch(category.id, draw.drawId, '0-0', action, store, 1000);
  update({ type: 'score', side: 'blue', amount: 1 });
  update({ type: 'penalty', side: 'red', index: 0 });
  update({ type: 'finish', side: 'blue' });
  const saved = currentScore(category.id, draw.drawId, '0-0', store);
  assert.equal(saved.scores.blue, 1);
  assert.equal(saved.penalties.red[0], true);
  assert.equal(saved.finishedAt, 1000);
  assert.equal(readDraw(category.id, store).state.winners['0-0'], first.blue.id);
  assert.equal(readDraw(category.id, store).results['0-0'].winner, 'blue');
  assert.equal(prepareMatch(readDraw(category.id, store), '0-0', store).winner, 'blue');
  assert.throws(() => prepareMatch(readDraw(category.id, store), '1-0', store), /pregătit/);
});

test('the bracket reads saved points for each side and discards invalidated scores', () => {
  const { category, entrants, store, draw } = fixture();
  const readPoints = (round, index) => {
    const latest = readDraw(category.id, store);
    return bracketMatchScores(latest, bracketRounds(latest.state)[round][index], store);
  };
  const update = (id, action) => updateMatch(category.id, draw.drawId, id, action, store, 1000);
  assert.equal(readPoints(0, 0), null);
  prepareMatch(draw, '0-0', store);
  update('0-0', { type: 'score', side: 'blue', amount: 1 });
  assert.deepEqual(readPoints(0, 0), { red: 0, blue: 1 });
  update('0-0', { type: 'finish', side: 'red' });
  store.setItem(scoreKey(draw.drawId, '0-0'), 'null');
  assert.deepEqual(readPoints(0, 0), { red: 0, blue: 1 });

  prepareMatch(draw, '0-1', store);
  update('0-1', { type: 'finish', side: 'red' });
  assert.deepEqual(readPoints(0, 1), { red: 0, blue: 0 });
  prepareMatch(draw, '1-0', store);
  update('1-0', { type: 'score', side: 'red', amount: 1 });
  assert.deepEqual(readPoints(1, 0), { red: 1, blue: 0 });

  prepareMatch(draw, '0-0', store);
  update('0-0', { type: 'finish', side: 'blue' });
  assert.equal(readPoints(1, 0), null);
  const smaller = restoreDraw(category, entrants.slice(0, 3), store);
  const bye = bracketRounds(smaller.state)[0].find(match => match.automatic);
  assert.equal(bracketMatchScores(smaller, bye, store), null);
  assert.equal(readPoints(0, 1), null);
});

test('renaming saved teams preserves the draw, the completed match and the podium', () => {
  const category = { id: 'MKTEAM1', fullName: 'Kata echipe Masculin 6–7 ani' };
  const store = storage();
  const oldEntrants = [
    { id: '3', name: 'Echipa 3', club: 'Club A', members: ['Ana'] },
    { id: '7', name: 'Echipa 7', club: 'Club A', members: ['Ioana'] },
  ];
  // Simulează o finală salvată de versiunea care folosea etichetele vechi.
  const draw = saveDraw(newDraw(category, oldEntrants), store);
  const context = matchContext(draw, '0-0');
  const result = { ...createScore(context), scores: { red: 2, blue: 1 }, winner: 'red' };
  delete result.scoring;
  draw.state.winners['0-0'] = context.red.id;
  draw.results['0-0'] = result;
  saveDraw(draw, store);
  store.setItem(scoreKey(draw.drawId, '0-0'), JSON.stringify(result));

  const entrants = oldEntrants.map((team, index) => ({ ...team, name: `Club A ${index + 1}` }));
  const reopened = restoreDraw(category, entrants, store);
  assert.equal(reopened.drawId, draw.drawId);
  const saved = currentScore(category.id, draw.drawId, '0-0', store);
  assert.deepEqual(saved.scores, result.scores);
  assert.equal(saved.winner, 'red');
  assert.equal(saved.red.name, entrants.find(team => team.id === context.red.id).name);
  assert.equal(podiumPlaces(reopened.state)[0].entrant.name, saved.red.name);
});

test('resetting or correcting an earlier match invalidates downstream scores even if the same finalists return', () => {
  const { category, store, draw } = fixture();
  for (const id of ['0-0', '0-1']) {
    prepareMatch(readDraw(category.id, store), id, store);
    updateMatch(category.id, draw.drawId, id, { type: 'finish', side: 'red' }, store);
  }
  const final = prepareMatch(readDraw(category.id, store), '1-0', store);
  updateMatch(category.id, draw.drawId, '1-0', { type: 'score', side: 'red', amount: 1 }, store);
  updateMatch(category.id, draw.drawId, '1-0', { type: 'finish', side: 'red' }, store);
  updateMatch(category.id, draw.drawId, '0-0', { type: 'reset' }, store);
  assert.equal(readDraw(category.id, store).state.winners['1-0'], undefined);
  assert.equal(readDraw(category.id, store).results['1-0'], undefined);
  assert.throws(() => currentScore(category.id, draw.drawId, '1-0', store));
  updateMatch(category.id, draw.drawId, '0-0', { type: 'finish', side: 'red' }, store);
  const replay = prepareMatch(readDraw(category.id, store), '1-0', store);
  assert.equal(replay.red.id, final.red.id);
  assert.equal(replay.blue.id, final.blue.id);
  assert.notEqual(replay.epoch, final.epoch);
  assert.equal(replay.winner, null);
  assert.equal(replay.scores.red, 0);
});

test('redrawing blocks stale windows, and changed registrations rebuild the stored draw', () => {
  const { category, entrants, store, draw } = fixture();
  prepareMatch(draw, '0-0', store);
  const replacement = saveDraw(newDraw(category, entrants), store);
  assert.notEqual(draw.drawId, replacement.drawId);
  assert.throws(() => updateMatch(category.id, draw.drawId, '0-0', { type: 'finish', side: 'red' }, store), /modificată/);
  const changed = restoreDraw(category, entrants.slice(1), store);
  assert.notEqual(changed.drawId, replacement.drawId);
  store.setItem(drawKey(category.id), '{');
  assert.ok(restoreDraw(category, entrants, store).drawId);
  assert.throws(() => matchContext(changed, '99-99'));
});

test('up next contains only known, unplayed opponents from this category and progresses to the final', () => {
  const { category, store, draw } = fixture();
  assert.equal(upcomingMatch(draw, '0-0').matchId, '0-1');
  assert.equal(upcomingMatch(draw, '0-0').categoryId, category.id);
  for (const id of ['0-0', '0-1']) {
    prepareMatch(readDraw(category.id, store), id, store);
    updateMatch(category.id, draw.drawId, id, { type: 'finish', side: 'red' }, store);
  }
  const next = upcomingMatch(readDraw(category.id, store), '0-1');
  assert.equal(next.matchId, '1-0');
  assert.equal(next.roundName, 'Finală');
  assert.ok(next.red.name);
  assert.ok(next.blue.name);
  prepareMatch(readDraw(category.id, store), '1-0', store);
  updateMatch(category.id, draw.drawId, '1-0', { type: 'finish', side: 'red' }, store);
  assert.equal(upcomingMatch(readDraw(category.id, store), '1-0'), null);
});
