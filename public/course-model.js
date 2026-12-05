export const PENALTY_SECONDS = 1;
export const emptyRun = { elapsedMs: 0, startedAt: null, mistakes: 0, finished: false };

export function courseElapsed(run, now = Date.now()) {
  return run.elapsedMs + (run.startedAt === null ? 0 : Math.max(0, now - run.startedAt));
}

export function courseTime(run) {
  return Math.floor(run.elapsedMs / 10) + run.mistakes * PENALTY_SECONDS * 100;
}

export function formatCourseTime(centiseconds) {
  const part = value => String(value).padStart(2, '0');
  return `${part(Math.floor(centiseconds / 6000))}:${part(Math.floor(centiseconds / 100) % 60)},${part(centiseconds % 100)}`;
}

export function changeCourseRun(run, action, now = Date.now()) {
  if (action.type === 'reset') return { ...emptyRun };
  if (run.finished) throw new Error('Rezultatul este deja salvat.');
  switch (action.type) {
    case 'toggle':
      if (run.startedAt === null) return { ...run, startedAt: now };
      return { ...run, elapsedMs: courseElapsed(run, now), startedAt: null };
    case 'finish':
      if (run.startedAt !== null || run.elapsedMs <= 0) throw new Error('Cronometrează traseul și oprește timpul înainte de salvare.');
      if (!Number.isSafeInteger(action.count) || action.count < 0 || action.count > 999) {
        throw new Error('Introdu un număr întreg de greșeli între 0 și 999.');
      }
      return { ...run, mistakes: action.count, finished: true, finishedAt: now };
    default:
      throw new Error('Comandă necunoscută.');
  }
}

export function courseRun(course, athleteId) {
  return Object.hasOwn(course.runs, athleteId) ? course.runs[athleteId] : emptyRun;
}

export function nextCourseAthlete(course, athleteId) {
  const index = course.athletes.findIndex(athlete => athlete.id === athleteId);
  const order = index < 0 ? course.athletes
    : [...course.athletes.slice(index + 1), ...course.athletes.slice(0, index)];
  return order
    .find(athlete => !courseRun(course, athlete.id).finished) ?? null;
}

export function courseRanking(course) {
  const bronzeLimit = course.bronzeLimit === 3 ? 3 : 2;
  const results = course.athletes.flatMap(entrant => {
    const run = courseRun(course, entrant.id);
    return run.finished ? [{ entrant, time: courseTime(run), mistakes: run.mistakes }] : [];
  }).sort((a, b) => a.time - b.time || a.mistakes - b.mistakes);
  return results.map(({ entrant, time }, index) => ({
    entrant, time, place: index >= 2 && index < 2 + bronzeLimit ? 3 : index + 1,
  }));
}
