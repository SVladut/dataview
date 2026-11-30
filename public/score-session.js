import { createBracket, bracketRounds, selectWinner, roundLabel } from './bracket-model.js?v=20';
import { SIDES, createScore, changeScore } from './score-model.js?v=15';
import { nameTeams } from './team-names.js?v=1';

export const drawKey = categoryId => `victorycup-draw:${categoryId}`;
export const scoreKey = (drawId, matchId) => `victorycup-score:${drawId}:${matchId}`;
export const channelName = 'victorycup-matches';
export const activeMatchKey = 'victorycup-current-match';
export const audiencePresenceKey = 'victorycup-public-window';

function read(key, storage) {
  try { return JSON.parse(storage.getItem(key)); } catch { return null; }
}

export function readDraw(categoryId, storage = localStorage) {
  const draw = read(drawKey(categoryId), storage);
  if (draw?.version !== 1 || draw.categoryId !== categoryId || typeof draw.drawId !== 'string'
    || !Array.isArray(draw.state?.slots) || !draw.state.winners || !draw.results) return null;
  const teams = draw.state.slots.filter(entrant => entrant?.members?.length);
  if (!teams.some(team => team.name === `Echipa ${team.id}`)) return draw;
  if (draw.fingerprint !== fingerprint(draw.state.slots.filter(Boolean))) return draw;

  // Schimbăm etichetele vechi păstrând identificatorii, pozițiile și rezultatele.
  const names = nameTeams(teams);
  const slots = draw.state.slots.map(entrant => entrant && names.has(entrant.id)
    ? { ...entrant, name: names.get(entrant.id) } : entrant);
  return { ...draw, fingerprint: fingerprint(slots.filter(Boolean)), state: { ...draw.state, slots } };
}

export function saveDraw(draw, storage = localStorage) {
  storage.setItem(drawKey(draw.categoryId), JSON.stringify(draw));
  return draw;
}

export function newDraw(category, entrants) {
  return { version: 1, categoryId: category.id, categoryName: category.fullName,
    drawId: crypto.randomUUID(), fingerprint: fingerprint(entrants), state: createBracket(entrants), results: {}, epochs: {} };
}

function fingerprint(entrants) {
  return JSON.stringify(entrants.map(person => [person.id, person.name, person.club, person.members]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
}

export function restoreDraw(category, entrants, storage = localStorage) {
  const draw = readDraw(category.id, storage);
  const expectedSize = Math.max(2, 2 ** Math.ceil(Math.log2(entrants.length)));
  const people = draw?.state.slots.filter(Boolean) ?? [];
  if (draw?.fingerprint === fingerprint(entrants) && draw.state.slots.length === expectedSize
    && people.length === entrants.length && new Set(people.map(person => person.id)).size === entrants.length
    && fingerprint(people) === fingerprint(entrants)) {
    const byId = new Map(entrants.map(entrant => [entrant.id, entrant]));
    if (people.some(person => JSON.stringify(person.memberClubs) !== JSON.stringify(byId.get(person.id).memberClubs))) {
      const slots = draw.state.slots.map(person => person ? byId.get(person.id) : null);
      return saveDraw({ ...draw, state: { ...draw.state, slots } }, storage);
    }
    return draw;
  }
  return saveDraw(newDraw(category, entrants), storage);
}

export function matchContext(draw, matchId) {
  if (!/^\d+-\d+$/.test(matchId)) throw new Error('Meci inexistent.');
  const [round, index] = matchId.split('-').map(Number);
  const match = bracketRounds(draw.state)[round]?.[index];
  if (!match || match.id !== matchId || !match.ready || match.automatic || match.sides.some(side => !side.entrant)) {
    throw new Error('Meciul nu este pregătit. Completează întâi meciurile anterioare.');
  }
  return { categoryId: draw.categoryId, categoryName: draw.categoryName, drawId: draw.drawId, matchId,
    round, index, epoch: draw.epochs?.[matchId] ?? 0, roundName: roundLabel(draw.state.slots.length / 2 ** round),
    red: match.sides[0].entrant, blue: match.sides[1].entrant };
}

export function upcomingMatch(draw, currentMatchId) {
  const next = bracketRounds(draw.state).flat().find(match => match.id !== currentMatchId && match.ready && !match.automatic && !match.winner);
  return next ? matchContext(draw, next.id) : null;
}

function scoreMatches(score, draw, matchId, red, blue) {
  return score?.version === 1 && score.drawId === draw.drawId && score.matchId === matchId
    && score.categoryId === draw.categoryId && score.epoch === (draw.epochs?.[matchId] ?? 0)
    && score.red?.id === red.id && score.blue?.id === blue.id
    && SIDES.every(side => Number.isSafeInteger(score.scores?.[side]) && score.scores[side] >= 0);
}

export function bracketMatchScores(draw, match, storage = localStorage) {
  if (!match.ready || match.automatic) return null;
  const [red, blue] = match.sides.map(side => side.entrant);
  const score = match.winner ? draw.results[match.id] : read(scoreKey(draw.drawId, match.id), storage);
  if (!scoreMatches(score, draw, match.id, red, blue)) return null;
  if ((score[score.winner]?.id ?? null) !== (match.winner?.id ?? null)) return null;
  return score.scores;
}

export function currentScore(categoryId, drawId, matchId, storage = localStorage) {
  const draw = readDraw(categoryId, storage);
  if (!draw || draw.drawId !== drawId) throw new Error('Tragerea la sorți a fost modificată. Revino la bracket.');
  const context = matchContext(draw, matchId);
  const score = read(scoreKey(drawId, matchId), storage);
  if (!scoreMatches(score, draw, matchId, context.red, context.blue)
    || !SIDES.every(side => Array.isArray(score.penalties?.[side]) && score.penalties[side].length === 6
      && score.penalties[side].every(value => typeof value === 'boolean'))
    || !Number.isFinite(score.remainingMs) || score.remainingMs < 0 || typeof score.running !== 'boolean'
    || (score.running && !Number.isFinite(score.deadline))) {
    throw new Error('Sportivii acestui meci s-au schimbat. Deschide meciul din bracket.');
  }
  return { ...score, red: context.red, blue: context.blue };
}

export function prepareMatch(draw, matchId, storage = localStorage) {
  const latest = readDraw(draw.categoryId, storage);
  if (!latest || latest.drawId !== draw.drawId) throw new Error('Tragerea la sorți a fost modificată. Reîncarcă bracketul.');
  const context = matchContext(latest, matchId);
  try { return currentScore(draw.categoryId, draw.drawId, matchId, storage); } catch {
    const score = createScore(context);
    storage.setItem(scoreKey(draw.drawId, matchId), JSON.stringify(score));
    return score;
  }
}

function keepValidResults(draw) {
  const rounds = bracketRounds(draw.state);
  const results = Object.fromEntries(Object.entries(draw.results).filter(([id, result]) => {
    const [round, index] = id.split('-').map(Number);
    const match = rounds[round]?.[index];
    return match?.winner && result[result.winner]?.id === match.winner.id;
  }));
  return { ...draw, results };
}

function invalidateAncestors(draw, round, index) {
  draw.epochs ??= {};
  for (let next = round + 1, parent = Math.floor(index / 2); 2 ** next < draw.state.slots.length; next++, parent = Math.floor(parent / 2)) {
    const id = `${next}-${parent}`;
    draw.epochs[id] = (draw.epochs[id] ?? 0) + 1;
  }
}

export function updateMatch(categoryId, drawId, matchId, action, storage = localStorage, now = Date.now()) {
  const previous = currentScore(categoryId, drawId, matchId, storage);
  let draw = readDraw(categoryId, storage);
  const score = changeScore(previous, action, now);
  if (action.type === 'finish') {
    if (draw.state.winners[matchId] !== score[score.winner].id) invalidateAncestors(draw, score.round, score.index);
    draw.state = selectWinner(draw.state, score.round, score.index, score[score.winner].id);
    draw.results[matchId] = score;
    saveDraw(keepValidResults(draw), storage);
  } else if (action.type === 'reset' && previous.winner) {
    invalidateAncestors(draw, score.round, score.index);
    const winners = { ...draw.state.winners };
    for (let round = score.round, index = score.index; 2 ** round < draw.state.slots.length; round++, index = Math.floor(index / 2)) {
      delete winners[`${round}-${index}`];
    }
    draw.state = { ...draw.state, winners };
    saveDraw(keepValidResults(draw), storage);
  }
  storage.setItem(scoreKey(drawId, matchId), JSON.stringify(score));
  return score;
}

export function notifyMatch(channel) {
  channel?.postMessage({ type: 'refresh' });
}

export function openAudience(score, storage = localStorage, force = false) {
  return showAudience({ category: score.categoryId, draw: score.drawId, match: score.matchId, epoch: score.epoch }, storage, force);
}

export function openCourseAudience(category, athlete, storage = localStorage, force = false) {
  return showAudience({ category, athlete }, storage, force);
}

function showAudience(active, storage, force) {
  storage.setItem(activeMatchKey, JSON.stringify(active));
  const presence = read(audiencePresenceKey, storage);
  // Nu reapelăm window.open pentru un ecran public activ: browserul poate
  // ieși din fullscreen chiar dacă nu navigăm documentul existent.
  if (!force && presence && Date.now() - presence.lastSeen < 10000) return true;
  const url = new URL('./score.html', location.href);
  for (const [key, value] of Object.entries({ ...active, view: 'public' })) url.searchParams.set(key, value);
  const popup = window.open('', 'victorycup-public', 'popup,width=1280,height=720');
  if (popup) {
    try {
      // Refolosim documentul public pentru a păstra poziția pe monitor și fullscreen.
      if (popup.location.pathname !== url.pathname || new URL(popup.location.href).searchParams.get('view') !== 'public') popup.location.replace(url.href);
    } catch { popup.location = url.href; }
  }
  return popup;
}

export function activeMatch(storage = localStorage) {
  const active = read(activeMatchKey, storage);
  return active && typeof active.category === 'string' && typeof active.draw === 'string'
    && typeof active.match === 'string' && Number.isInteger(active.epoch) ? active : null;
}

export function activeCourse(storage = localStorage) {
  const active = read(activeMatchKey, storage);
  return typeof active?.category === 'string' && typeof active.athlete === 'string' ? active : null;
}
