import test from 'node:test';
import assert from 'node:assert/strict';
import { createScore, changeScore, remainingTime, formatTime, kataFlagWinner } from '../public/score-model.js';
import { newDraw, saveDraw, restoreDraw, readDraw, drawKey, scoreKey, bracketMatchScores, matchContext, prepareMatch, currentScore, updateMatch, upcomingMatch } from '../public/score-session.js';
import { bracketRounds, podiumPlaces } from '../public/bracket-model.js';
import { diplomaPages } from '../public/diploma-pdf.js';
import { withoutGroupSuffix } from '../public/category-names.js';
import { formatKataMark, kataPodium, kataStage, openKataField, openKataRanking, openKataScore, recordKataMarks } from '../public/open-kata-model.js';

test('Kata Open keeps three whole marks per performance and shows the sum in tenths', () => {
  const { marks, sum } = openKataScore([61, 63, 73]);
  assert.deepEqual(marks.map(formatKataMark), ['6.1', '6.3', '7.3']);
  assert.equal(formatKataMark(sum), '19.7');
  assert.equal(formatKataMark(60), '6.0');
  for (const invalid of [[61, 63], [61, 63, 73, 71], [61, null, 73], [61, 6.3, 73], [61, -1, 73], Array(3)]) {
    assert.throws(() => openKataScore(invalid));
  }
});

test('Kata Open orders by total, then strongest minimum, then strongest maximum, keeping exact ties', () => {
  const marks = { andrei: [61, 62, 65], mihai: [60, 63, 65], ioana: [66, 60, 62],
    dan: [62, 66, 60], ana: [58, 60, 71] };
  const entrants = ['mihai', 'ioana', 'andrei', 'dan', 'ana', 'pending'].map(id => ({ id }));
  assert.deepEqual(openKataRanking(entrants, marks).map(row => [row.entrant.id, row.place]), [
    ['ana', 1], ['andrei', 2], ['ioana', 3], ['dan', 3], ['mihai', 5],
  ]);
  assert.deepEqual(openKataRanking(entrants, { dan: [60, 60, 60] }).map(row => row.entrant.id), ['dan']);
});

test('Kata Open waits for flag matches and takes eight qualifiers in bracket order including byes', () => {
  const slots = Array.from({ length: 16 }, (_, index) => index % 2 === 0 || index === 1 ? { id: index + 1 } : null);
  assert.equal(openKataField({ slots, winners: {} }), null);
  assert.deepEqual(openKataField({ slots, winners: { '0-0': 2 } }).map(person => person.id), [2, 3, 5, 7, 9, 11, 13, 15]);
  assert.deepEqual(openKataField({ slots: slots.slice(0, 8), winners: {} }), slots.slice(0, 8).filter(Boolean));
});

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
  const entrants = Array.from({ length: 16 }, (_, i) => ({ id: 'a' + i, name: 'Sportiv ' + i, club: '', members: [] }));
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
  assert.equal(kataStage(latest, 'quarters'), null);
  for (let i = 1; i < 8; i++) {
    const id = '0-' + i;
    prepareMatch(latest, id, store);
    updateMatch(category.id, draw.drawId, id, { type: 'flags', side: 'red', amount: 2 }, store);
    updateMatch(category.id, draw.drawId, id, { type: 'finish', side: 'red' }, store);
  }
  const qualified = readDraw(category.id, store);
  assert.equal(kataStage(qualified, 'quarters').entrants.length, 8);
  assert.equal(upcomingMatch(qualified, '0-7'), null);
  assert.throws(() => prepareMatch(qualified, '1-0', store), /note/);
  const first = kataStage(qualified, 'quarters').next.id;
  saveDraw(recordKataMarks(qualified, 'quarters', 0, first, [60, 63, 74], 1000), store);
  updateMatch(category.id, draw.drawId, '0-0', { type: 'reset' }, store);
  assert.deepEqual(readDraw(category.id, store).openKata, {});
});

test('Kata Open resolves repeated multi-way ties within the group before advancing, then starts the podium scores from zero', () => {
  const slots = ['a', 'b', 'c', 'd', 'e', 'f', null, null].map(id => id && ({ id }));
  let draw = { state: { slots, winners: {} }, openKata: {} };
  function perform(stage, pass, id, mark) {
    draw = recordKataMarks(draw, stage, pass, id, [mark, mark, mark], 1000);
  }
  for (const [id, mark] of Object.entries({ a: 88, b: 79, c: 72, d: 60, e: 60, f: 60 })) perform('quarters', 0, id, mark);
  assert.equal(kataStage(draw, 'semis'), null);
  assert.throws(() => perform('quarters', 1, 'a', 99));
  perform('quarters', 1, 'd', 52);
  perform('quarters', 1, 'e', 70);
  perform('quarters', 1, 'f', 70);
  perform('quarters', 2, 'e', 82);
  perform('quarters', 2, 'f', 90);
  assert.deepEqual(kataStage(draw, 'semis').entrants.map(person => person.id), ['a', 'b', 'c', 'f']);
  for (const [id, mark] of Object.entries({ a: 60, b: 61, c: 70, f: 71 })) perform('semis', 0, id, mark);
  assert.deepEqual(kataPodium(draw).map(({ entrant, place }) => [entrant.id, place]), [['f', 1], ['c', 2], ['b', 3], ['a', 3]]);
  assert.throws(() => perform('semis', 0, 'f', 72));
});

test('one to four Kata Open athletes start directly at podium scoring, including a single entrant', () => {
  for (let count = 1; count <= 4; count++) {
    const entrants = Array.from({ length: count }, (_, n) => ({ id: String(n), name: 'Sportiv ' + n }));
    let draw = newDraw({ id: 'MKATOPEN1', fullName: 'Kata Open' }, entrants);
    assert.equal(kataStage(draw, 'quarters'), null);
    for (const person of kataStage(draw, 'semis').entrants) {
      draw = recordKataMarks(draw, 'semis', 0, person.id, [60, 61, 62 + Number(person.id)], 1000);
    }
    assert.deepEqual(kataPodium(draw).map(row => row.place), [1, 2, 3, 3].slice(0, count));
  }
});

test('published Open draws adopt grades until an elimination match in the last eight has been opened', () => {
  const { entrants } = fixture();
  const category = { id: 'MKATOPEN3A', fullName: 'Kata Open' };
  const store = storage();
  const legacy = newDraw(category, entrants);
  delete legacy.openKata;
  saveDraw(legacy, store);
  assert.deepEqual(readDraw(category.id, store).openKata, {});
  const oldScore = createScore(matchContext(legacy, '0-0'));
  store.setItem(scoreKey(legacy.drawId, '0-0'), JSON.stringify(oldScore));
  assert.equal(readDraw(category.id, store).openKata, undefined);
  assert.deepEqual(currentScore(category.id, legacy.drawId, '0-0', store).scores, { red: 0, blue: 0 });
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
