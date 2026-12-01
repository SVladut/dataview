// Integrare cu instanța locală de test. Suprascrie catalogul de înscrieri al acestei instanțe.
import assert from 'node:assert/strict';
import { buildCompetition } from '../public/model.js';
import { bracketEntrants } from '../public/bracket-model.js';
import { drawKey, newDraw, prepareMatch, scoreKey, updateMatch } from '../public/score-session.js';
import { courseKey, restoreCourse, updateCourse } from '../public/course-session.js';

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

async function upload(category, document) {
  const path = `categories/${category}/state`;
  const state = await (await api(path)).json();
  const body = { revision: state.revision, document };
  const saved = await (await expect(await api(path, { method: 'PUT', body, cookie }), 200)).json();
  assert.equal(saved.revision, state.revision + 1);
  assert.deepEqual((await (await api(path)).json()).document, document);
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
  const teamsStorage = storage();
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
  scoreRed.scores['0-0'].scores.red = 1;
  scoreBlue.scores['0-0'].scores.blue = 1;
  const edits = await Promise.all([[cookie, scoreRed], [otherDevice, scoreBlue]].map(([session, document]) => api(path, {
    method: 'PUT', cookie: session, body: { revision: firstDisplay.state.revision, document },
  })));
  assert.deepEqual(edits.map(response => response.status).sort(), [200, 409]);
  const accepted = (await view('tatami-test')).state.document.scores['0-0'].scores;
  assert.equal(accepted.red + accepted.blue, 1);
  teamsStorage.setItem(scoreKey(draw.drawId, '0-0'), JSON.stringify((await view('tatami-test')).state.document.scores['0-0']));

  for (const id of ['0-0', '0-1', '1-0']) {
    prepareMatch(draw, id, teamsStorage);
    updateMatch(teams.id, draw.drawId, id, { type: 'score', side: 'red', amount: 1 }, teamsStorage);
    updateMatch(teams.id, draw.drawId, id, { type: 'finish', side: 'red' }, teamsStorage);
    scores[id] = JSON.parse(teamsStorage.getItem(scoreKey(draw.drawId, id)));
    await upload(teams.id, { draw: JSON.parse(teamsStorage.getItem(drawKey(teams.id))), scores, course: null });
  }
  const finalSelection = { category: teams.id, draw: draw.drawId, match: '1-0', epoch: scores['1-0'].epoch, podium: true };
  await expect(await api('displays/tatami-test', { method: 'PUT', cookie: otherDevice,
    body: { revision: firstDisplay.display.revision, selection: finalSelection } }), 200);
  assert.equal((await view('tatami-test')).display.selection.podium, true);
  const first = await claim();
  assert.equal(first.job.categoryId, teams.id);
  await expect(await api(`print/${first.job.id}/complete`, first.options), 204);
  await expect(await api(`print/${first.job.id}/complete`, first.options), 204);
  const firstFile = (await (await api('operator/diplomas', { cookie })).json()).find(file => file.id === first.job.id);
  assert.equal(firstFile.printed, true);

  const courseStorage = storage();
  restoreCourse(course, courseStorage);
  for (const [index, athlete] of course.participants.entries()) {
    updateCourse(course.id, athlete.id, { type: 'toggle' }, courseStorage, 1000);
    updateCourse(course.id, athlete.id, { type: 'toggle' }, courseStorage, 1500 + index * 100);
    updateCourse(course.id, athlete.id, { type: 'finish', count: index % 2 }, courseStorage, 2100 + index);
  }
  await upload(course.id, { course: JSON.parse(courseStorage.getItem(courseKey(course.id))), scores: {}, draw: null });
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
  assert.equal(pages.length, 4);
  for (const png of pages) assert.equal(Buffer.from(png, 'base64').subarray(1, 4).toString(), 'PNG');
  await expect(await api(route + '/begin', { ...options, method: 'POST' }), 204);
  await expect(await api(route + '/submitted', { ...options, method: 'POST' }), 204);
  await expect(await deskClaim(), 204);
  const deskFile = async () => (await (await api('print-desk/files', options)).json()).find(file => file.id === job.id);
  assert.equal((await deskFile()).printed, false);
  await expect(await api(`print-desk/files/${job.id}/resolve`, { ...options, method: 'POST', body: { printed: true } }), 204);
  assert.equal((await deskFile()).printed, true);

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
  console.log('API online: statistici, înscrieri, trageri oficiale, salvări concurente, ecrane independente, timpi, diplome și confirmarea printării.');
} finally {
  await expect(await api('registrations', { method: 'PUT', body: originalCatalog, cookie }), 204);
}
