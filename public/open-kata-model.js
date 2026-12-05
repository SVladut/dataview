import { bracketRounds } from './bracket-model.js?v=21';

// The last eight compete individually. Keep the draw order, including athletes
// who advanced through a bye, and wait for every preliminary match to finish.
export function openKataField(state) {
  if (state.slots.length <= 8) return state.slots.filter(Boolean);
  const qualifier = bracketRounds(state).find(round => round.length === 8);
  if (!qualifier?.every(match => match.resolved)) return null;
  return qualifier.map(match => match.winner).filter(Boolean);
}

export function openKataScore(marks) {
  if (!Array.isArray(marks) || marks.length !== 3 ||
      !Array.from(marks).every(mark => Number.isSafeInteger(mark) && mark >= 0)) {
    throw new Error('Introdu toate cele trei note ca numere întregi pozitive sau zero.');
  }
  const sum = marks[0] + marks[1] + marks[2];
  if (!Number.isSafeInteger(sum)) throw new Error('Suma notelor este prea mare.');
  return { marks, sum, min: Math.min(...marks), max: Math.max(...marks) };
}

export function formatKataMark(tenths) {
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

function compareScores(a, b) {
  return b.sum - a.sum || b.min - a.min || b.max - a.max;
}

export function openKataRanking(entrants, marksById) {
  const scored = entrants.filter(entrant => Object.hasOwn(marksById, entrant.id))
    .map(entrant => ({ entrant, ...openKataScore(marksById[entrant.id]) }))
    .sort(compareScores);
  let place = 0;
  return scored.map((row, index) => {
    if (index === 0 || compareScores(row, scored[index - 1]) !== 0) place = index + 1;
    return { ...row, place };
  });
}

export const openKataLabels = { quarters: 'Sferturi de finală', semis: 'Semifinale · Podium' };
export const isOpenKataCategory = id => /^[MF]KATOPEN[1-9]\d*[A-Z]*$/i.test(id);

// Each new series only sorts athletes still tied within their previous group.
// Keep their previous positions while another member of that group is performing.
function gradeStage(entrants, passes = []) {
  let groups = [entrants];
  const history = [];
  for (let pass = 0; ; pass++) {
    const marks = passes[pass] ?? {};
    const pending = [];
    const nextGroups = [];
    const performing = [];
    for (const group of groups) {
      if (pass > 0 && group.length === 1) {
        nextGroups.push(group);
        continue;
      }
      performing.push(...group);
      const ranked = openKataRanking(group, marks);
      const missing = group.filter(person => !Object.hasOwn(marks, person.id));
      pending.push(...missing);
      if (missing.length && pass > 0) {
        nextGroups.push(group);
        continue;
      }
      let previousPlace;
      for (const { entrant, place } of ranked) {
        if (place !== previousPlace) nextGroups.push([]);
        nextGroups.at(-1).push(entrant);
        previousPlace = place;
      }
      for (const person of missing) nextGroups.push([person]);
    }
    history.push({ performing, marks });
    const complete = !pending.length && nextGroups.every(group => group.length === 1);
    if (pending.length || complete) {
      let position = 1;
      const rows = nextGroups.flatMap(group => {
        const place = position;
        position += group.length;
        return group.map(entrant => ({ entrant, place: Object.hasOwn(passes[0] ?? {}, entrant.id) ? place : null,
          tied: group.length > 1 }));
      });
      return { entrants, history, rows, complete, next: pending[0], pass };
    }
    groups = nextGroups;
  }
}

export function kataStage(draw, stage) {
  if (!draw?.openKata || !Object.hasOwn(openKataLabels, stage)) return null;
  const field = openKataField(draw.state);
  if (!field?.length) return null;
  if (field.length <= 4) return stage === 'semis' ? gradeStage(field, draw.openKata.semis) : null;
  const quarters = gradeStage(field, draw.openKata.quarters);
  if (stage === 'quarters') return quarters;
  return quarters.complete ? gradeStage(quarters.rows.slice(0, 4).map(row => row.entrant), draw.openKata.semis) : null;
}

export function recordKataMarks(draw, stage, pass, athleteId, marks, now) {
  const current = kataStage(draw, stage);
  if (!current?.next || current.next.id !== athleteId || pass !== current.pass) {
    throw new Error('Ordinea sportivilor s-a schimbat. Verifică etapa curentă.');
  }
  openKataScore(marks);
  const passes = [...(draw.openKata[stage] ?? [])];
  passes[pass] = { ...passes[pass], [athleteId]: [...marks] };
  return { ...draw, openKata: { ...draw.openKata, [stage]: passes, updatedAt: now } };
}

export function kataPodium(draw) {
  const final = kataStage(draw, 'semis');
  return final?.complete ? final.rows.map(({ entrant, place }) => ({ entrant, place: Math.min(place, 3) })) : [];
}
