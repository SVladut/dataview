export const SIDES = ['red', 'blue'];
const KATA_FLAGS = 3;
const KATA_SCORING = 'kata-flags';

export function isKataCategory(id) {
  return /^[MF](?:KAT(?:OPEN)?|KTEAM)[1-9]\d*[A-Z]*$/i.test(id ?? '');
}

export function kataFlagWinner(match) {
  const { red, blue } = match.scores;
  if (match.scoring !== KATA_SCORING || red + blue !== KATA_FLAGS) return null;
  return red > blue ? 'red' : 'blue';
}

export function remainingTime(match, now = Date.now()) {
  return Math.max(0, match.running ? match.deadline - now : match.remainingMs);
}

export function createScore(context) {
  const score = { version: 1, ...context, scores: { red: 0, blue: 0 },
    penalties: { red: Array(6).fill(false), blue: Array(6).fill(false) },
    durationMs: 60000, remainingMs: 60000, running: false, deadline: null, winner: null, revision: 0 };
  if (isKataCategory(context.categoryId)) setKataScoring(score);
  return score;
}

function setKataScoring(score) {
  score.scoring = KATA_SCORING;
  score.durationMs = score.remainingMs = 0;
  score.running = false;
  score.deadline = null;
  for (const side of SIDES) score.penalties[side].fill(false);
}

export function changeScore(match, action, now = Date.now()) {
  const next = structuredClone(match);
  const kata = isKataCategory(match.categoryId);
  const time = kata ? 0 : remainingTime(match, now);
  if (action.side !== undefined && !SIDES.includes(action.side)) throw new Error('Culoare invalidă.');
  if (match.winner && !['finish', 'reset'].includes(action.type)) throw new Error('Resetează meciul înainte de a modifica rezultatul confirmat.');
  if (kata && !['flags', 'finish', 'reset'].includes(action.type)) throw new Error('La Kata, scorul se stabilește prin stegulețe.');
  switch (action.type) {
    case 'flags': {
      if (!kata || !SIDES.includes(action.side) || ![1, 2, KATA_FLAGS].includes(action.amount)) {
        throw new Error('Alege între unu și trei stegulețe pentru o culoare.');
      }
      const opponent = action.side === 'red' ? 'blue' : 'red';
      next.scores = { [action.side]: action.amount, [opponent]: KATA_FLAGS - action.amount };
      setKataScoring(next);
      break;
    }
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
      if (kata) setKataScoring(next);
      break;
    case 'finish':
      if (!SIDES.includes(action.side)) throw new Error('Alege câștigătorul meciului.');
      if (kata && kataFlagWinner(match) !== action.side) throw new Error('Confirmă sportivul cu majoritatea stegulețelor.');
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
