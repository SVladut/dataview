export const SIDES = ['red', 'blue'];

export function remainingTime(match, now = Date.now()) {
  return Math.max(0, match.running ? match.deadline - now : match.remainingMs);
}

export function createScore(context) {
  return { version: 1, ...context, scores: { red: 0, blue: 0 },
    penalties: { red: Array(6).fill(false), blue: Array(6).fill(false) },
    durationMs: 60000, remainingMs: 60000, running: false, deadline: null, winner: null, revision: 0 };
}

export function changeScore(match, action, now = Date.now()) {
  const next = structuredClone(match);
  const time = remainingTime(match, now);
  if (action.side !== undefined && !SIDES.includes(action.side)) throw new Error('Culoare invalidă.');
  if (match.winner && !['finish', 'reset'].includes(action.type)) throw new Error('Resetează meciul înainte de a modifica rezultatul confirmat.');
  switch (action.type) {
    case 'score':
      if (![1, -1].includes(action.amount) || !SIDES.includes(action.side)) throw new Error('Punctaj invalid.');
      next.scores[action.side] = Math.max(0, match.scores[action.side] + action.amount);
      break;
    case 'penalty':
      if (!SIDES.includes(action.side) || !Number.isInteger(action.index) || action.index < 0 || action.index > 5) throw new Error('Penalizare invalidă.');
      next.penalties[action.side][action.index] = !match.penalties[action.side][action.index];
      break;
    case 'duration':
      if (match.running || ![60, 90, 120].includes(action.seconds)) throw new Error('Oprește cronometrul înainte de a schimba durata.');
      next.durationMs = next.remainingMs = action.seconds * 1000;
      next.deadline = null;
      break;
    case 'start':
      if (match.running || time <= 0) return match;
      next.running = true;
      next.deadline = now + time;
      break;
    case 'pause':
    case 'expire':
      if (action.type === 'expire' && (!match.running || time > 0)) return match;
      next.running = false;
      next.remainingMs = time;
      next.deadline = null;
      break;
    case 'adjust':
      if (![1, -1].includes(action.seconds)) throw new Error('Ajustare de timp invalidă.');
      next.remainingMs = Math.max(0, time + action.seconds * 1000);
      next.running = match.running && next.remainingMs > 0;
      next.deadline = next.running ? now + next.remainingMs : null;
      break;
    case 'reset':
      next.scores = { red: 0, blue: 0 };
      next.penalties = { red: Array(6).fill(false), blue: Array(6).fill(false) };
      next.remainingMs = match.durationMs;
      next.running = false;
      next.deadline = null;
      next.winner = null;
      delete next.finishedAt;
      break;
    case 'finish':
      if (!SIDES.includes(action.side)) throw new Error('Alege câștigătorul meciului.');
      next.winner = action.side;
      next.remainingMs = time;
      next.running = false;
      next.deadline = null;
      next.finishedAt = now;
      break;
    default: throw new Error('Comandă necunoscută.');
  }
  next.revision = match.revision + 1;
  return next;
}

export function formatTime(milliseconds) {
  const seconds = Math.ceil(Math.max(0, milliseconds) / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
