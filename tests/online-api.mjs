// Integrare cu instanța locală de test. Suprascrie catalogul de înscrieri al acestei instanțe.
import assert from 'node:assert/strict';
import { buildCompetition } from '../public/model.js';
import { bracketEntrants, bracketRounds, groupSuffix, splitEntrants } from '../public/bracket-model.js';
import { drawKey, newDraw, prepareMatch, scoreKey, updateMatch } from '../public/score-session.js';
import { courseKey, newCourse, restoreCourse, updateCourse } from '../public/course-session.js';

const url = new URL(process.env.VICTORYCUP_TEST_API ?? 'http://127.0.0.1:18080');
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname), 'Testul poate folosi doar API-ul local.');
const operator = process.env.OPERATOR_KEY;
const printer = process.env.PRINT_AGENT_KEY;
assert.ok(operator && printer && operator !== printer, 'Configurează cheile de test ale operatorului și agentului.');

async function api(path, { method = 'GET', body, key, token, cookie, requestHeaders } = {}) {
  const headers = new Headers(requestHeaders);
  if (body) headers.set('Content-Type', 'application/json');
  if (key) headers.set('Authorization', `Bearer ${key}`);
  if (token) headers.set('X-Print-Claim', token);
  if (cookie) headers.set('Cookie', cookie);
  return fetch(new URL(`/api/${path}`, url), { method, headers, body: body && JSON.stringify(body) });
}

async function expect(response, code) {
  if (response.status !== code) assert.fail(`Așteptat HTTP ${code}, primit ${response.status}: ${await response.text()}`);
  return response;
}

const sample = {
  updatedAt: '2026-11-30T10:00:00Z',
  athletes: Array.from({ length: 8 }, (_, i) => ({ id: `a${i}`, name: `Ștefan Test ${i}`, club: `Club ${Math.floor(i / 2)}` })),
  categories: [{ id: 'MKTEAM1', name: 'MKTEAM1', kind: 'team' }, { id: 'FT1', name: 'FT1' }],
  registrations: Array.from({ length: 8 }, (_, i) => ({ athleteId: `a${i}`, categoryId: 'MKTEAM1', team: 1 + Math.floor(i / 2) }))
    .concat(Array.from({ length: 5 }, (_, i) => ({ athleteId: `a${i}`, categoryId: 'FT1' }))),
  billing: { source: 'database', currency: 'RON', clubs: [
    { name: 'Club 0', individualMinor: 2000, teamMinor: 1000, totalMinor: 3000 },
    { name: 'Club fără sportivi', individualMinor: 4000, teamMinor: 0, totalMinor: 4000 },
  ] },
};
const originalCatalog = await (await expect(await api('registrations'), 200)).json();
const login = await expect(await api('operator/login', { method: 'POST', body: { key: operator } }), 204);
const cookie = login.headers.get('set-cookie').split(';')[0];
const secondLogin = await expect(await api('operator/login', { method: 'POST', body: { key: operator } }), 204);
const otherDevice = secondLogin.headers.get('set-cookie').split(';')[0];
assert.notEqual(otherDevice, cookie);
await expect(await api('registrations', { method: 'PUT', body: sample }), 401);
await expect(await api('operator/diplomas', { key: printer }), 401);
await expect(await api('print/claim', { method: 'POST', key: operator }), 401);
await expect(await api('print-desk/files'), 401);
await expect(await api('print-desk/login', { method: 'POST', body: { key: 'incorrect' } }), 401);
const deskLogin = await expect(await api('print-desk/login', {
  method: 'POST', body: { key: process.env.PRINT_DESK_CODE || '1234' },
}), 204);
const deskCookie = deskLogin.headers.get('set-cookie').split(';')[0];
await expect(await api('operator/diplomas', { cookie: deskCookie }), 401);
const deskClaim = () => api('print-desk/claim', {
  method: 'POST', cookie: deskCookie, requestHeaders: { 'X-Print-Desk': '1' },
});

function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

async function upload(category, document, expected = document, requireReview) {
  const path = `categories/${category}/state`;
  const state = await (await api(path)).json();
  const body = { revision: state.revision, document, requireReview };
  const saved = await (await expect(await api(path, { method: 'PUT', body, cookie }), 200)).json();
  assert.equal(saved.revision, state.revision + 1);
  assert.deepEqual((await (await api(path)).json()).document, expected);
  await expect(await api(path, { method: 'PUT', body, cookie }), 409);
}

async function view(tatami) {
  return (await expect(await api(`displays/${tatami}/view`), 200)).json();
}

async function claim() {
  const responses = await Promise.all([1, 2].map(() => api('print/claim', { method: 'POST', key: printer })));
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 204]);
  const job = await responses.find(response => response.status === 200).json();
  const options = { key: printer, token: job.token };
  await expect(await api(`print/${job.id}/pdf`, { ...options, token: '00000000-0000-0000-0000-000000000000' }), 409);
  const pdf = await expect(await api(`print/${job.id}/pdf`, options), 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.ok((await pdf.text()).startsWith('%PDF-'));
  await expect(await api(`print/${job.id}/begin`, { ...options, method: 'POST' }), 204);
  await expect(await api('print/claim', { method: 'POST', key: printer }), 204);
  return { job, options: { ...options, method: 'POST' } };
}

try {
  await expect(await api('registrations', { method: 'PUT', body: sample, cookie }), 204);
  const stats = await expect(await api('statistics'), 200);
  const report = (await stats.json()).report;
  assert.deepEqual(report.totals, { athleteCount: 8, registrationCount: 13, populatedCategoryCount: 2 });
  assert.equal(report.totalMinor, 7000);
  assert.equal(report.clubs.find(club => club.id === 'club fara sportivi').athleteCount, 0);
  assert.equal(report.clubs.find(club => club.id === 'club 1').payment, null);
  await expect(await api('statistics', { requestHeaders: { 'If-None-Match': stats.headers.get('etag') } }), 304);
  const overview = await (await expect(await api('registrations?withTotals=true'), 200)).json();
  assert.deepEqual(overview.statisticsTotals, report.totals);
  assert.deepEqual(overview.statisticsCategories.MKTEAM1, { athleteCount: 8, registrationCount: 8, teamCount: 4 });
  const invalid = structuredClone(sample);
  invalid.billing.clubs[0].totalMinor += 1;
  await expect(await api('registrations', { method: 'PUT', body: invalid, cookie }), 400);
  assert.equal((await fetch(new URL('/data/registrations.json', url))).status, 404);

  const [teams, course] = buildCompetition(sample).categories.sort((a, b) => b.id.localeCompare(a.id));
  const rankings = async () => (await (await expect(await api('rankings'), 200)).json());
  const initialRanks = await rankings();
  assert.deepEqual(initialRanks.clubs.filter(row => /^Club [0-3]$/.test(row.name)).map(row => row.points), [0, 0, 0, 0]);
  const teamsStorage = storage();
  const timetableStatus = async categoryId => {
    const rows = await (await expect(await api('brackets/timetable/progress'), 200)).json();
    return rows.find(row => row.categoryId === categoryId)?.status;
  };
  const draw = newDraw(teams, bracketEntrants(teams));
  teamsStorage.setItem(drawKey(teams.id), JSON.stringify(draw));
  const scores = {};
  const firstScore = prepareMatch(draw, '0-0', teamsStorage);
  scores['0-0'] = JSON.parse(teamsStorage.getItem(scoreKey(draw.drawId, '0-0')));
  const path = `categories/${teams.id}/state`;
  const initial = await (await expect(await api(path), 200)).json();
  assert.ok(!(await (await expect(await api('brackets'), 200)).json()).some(row => row.categoryId === teams.id));
  const idle = await view('tatami-test');
  assert.equal(idle.display.selection, null);
  const firstSelection = { category: teams.id, draw: draw.drawId, match: '0-0', epoch: firstScore.epoch };
  const initialWrite = { revision: initial.revision, document: { draw, scores, course: null } };
  await expect(await api(path, { method: 'PUT', cookie, body: {
    ...initialWrite, display: { tatami: 'tatami-test', snapshot: { revision: idle.display.revision + 1, selection: firstSelection } },
  } }), 409);
  assert.equal((await (await api(path)).json()).revision, initial.revision);
  await expect(await api(path, { method: 'PUT', cookie, body: {
    ...initialWrite, display: { tatami: 'tatami-test', snapshot: { revision: idle.display.revision, selection: firstSelection } },
  } }), 200);
  const firstDisplay = await view('tatami-test');
  assert.equal(firstDisplay.display.selection.match, '0-0');
  assert.equal(firstDisplay.state.document.draw.drawId, draw.drawId);
  const official = (await (await expect(await api('brackets'), 200)).json()).find(row => row.categoryId === teams.id);
  assert.deepEqual(official, { categoryId: teams.id, categoryName: draw.categoryName });
  const publicDraw = (await (await expect(await api(path), 200)).json()).document.draw;
  assert.deepEqual(publicDraw, draw);
  assert.equal(await timetableStatus(teams.id), undefined);
  await expect(await api(path, { method: 'PUT', cookie: otherDevice, body: {
    revision: firstDisplay.state.revision,
    document: { ...firstDisplay.state.document, draw: { ...draw, drawId: crypto.randomUUID() } },
  } }), 409);
  await expect(await api(path, { method: 'PUT', cookie: otherDevice, body: {
    revision: firstDisplay.state.revision,
    document: { ...firstDisplay.state.document, draw: { ...draw, state: { ...draw.state, slots: [...draw.state.slots].reverse() } } },
  } }), 409);
  await expect(await api(path, { method: 'PUT', cookie: otherDevice, body: {
    revision: firstDisplay.state.revision, document: { ...firstDisplay.state.document, draw: null },
  } }), 409);
  assert.ok(Math.abs(firstDisplay.state.serverTime - Date.now()) < 10000);
  assert.equal((await view('alt-tatami')).display.selection, null);
  const scoreRed = structuredClone(firstDisplay.state.document);
  const scoreBlue = structuredClone(firstDisplay.state.document);
  scoreRed.scores['0-0'].scores = { red: 2, blue: 1 };
  scoreBlue.scores['0-0'].scores = { red: 1, blue: 2 };
  const edits = await Promise.all([[cookie, scoreRed], [otherDevice, scoreBlue]].map(([session, document]) => api(path, {
    method: 'PUT', cookie: session, body: { revision: firstDisplay.state.revision, document },
  })));
  assert.deepEqual(edits.map(response => response.status).sort(), [200, 409]);
  const accepted = (await view('tatami-test')).state.document.scores['0-0'].scores;
  assert.equal(accepted.red + accepted.blue, 3);
  teamsStorage.setItem(scoreKey(draw.drawId, '0-0'), JSON.stringify((await view('tatami-test')).state.document.scores['0-0']));

  for (const id of ['0-0', '0-1', '1-0']) {
    prepareMatch(draw, id, teamsStorage);
    updateMatch(teams.id, draw.drawId, id, { type: 'flags', side: 'red', amount: 2 }, teamsStorage);
    updateMatch(teams.id, draw.drawId, id, { type: 'finish', side: 'red' }, teamsStorage);
    scores[id] = JSON.parse(teamsStorage.getItem(scoreKey(draw.drawId, id)));
    await upload(teams.id, { draw: JSON.parse(teamsStorage.getItem(drawKey(teams.id))), scores, course: null });
    assert.equal(await timetableStatus(teams.id), id === '1-0' ? 'awaiting-print' : 'started');
  }
  const finalSelection = { category: teams.id, draw: draw.drawId, match: '1-0', epoch: scores['1-0'].epoch, podium: true };
  const teamRanks = await rankings();
  assert.deepEqual(teamRanks.athletes.filter(row => row.name.startsWith('ȘTEFAN TEST ')).map(row => row.points), [3, 3, 2, 2, 1, 1, 1, 1]);
  assert.equal(teamRanks.clubs.filter(row => /^Club [0-3]$/.test(row.name)).reduce((sum, row) => sum + row.points, 0), 14);
  const sharedPdf = await expect(await api('brackets/pdf', { method: 'POST', body: { categories: [teams.id] } }), 200);
  assert.equal(sharedPdf.headers.get('content-type'), 'application/pdf');
  assert.match(sharedPdf.headers.get('content-disposition'), /VictoryCup-Trageri\.pdf/);
  assert.equal(Buffer.from(await sharedPdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  await expect(await api('brackets/pdf', { method: 'POST', body: { categories: [course.id] } }), 200);
  await expect(await api('displays/tatami-test', { method: 'PUT', cookie: otherDevice,
    body: { revision: firstDisplay.display.revision, selection: finalSelection } }), 200);
  assert.equal((await view('tatami-test')).display.selection.podium, true);
  const first = await claim();
  assert.equal(first.job.categoryId, teams.id);
  await expect(await api(`print/${first.job.id}/complete`, first.options), 204);
  await expect(await api(`print/${first.job.id}/complete`, first.options), 204);
  const firstFile = (await (await api('operator/diplomas', { cookie })).json()).find(file => file.id === first.job.id);
  assert.equal(firstFile.printed, true);
  assert.equal(await timetableStatus(teams.id), 'printed');
  assert.deepEqual(await rankings(), teamRanks);

  const timedState = async id => (await (await expect(await api(`categories/${id}/state`), 200)).json());
  const timedTag = (await expect(await api('registrations'), 200)).headers.get('etag');
  const initialCourse = newCourse(course);
  await upload(course.id, { draw: null, course: initialCourse, scores: {} });
  const timedParent = await timedState(course.id);
  const timedGroups = splitEntrants(bracketEntrants(course), 2).map((people, index) => {
    const suffix = groupSuffix(index);
    return newCourse({ id: course.id + suffix, fullName: `${course.fullName} · Grupa ${suffix}`, participants: people });
  });
  const timedSplit = session => api(`categories/${course.id}/split`, {
    method: 'POST', cookie: session, body: { revision: timedParent.revision, catalogTag: timedTag, courses: timedGroups },
  });
  assert.deepEqual((await Promise.all([timedSplit(cookie), timedSplit(otherDevice)])).map(response => response.status).sort(), [200, 409]);
  const splitCourse = await timedState(course.id);
  assert.deepEqual(splitCourse.document.groups.map(group => group.categoryId), timedGroups.map(group => group.categoryId));
  const timedCatalog = await (await expect(await api('registrations?withTotals=true'), 200)).json();
  assert.deepEqual(timedCatalog.categoryGroups.filter(group => group.parentCategoryId === course.id).map(group => group.slots),
    timedGroups.map(group => group.athletes));
  const timedDraws = await (await expect(await api('brackets?withRosters=true'), 200)).json();
  assert.deepEqual(timedDraws.filter(group => group.parentCategoryId === course.id).map(group => group.slots),
    timedGroups.map(group => group.athletes));
  const [firstTimed, secondTimed] = timedGroups;
  const firstTimedState = await timedState(firstTimed.categoryId);
  const secondTimedState = await timedState(secondTimed.categoryId);
  await expect(await api('athletes/adjust', { method: 'POST', cookie, body: {
    source: { categoryId: course.id, revision: splitCourse.revision, groupId: firstTimed.categoryId, groupRevision: firstTimedState.revision },
    destination: { categoryId: course.id, revision: splitCourse.revision, groupId: secondTimed.categoryId, groupRevision: secondTimedState.revision },
    athleteId: firstTimed.athletes[0].id, catalogTag: timedTag,
  } }), 204);
  const editedTimed = (await timedState(firstTimed.categoryId)).document.course;
  assert.deepEqual(editedTimed.athletes, firstTimed.athletes.slice(1));
  const otherTimed = (await timedState(secondTimed.categoryId)).document.course;
  assert.deepEqual(otherTimed.athletes, [...secondTimed.athletes, firstTimed.athletes[0]]);
  const timedResult = {
    ...editedTimed, runs: Object.fromEntries(editedTimed.athletes.map(({ id }, index) => [
      id, { elapsedMs: 2000 + index * 100, startedAt: null, finished: true, mistakes: 0, finishedAt: 10000 + index },
    ])),
  };
  await upload(firstTimed.categoryId, { draw: null, scores: {}, course: timedResult });
  const childDiplomas = await (await expect(await api('operator/diplomas', { cookie }), 200)).json();
  assert.ok(childDiplomas.some(file => file.categoryId === firstTimed.categoryId && file.active));
  const timedSelection = { category: firstTimed.categoryId, athlete: editedTimed.athletes[0].id, podium: true };
  await expect(await api('displays/timed-split', { method: 'PUT', cookie, body: { revision: 0, selection: timedSelection } }), 200);
  await expect(await api(`categories/${course.id}/cancel-split`, { method: 'POST', cookie, body: {
    revision: (await timedState(course.id)).revision,
  } }), 200);
  assert.equal((await timedState(firstTimed.categoryId)).document.withdrawn, true);
  assert.equal(await timetableStatus(firstTimed.categoryId), undefined);
  assert.deepEqual((await timedState(course.id)).document.course, initialCourse);
  assert.equal((await view('timed-split')).display.selection, null);

  const courseStorage = storage();
  restoreCourse(course, courseStorage);
  for (const [index, athlete] of course.participants.entries()) {
    updateCourse(course.id, athlete.id, { type: 'toggle' }, courseStorage, 1000);
    updateCourse(course.id, athlete.id, { type: 'toggle' }, courseStorage, 1500 + index * 100);
    updateCourse(course.id, athlete.id, { type: 'finish', count: index % 2 }, courseStorage, 2100 + index);
    if (index === 0) {
      await upload(course.id, { course: JSON.parse(courseStorage.getItem(courseKey(course.id))), scores: {}, draw: null });
      assert.equal(await timetableStatus(course.id), 'started');
    }
  }
  const courseResult = { course: JSON.parse(courseStorage.getItem(courseKey(course.id))), scores: {}, draw: null };
  await upload(course.id, courseResult, { ...courseResult, course: { ...courseResult.course, bronzeLimit: 3 },
    resultReview: 'pending' }, true);
  assert.equal(await timetableStatus(course.id), 'review-required');
  assert.deepEqual(await rankings(), teamRanks);
  await expect(await api('print/claim', { method: 'POST', key: printer }), 204);
  const reviewEndpoint = `operator/categories/${course.id}/results`;
  await expect(await api(reviewEndpoint), 401);
  const review = await (await expect(await api(reviewEndpoint, { cookie }), 200)).json();
  assert.deepEqual(review.placements.map(placement => placement.place), [1, 2, 3, 3, 3]);
  assert.equal(review.confirmed, false);
  await expect(await api('displays/alt-tatami', { method: 'PUT', cookie, body: {
    revision: 0, selection: { category: course.id, athlete: course.participants[4].id, podium: true },
  } }), 409);
  const confirmResults = revision => api(reviewEndpoint, { method: 'POST', cookie, body: { revision, tatami: '1' } });
  await expect(await confirmResults(review.revision - 1), 409);
  await expect(await confirmResults(review.revision), 204);
  const shown = (await view('1')).display;
  assert.equal(shown.selection.category, course.id);
  assert.equal(shown.selection.podium, true);
  await expect(await confirmResults(review.revision), 204);
  assert.deepEqual((await view('1')).display, shown);
  assert.equal(await timetableStatus(course.id), 'awaiting-print');
  await expect(await api('displays/alt-tatami', { method: 'PUT', cookie, body: {
    revision: 0, selection: { category: course.id, athlete: course.participants[4].id, podium: true },
  } }), 200);
  assert.equal((await view('alt-tatami')).state.document.course.runs[course.participants[4].id].finished, true);
  assert.equal((await view('tatami-test')).display.selection.category, teams.id);
  const second = await claim();
  assert.equal(second.job.categoryId, course.id);
  await expect(await api(`print/${second.job.id}/failed`, second.options), 204);
  await expect(await api('print/claim', { method: 'POST', key: printer }), 204);
  await expect(await api(`operator/diplomas/${second.job.id}/resolve`, { method: 'POST', cookie, body: { printed: false } }), 204);
  const claims = await Promise.all([deskClaim(), deskClaim()]);
  assert.deepEqual(claims.map(response => response.status).sort(), [200, 204]);
  const reserved = await claims.find(response => response.status === 200).json();
  assert.equal(reserved.id, second.job.id);
  await expect(await api(`print-desk/${reserved.id}/release`, { method: 'POST', cookie: deskCookie, token: reserved.token }), 204);
  const job = await (await expect(await deskClaim(), 200)).json();
  const route = 'print-desk/' + job.id;
  const options = { cookie: deskCookie, token: job.token };
  await expect(await api(route + '/pages', { ...options, token: reserved.token }), 409);
  const pages = await (await expect(await api(route + '/pages', options), 200)).json();
  assert.equal(pages.length, 5);
  for (const png of pages) assert.equal(Buffer.from(png, 'base64').subarray(1, 4).toString(), 'PNG');
  await expect(await api(route + '/begin', { ...options, method: 'POST' }), 204);
  await expect(await api(route + '/submitted', { ...options, method: 'POST' }), 204);
  await expect(await deskClaim(), 204);
  const deskFile = async () => (await (await api('print-desk/files', options)).json()).find(file => file.id === job.id);
  assert.equal((await deskFile()).printed, false);
  assert.equal(await timetableStatus(course.id), 'awaiting-print');
  await expect(await api(`print-desk/files/${job.id}/resolve`, { ...options, method: 'POST', body: { printed: true } }), 204);
  assert.equal((await deskFile()).printed, true);
  assert.equal(await timetableStatus(course.id), 'printed');

  // Preview is read-only; corrections create a new revision without changing the official results.
  const editorRoute = `print-desk/files/${job.id}`;
  await expect(await api(editorRoute + '/editor'), 401);
  const originalDiploma = await (await expect(await api(editorRoute + '/editor', { cookie: deskCookie }), 200)).json();
  assert.deepEqual(originalDiploma.document.pages.map(page => page.place), [1, 2, 3, 3, 3]);
  const preview = await (await expect(await api(editorRoute + '/preview', { cookie: deskCookie }), 200)).json();
  assert.equal(preview.length, 5);
  assert.equal((await deskFile()).printed, true);
  const editedDiploma = structuredClone(originalDiploma);
  editedDiploma.document.pages[0].name = 'Nume corectat';
  editedDiploma.document.pages[0].place = 2;
  const unsaved = await (await expect(await api(editorRoute + '/preview', {
    method: 'POST', cookie: deskCookie, body: editedDiploma,
  }), 200)).json();
  assert.equal(unsaved.length, 5);
  assert.equal((await deskFile()).revision, originalDiploma.revision);
  assert.equal((await deskFile()).printed, true);
  const officialCourse = await (await api(`categories/${course.id}/state`)).json();
  const rebuilt = await (await expect(await api(editorRoute + '/rebuild', {
    method: 'POST', cookie: deskCookie, body: editedDiploma,
  }), 200)).json();
  assert.equal(rebuilt.revision, originalDiploma.revision + 1);
  assert.equal(rebuilt.document.pages[0].name, 'NUME CORECTAT');
  assert.equal((await deskFile()).status, 'pending');
  assert.equal((await deskFile()).printed, false);
  assert.equal(await timetableStatus(course.id), 'awaiting-print');
  await expect(await api(`operator/diplomas/${job.id}/rebuild`, { method: 'POST', cookie, body: editedDiploma }), 409);
  const courseAfterEdit = await (await api(`categories/${course.id}/state`)).json();
  assert.equal(courseAfterEdit.revision, officialCourse.revision);
  assert.deepEqual(courseAfterEdit.document, officialCourse.document);
  const reprint = await claim();
  assert.equal(reprint.job.id, job.id);
  await expect(await api(`print/${reprint.job.id}/complete`, reprint.options), 204);

  const completed = await (await expect(await api(path), 200)).json();
  const redrawPath = `categories/${teams.id}/redraw`;
  const redraw = (session, proposed, revision = completed.revision) =>
    api(redrawPath, { method: 'POST', cookie: session, body: { revision, draw: proposed } });
  const replacement = newDraw(teams, bracketEntrants(teams));
  await expect(await redraw(undefined, replacement), 401);
  await expect(await redraw(cookie, completed.document.draw), 400);
  await expect(await redraw(cookie, replacement, completed.revision - 1), 409);
  const competing = newDraw(teams, bracketEntrants(teams));
  const published = await Promise.all([redraw(cookie, replacement), redraw(otherDevice, competing)]);
  assert.deepEqual(published.map(response => response.status).sort(), [200, 409]);
  const winningDraw = published[0].status === 200 ? replacement : competing;
  const current = await (await expect(await api(path), 200)).json();
  assert.equal(current.revision, completed.revision + 1);
  assert.deepEqual(current.document, { draw: winningDraw, course: null, scores: {} });
  assert.equal((await view('tatami-test')).display.selection, null);
  assert.equal((await view('alt-tatami')).display.selection.category, course.id);
  const listed = (await (await expect(await api('brackets'), 200)).json()).filter(row => row.categoryId === teams.id);
  assert.deepEqual(listed, [{ categoryId: teams.id, categoryName: winningDraw.categoryName }]);
  const files = await (await expect(await api('operator/diplomas', { cookie }), 200)).json();
  assert.equal(files.some(file => file.id === first.job.id && file.active), false);

  const roster = Array.from({ length: 20 }, (_, i) => ({ id: `kata-${i}`, name: `Sportiv Kata ${i}`, club: `Club ${i % 3}` }));
  const expanded = {
    ...sample, athletes: [...sample.athletes, ...roster],
    categories: [...sample.categories, { id: 'FKAT5', name: 'FKAT5' }],
    registrations: [...sample.registrations, ...roster.map(person => ({ athleteId: person.id, categoryId: 'FKAT5' }))],
  };
  await expect(await api('registrations', { method: 'PUT', body: expanded, cookie }), 204);
  const kata = buildCompetition(expanded).categories.find(category => category.id === 'FKAT5');
  const kataEntrants = bracketEntrants(kata);
  const kataDraw = newDraw(kata, kataEntrants);
  await upload(kata.id, { draw: kataDraw, scores: {}, course: null });
  const readState = async id => (await expect(await api(`categories/${id}/state`), 200)).json();
  const readBrackets = async () => (await expect(await api('brackets'), 200)).json();
  const oldKata = await readState(kata.id);
  const overviewPath = 'registrations?withTotals=true';
  const beforeSplit = await expect(await api(overviewPath), 200);
  const overviewTag = beforeSplit.headers.get('etag');
  const createGroups = (category, count) => splitEntrants(bracketEntrants(category), count).map((people, index) => {
    const suffix = groupSuffix(index);
    return newDraw({ id: category.id + suffix, fullName: `${category.fullName} · Grupa ${suffix}` }, people);
  });
  const registrationTag = async () => (await expect(await api('registrations'), 200)).headers.get('etag');
  let catalogTag = await registrationTag();
  const split = (id, session, revision, draws, tag = catalogTag) => api(`categories/${id}/split`, {
    method: 'POST', cookie: session, body: { revision, draws, catalogTag: tag },
  });
  const groups = createGroups(kata, 4);
  const codes = ['FKAT5A', 'FKAT5B', 'FKAT5C', 'FKAT5D'];
  await expect(await split(kata.id, undefined, oldKata.revision, groups), 401);
  await expect(await split(course.id, cookie, 1, groups), 400);
  await expect(await split(kata.id, cookie, oldKata.revision, groups, 'old catalog'), 409);
  const duplicate = structuredClone(groups);
  duplicate.at(-1).state.slots[duplicate.at(-1).state.slots.findIndex(Boolean)] = groups[0].state.slots.find(Boolean);
  await expect(await split(kata.id, cookie, oldKata.revision, duplicate), 409);
  const rolledBack = await readState(kata.id);
  assert.equal(rolledBack.revision, oldKata.revision);
  assert.deepEqual(rolledBack.document, oldKata.document);
  for (const id of codes) await expect(await api(`categories/${id}/state`), 404);
  const create = await Promise.all([cookie, otherDevice].map(session => split(kata.id, session, oldKata.revision, groups)));
  assert.deepEqual(create.map(response => response.status).sort(), [200, 409]);
  const divided = await readState(kata.id);
  const splitOverview = await expect(await api(overviewPath, { requestHeaders: { 'If-None-Match': overviewTag } }), 200);
  const splitOverviewTag = splitOverview.headers.get('etag');
  const groupedCatalog = await splitOverview.json();
  assert.deepEqual(groupedCatalog.categoryGroups.filter(group => group.parentCategoryId === kata.id), groups.map(draw => ({
    categoryId: draw.categoryId, parentCategoryId: kata.id, categoryName: draw.categoryName, slots: draw.state.slots,
  })));
  assert.deepEqual(groupedCatalog.statisticsTotals, (await beforeSplit.json()).statisticsTotals);
  await expect(await api(overviewPath, { requestHeaders: { 'If-None-Match': splitOverviewTag } }), 304);
  assert.equal(divided.revision, oldKata.revision + 1);
  assert.equal(divided.document.draw, undefined);
  assert.deepEqual(divided.document.groups.map(group => [group.categoryId, group.participantCount]), codes.map(code => [code, 5]));
  assert.deepEqual((await readBrackets()).filter(draw => draw.categoryId.startsWith(kata.id)), groups.map(draw => ({
    categoryId: draw.categoryId, categoryName: draw.categoryName, parentCategoryId: kata.id,
  })));
  const drawsWithRosters = await (await expect(await api('brackets?withRosters=true'), 200)).json();
  assert.deepEqual(drawsWithRosters.filter(draw => draw.parentCategoryId === kata.id).map(draw => draw.slots),
    groups.map(draw => draw.state.slots));
  await expect(await api(`categories/${kata.id}/state`, { method: 'PUT', cookie, body: {
    revision: divided.revision, document: { draw: kataDraw, scores: {}, course: null },
  } }), 409);
  await expect(await split(codes[0], cookie, 1, groups), 409);

  const childStates = await Promise.all(codes.map(readState));
  assert.deepEqual(childStates.map(child => child.document.draw), groups);
  assert.ok(childStates.every(child => child.parentCategoryId === kata.id));
  const rosterOf = draw => draw.state.slots.filter(Boolean);
  const groupStorage = storage();
  const groupB = groups[1];
  groupStorage.setItem(drawKey(groupB.categoryId), JSON.stringify(groupB));
  const groupMatch = bracketRounds(groupB.state).flat().find(match => match.ready && !match.automatic);
  prepareMatch(groupB, groupMatch.id, groupStorage);
  const scored = updateMatch(groupB.categoryId, groupB.drawId, groupMatch.id, { type: 'flags', side: 'red', amount: 1 }, groupStorage);
  await upload(groupB.categoryId, { draw: groupB, course: null, scores: { [groupMatch.id]: scored } });
  const scoredB = (await readState(groupB.categoryId)).document;

  const changedRegistrations = { ...expanded, registrations: expanded.registrations.filter(entry => entry.athleteId !== roster[0].id) };
  await expect(await api('registrations', { method: 'PUT', body: changedRegistrations, cookie }), 204);
  catalogTag = await registrationTag();
  const groupA = groups[0];
  const newGroupDraw = newDraw({ id: groupA.categoryId, fullName: groupA.categoryName }, rosterOf(groupA));
  const redrawGroup = draw => api(`categories/${groupA.categoryId}/redraw`, {
    method: 'POST', cookie: otherDevice, body: { revision: childStates[0].revision, draw },
  });
  const wrongRoster = [...rosterOf(groupA).slice(1), rosterOf(groupB)[0]];
  await expect(await redrawGroup(newDraw({ id: groupA.categoryId, fullName: groupA.categoryName }, wrongRoster)), 409);
  await expect(await redrawGroup(newGroupDraw), 200);
  assert.deepEqual((await readState(groupA.categoryId)).document.draw, newGroupDraw);
  assert.deepEqual((await readState(groupB.categoryId)).document, scoredB);
  assert.deepEqual((await readState(codes[2])).document, childStates[2].document);
  assert.deepEqual((await readState(codes[3])).document, childStates[3].document);

  const currentTeams = await readState(teams.id);
  const teamGroups = createGroups(teams, 2);
  const opened = storage();
  opened.setItem(drawKey(teams.id), JSON.stringify(currentTeams.document.draw));
  const openScore = prepareMatch(currentTeams.document.draw, '0-0', opened);
  await upload(teams.id, { ...currentTeams.document, scores: { '0-0': openScore } });
  await expect(await split(teams.id, cookie, currentTeams.revision + 1, teamGroups), 409);
  await expect(await api('displays/tatami-test', { method: 'PUT', cookie, body: {
    revision: (await view('tatami-test')).display.revision,
    selection: { category: teams.id, draw: currentTeams.document.draw.drawId, match: '0-0', epoch: openScore.epoch },
  } }), 200);
  await upload(teams.id, { ...currentTeams.document, scores: {} });
  await expect(await split(teams.id, cookie, currentTeams.revision + 2, teamGroups), 200);
  assert.equal((await view('tatami-test')).display.selection, null);
  assert.equal((await view('alt-tatami')).display.selection.category, course.id);
  const splitTeams = await Promise.all(teamGroups.map(draw => readState(draw.categoryId)));
  assert.deepEqual(splitTeams.map(child => child.document.draw), teamGroups);
  assert.ok(splitTeams.flatMap(child => rosterOf(child.document.draw)).every(team => team.members.length === 2));
  const [teamA, teamB] = teamGroups;
  async function finishTeamFinal(draw) {
    const local = storage();
    const key = drawKey(draw.categoryId);
    local.setItem(key, JSON.stringify(draw));
    prepareMatch(draw, '0-0', local);
    updateMatch(draw.categoryId, draw.drawId, '0-0', { type: 'flags', side: 'red', amount: 3 }, local);
    const score = updateMatch(draw.categoryId, draw.drawId, '0-0', { type: 'finish', side: 'red' }, local);
    await upload(draw.categoryId, { draw: JSON.parse(local.getItem(key)), scores: { '0-0': score }, course: null });
  }
  await finishTeamFinal(teamA);
  const groupAward = await claim();
  assert.equal(groupAward.job.categoryId, teamA.categoryId);
  await expect(await api(`print/${groupAward.job.id}/complete`, groupAward.options), 204);
  assert.deepEqual((await readState(teamB.categoryId)).document.draw, teamB);
  const cancelSplit = (id, revision, session) => api(`categories/${id}/cancel-split`, {
    method: 'POST', cookie: session, body: { revision },
  });
  await expect(await cancelSplit(kata.id, divided.revision), 401);
  await expect(await cancelSplit(kata.id, oldKata.revision, cookie), 409);
  await expect(await cancelSplit(groupA.categoryId, (await readState(groupA.categoryId)).revision, cookie), 409);
  const screen = await view('tatami-test');
  await expect(await api('displays/tatami-test', { method: 'PUT', cookie, body: {
    revision: screen.display.revision, selection: { category: groupB.categoryId, draw: groupB.drawId, match: groupMatch.id, epoch: scored.epoch },
  } }), 200);
  const cancellations = await Promise.all([cookie, otherDevice].map(session => cancelSplit(kata.id, divided.revision, session)));
  assert.deepEqual(cancellations.map(response => response.status).sort(), [200, 409]);
  const restored = await readState(kata.id);
  const cancelledOverview = await (await expect(await api(overviewPath), 200)).json();
  assert.ok(!cancelledOverview.categoryGroups.some(group => group.parentCategoryId === kata.id));
  assert.deepEqual(restored.document, oldKata.document);
  assert.equal((await view('tatami-test')).display.selection, null);
  assert.equal((await view('alt-tatami')).display.selection.category, course.id);
  assert.deepEqual((await readBrackets()).filter(draw => draw.categoryId.startsWith(kata.id)).map(draw => draw.categoryId), [kata.id]);
  const withdrawn = await readState(groupB.categoryId);
  assert.equal(withdrawn.document.withdrawn, true);
  await expect(await api(`categories/${groupB.categoryId}/state`, { method: 'PUT', cookie,
    body: { revision: withdrawn.revision, document: scoredB } }), 409);
  const newKata = buildCompetition(changedRegistrations).categories.find(category => category.id === kata.id);
  const repartition = createGroups(newKata, 2);
  await expect(await split(kata.id, cookie, restored.revision, repartition), 200);
  const reused = await readState(groupB.categoryId);
  assert.ok(reused.revision > withdrawn.revision);
  assert.deepEqual(reused.document.draw, repartition[1]);
  assert.equal((await readState(codes[3])).document.withdrawn, true);
  await expect(await api(`categories/${groupB.categoryId}/state`, { method: 'PUT', cookie,
    body: { revision: withdrawn.revision - 1, document: scoredB } }), 409);

  await finishTeamFinal(teamB);
  assert.ok((await (await api('operator/diplomas', { cookie })).json()).some(file => file.categoryId === teamB.categoryId && file.active));
  await expect(await cancelSplit(teams.id, (await readState(teams.id)).revision, cookie), 200);
  await expect(await api('print/claim', { method: 'POST', key: printer }), 204);
  assert.deepEqual((await readState(teams.id)).document, currentTeams.document);
  const repeatedTeams = teamGroups.map(draw => ({ ...draw, drawId: crypto.randomUUID() }));
  await expect(await split(teams.id, cookie, (await readState(teams.id)).revision, repeatedTeams), 200);
  await finishTeamFinal(repeatedTeams[0]);
  const newAward = await claim();
  assert.equal(newAward.job.categoryId, groupAward.job.categoryId);
  assert.notEqual(newAward.job.id, groupAward.job.id);

  const unpublished = { ...newKata, id: 'FKAT6' };
  await expect(await api('registrations', { method: 'PUT', cookie, body: { ...changedRegistrations,
    categories: [...changedRegistrations.categories, { id: unpublished.id, name: unpublished.id }],
    registrations: [...changedRegistrations.registrations, ...newKata.participants.map(person => ({ athleteId: person.id, categoryId: unpublished.id }))],
  } }), 204);
  await expect(await split(unpublished.id, cookie, 0, createGroups(unpublished, 3), await registrationTag()), 200);
  await expect(await cancelSplit(unpublished.id, 1, cookie), 200);
  const pending = await readState(unpublished.id);
  assert.ok(!pending.document.groups && !pending.document.draw);
  assert.ok(!(await readBrackets()).some(draw => draw.categoryId.startsWith(unpublished.id)));

  const transferCatalog = {
    ...sample, categories: [...sample.categories,
      ...['FKAT1', 'FKAT2', 'FKAT3', 'FKAT8', 'FKAT9', 'MKTEAM2', 'MKTEAM3', 'FT2', 'FT3'].map(id => ({ id, name: id }))],
    registrations: [...sample.registrations,
      ...[['FKAT1', ['a0', 'a1']], ['FKAT2', ['a1', 'a2']], ['FKAT3', ['a3']],
        ['FKAT8', ['a0', 'a1', 'a2', 'a3']], ['FKAT9', ['a4']],
        ['MKTEAM2', ['a0', 'a1']], ['MKTEAM3', ['a2', 'a3']], ['FT2', ['a4']], ['FT3', ['a5']]]
        .flatMap(([categoryId, ids]) => ids.map(athleteId => ({
          athleteId, categoryId, ...(categoryId.startsWith('MKTEAM') ? { team: 1 } : {}),
        })))],
  };
  await expect(await api('registrations', { method: 'PUT', body: transferCatalog, cookie }), 204);
  const available = buildCompetition(transferCatalog).categories;
  const fk1 = available.find(category => category.id === 'FKAT1');
  const fk2 = available.find(category => category.id === 'FKAT2');
  const splitSource = createGroups(fk1, 2);
  await expect(await split(fk1.id, cookie, 0, splitSource, await registrationTag()), 200);
  const originalDestination = newDraw(fk2, bracketEntrants(fk2));
  await upload(fk2.id, { draw: originalDestination, course: null, scores: {} });

  const mergeRequest = async (sourceId, destinationId) => ({
    sourceId, destinationId, catalogTag: await registrationTag(),
    sourceRevision: (await readState(sourceId)).revision, destinationRevision: (await readState(destinationId)).revision,
  });
  const merge = (body, session = cookie) => api('categories/merge', { method: 'POST', cookie: session, body });
  const request = await mergeRequest(fk1.id, fk2.id);
  const originalVersion = await registrationTag();
  await expect(await merge(request, null), 401);
  await expect(await merge({ ...request, destinationId: fk1.id }), 400);
  await expect(await merge({ ...request, sourceRevision: request.sourceRevision - 1 }), 409);
  await expect(await merge({ ...request, catalogTag: 'vechi' }), 409);
  await expect(await merge(await mergeRequest(fk1.id, 'MKTEAM3')), 400);
  await expect(await merge(await mergeRequest('FT2', 'FT1')), 409);
  const simultaneousMerges = await Promise.all([merge(request), merge(request, otherDevice)]);
  assert.deepEqual(simultaneousMerges.map(response => response.status).sort(), [204, 409]);
  const effective = await (await expect(await api('registrations', { requestHeaders: { 'If-None-Match': originalVersion } }), 200)).json();
  assert.equal(effective.categories.find(category => category.id === fk1.id).mergedInto, fk2.id);
  assert.ok(!effective.registrations.some(entry => entry.categoryId === fk1.id));
  const fk2Entries = effective.registrations.filter(entry => entry.categoryId === fk2.id);
  assert.deepEqual(fk2Entries.map(entry => entry.athleteId).sort(), ['a0', 'a1', 'a2']);
  const stale = await readState(fk2.id);
  assert.equal(stale.document.mergePending, true);
  assert.ok(!(await readBrackets()).some(draw => [fk2.id, ...splitSource.map(group => group.categoryId)].includes(draw.categoryId)));
  assert.equal((await readState('FKAT1A')).document.withdrawn, true);
  await expect(await api(`categories/${fk1.id}/state`, { method: 'PUT', cookie, body: {
    revision: (await readState(fk1.id)).revision, document: { scores: {} },
  } }), 409);
  await expect(await api(`categories/${fk2.id}/state`, { method: 'PUT', cookie, body: {
    revision: stale.revision, document: { draw: originalDestination, course: null, scores: {} },
  } }), 409);
  const updatedDestination = buildCompetition(effective).categories.find(category => category.id === fk2.id);
  await upload(fk2.id, { draw: newDraw(updatedDestination, bracketEntrants(updatedDestination)), course: null, scores: {} });
  await expect(await merge(await mergeRequest(fk2.id, 'FKAT3')), 204);
  const chained = await (await expect(await api('registrations'), 200)).json();
  assert.equal(chained.categories.find(category => category.id === fk1.id).mergedInto, 'FKAT3');
  assert.deepEqual(chained.registrations.filter(entry => entry.categoryId === 'FKAT3').map(entry => entry.athleteId).sort(), ['a0', 'a1', 'a2', 'a3']);

  await expect(await merge(await mergeRequest('MKTEAM2', 'MKTEAM3')), 204);
  const transferredTeams = await (await expect(await api('registrations?withTotals=true'), 200)).json();
  assert.deepEqual(transferredTeams.statisticsCategories.MKTEAM3, { athleteCount: 4, registrationCount: 4, teamCount: 2 });
  const combinedTeam = buildCompetition(transferredTeams).categories.find(category => category.id === 'MKTEAM3');
  const teamEntrants = bracketEntrants(combinedTeam);
  assert.deepEqual(teamEntrants.map(team => team.id).sort(), ['1', 'MKTEAM2:1']);
  await upload(combinedTeam.id, { draw: newDraw(combinedTeam, teamEntrants), course: null, scores: {} });
  await expect(await merge(await mergeRequest('FT2', 'FT3')), 204);
  const combinedCourses = await (await expect(await api('registrations'), 200)).json();
  const combinedCourse = buildCompetition(combinedCourses).categories.find(category => category.id === 'FT3');
  assert.equal(combinedCourse.athleteCount, 2);
  const mergedCourseStorage = storage();
  const restoredCourse = restoreCourse(combinedCourse, mergedCourseStorage);
  await upload(combinedCourse.id, { draw: null, course: restoredCourse, scores: {} });

  const grouped = available.find(category => category.id === 'FKAT8');
  const splitDraws = createGroups(grouped, 2);
  await upload(grouped.id, { draw: newDraw(grouped, bracketEntrants(grouped)), course: null, scores: {} });
  await expect(await split(grouped.id, cookie, 1, splitDraws, await registrationTag()), 200);
  const [firstGroup, secondGroup] = splitDraws;
  const selected = rosterOf(firstGroup)[0];
  const ref = async (categoryId, groupId) => ({
    categoryId, revision: (await readState(categoryId)).revision, groupId,
    groupRevision: groupId ? (await readState(groupId)).revision : undefined,
  });
  const adjust = (body, session = cookie) => api('athletes/adjust', { method: 'POST', cookie: session, body });
  const personPatch = { source: await ref(grouped.id, firstGroup.categoryId), athleteId: selected.id, catalogTag: await registrationTag(),
    name: 'Sportiv corectat', club: 'Club corectat' };
  await expect(await adjust(personPatch, null), 401);
  await expect(await adjust(personPatch), 204);
  await expect(await adjust(personPatch), 409);
  const correctDraw = (await readState(firstGroup.categoryId)).document.draw;
  const corrected = rosterOf(correctDraw).find(entrant => entrant.id === selected.id);
  assert.deepEqual(corrected, { ...selected, name: personPatch.name, club: personPatch.club });
  assert.deepEqual((await readState(secondGroup.categoryId)).document.draw, secondGroup);
  const editedCatalog = await (await expect(await api('registrations'), 200)).json();
  assert.equal(editedCatalog.registrations.find(entry => entry.categoryId === grouped.id && entry.athleteId === selected.id).name, personPatch.name);
  assert.equal(editedCatalog.athletes.find(athlete => athlete.id === selected.id).name, selected.name);

  const changeDraw = (draw, entrants) => newDraw({ id: draw.categoryId, fullName: draw.categoryName }, entrants);
  const left = rosterOf(correctDraw).filter(entrant => entrant.id !== selected.id);
  const transfer = { source: await ref(grouped.id, firstGroup.categoryId), destination: await ref(grouped.id, secondGroup.categoryId),
    athleteId: selected.id, catalogTag: await registrationTag(), sourceDraw: changeDraw(correctDraw, left),
    destinationDraw: changeDraw(secondGroup, [...rosterOf(secondGroup), corrected]) };
  await expect(await adjust({ ...transfer, sourceDraw: changeDraw(correctDraw, [corrected]) }), 409);
  await expect(await adjust(transfer), 204);
  assert.deepEqual(rosterOf((await readState(firstGroup.categoryId)).document.draw), left);
  const movedGroup = (await readState(secondGroup.categoryId)).document.draw;
  assert.equal(rosterOf(movedGroup).length, 3);
  await expect(await adjust({ source: await ref(grouped.id, secondGroup.categoryId), destination: await ref('FKAT9'),
    athleteId: selected.id, catalogTag: await registrationTag(),
    sourceDraw: changeDraw(movedGroup, rosterOf(movedGroup).filter(entrant => entrant.id !== selected.id)),
  }), 204);
  await expect(await adjust({ source: await ref(grouped.id, firstGroup.categoryId), destination: await ref('FKAT9'),
    athleteId: left[0].id, catalogTag: await registrationTag(), sourceDraw: null,
  }), 204);
  assert.equal((await readState(firstGroup.categoryId)).document.withdrawn, true);
  const finalRoster = await (await expect(await api('registrations'), 200)).json();
  assert.equal(finalRoster.registrations.find(entry => entry.categoryId === 'FKAT9' && entry.athleteId === selected.id).name, personPatch.name);
  assert.equal(finalRoster.registrations.filter(entry => entry.categoryId === grouped.id).length, 2);
  await expect(await cancelSplit(grouped.id, (await readState(grouped.id)).revision, cookie), 200);
  assert.equal((await readState(grouped.id)).document.draw, undefined);
  console.log('API online: statistici, înscrieri, trageri și subgrupe oficiale, comasare, salvări concurente, ecrane independente, timpi, previzualizare și corectare diplome.');
} finally {
  await expect(await api('registrations', { method: 'PUT', body: originalCatalog, cookie }), 204);
}
