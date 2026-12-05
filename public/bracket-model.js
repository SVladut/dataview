import { searchKey } from './model.js?v=9';
import { groupTeams } from './team-names.js?v=1';

export function bracketEntrants(category) {
  if (category.detailsPublished === false) return [];
  if (category.facets.format !== 'team') {
    return [...new Map(category.participants.map(person => [person.id, {
      id: person.id, name: person.name, club: person.club || '', members: [],
    }])).values()];
  }
  if (category.participants.some(person => person.team == null)) return [];
  return groupTeams(category.participants).map(team => ({
    ...team,
    members: team.members.map(person => person.name),
    memberClubs: team.members.map(person => person.club || ''),
  }));
}

export function shuffleEntrants(entrants, random = Math.random) {
  const result = [...entrants];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function splitEntrants(entrants, count, random = Math.random) {
  if (!Number.isSafeInteger(count) || count < 2 || count > entrants.length) {
    throw new Error('Alege între 2 și numărul de participanți înscriși.');
  }
  const clubs = new Map();
  for (const entrant of shuffleEntrants(entrants, random)) {
    const club = searchKey(entrant.club).replace(/\s+/g, ' ');
    if (!clubs.has(club)) clubs.set(club, []);
    clubs.get(club).push(entrant);
  }
  const groups = Array.from({ length: count }, () => []);
  let position = 0;
  for (const club of clubs.values()) {
    for (const entrant of club) groups[position++ % count].push(entrant);
  }
  return groups;
}

export function groupSuffix(index) {
  let suffix = '';
  for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) {
    suffix = String.fromCharCode(65 + (number - 1) % 26) + suffix;
  }
  return suffix;
}

export function createBracket(entrants, random = Math.random) {
  if (new Set(entrants.map(entrant => entrant.id)).size !== entrants.length) throw new Error('Participanți duplicați în bracket.');
  if (!entrants.length) return { slots: [], winners: {} };
  let size = 2;
  while (size < entrants.length) size *= 2;
  const clubs = new Map();
  for (const entrant of shuffleEntrants(entrants, random)) {
    // Lipsa clubului nu înseamnă că sportivii aparțin aceluiași club.
    const club = searchKey(entrant.club).replace(/\s+/g, ' ') || Symbol();
    if (!clubs.has(club)) clubs.set(club, []);
    clubs.get(club).push(entrant);
  }

  function distribute(groups, capacity) {
    if (capacity === 1) return [groups[0]?.[0] ?? null];
    const left = [], right = [];
    let leftCount = 0, rightCount = 0;
    for (const group of shuffleEntrants(groups, random)) {
      // Fiecare club se împarte cât mai egal între cele două ramuri.
      // Surplusurile impare echilibrează și numărul total de participanți.
      const extraLeft = group.length % 2 && (leftCount < rightCount ||
        (leftCount === rightCount && random() < 0.5));
      const middle = Math.floor(group.length / 2) + Number(extraLeft);
      if (middle) left.push(group.slice(0, middle));
      if (middle < group.length) right.push(group.slice(middle));
      leftCount += middle;
      rightCount += group.length - middle;
    }
    return [...distribute(left, capacity / 2), ...distribute(right, capacity / 2)];
  }

  // Separarea se repetă în jumătăți, sferturi, optimi etc. Tururile libere
  // rămân echilibrate, fără meciuri cu două poziții libere în primul tur.
  return { slots: distribute([...clubs.values()], size), winners: {} };
}

export function bracketRounds(state) {
  const rounds = [];
  let sides = state.slots.map(entrant => ({ entrant, resolved: true }));
  while (sides.length > 1) {
    const round = [];
    for (let i = 0; i < sides.length; i += 2) {
      const pair = sides.slice(i, i + 2);
      const id = `${rounds.length}-${i / 2}`;
      const ready = pair.every(side => side.resolved);
      const present = pair.filter(side => side.entrant).map(side => side.entrant);
      const automatic = ready && present.length < 2;
      const winner = automatic ? present[0] ?? null : ready
        ? present.find(entrant => entrant.id === state.winners[id]) ?? null : null;
      round.push({ id, sides: pair, ready, automatic, winner, resolved: automatic || Boolean(winner) });
    }
    rounds.push(round);
    sides = round.map(match => ({ entrant: match.winner, resolved: match.resolved }));
  }
  return rounds;
}

export function selectWinner(state, round, index, entrantId) {
  const match = bracketRounds(state)[round]?.[index];
  if (!match?.ready || match.automatic || !match.sides.some(side => side.entrant?.id === entrantId)) {
    throw new Error('Alege un participant dintr-un meci pregătit.');
  }
  if (match.winner?.id === entrantId) return state;
  const winners = { ...state.winners, [match.id]: entrantId };
  for (let next = round + 1, parent = Math.floor(index / 2); 2 ** next < state.slots.length; next++, parent = Math.floor(parent / 2)) {
    delete winners[`${next}-${parent}`];
  }
  return { ...state, winners };
}

export function podiumPlaces(state, bronzeLimit = 2) {
  const rounds = bracketRounds(state);
  const final = rounds.at(-1)?.[0];
  if (!final?.winner || final.automatic) return [];

  function defeated(match) {
    if (!match.winner || match.automatic) return null;
    return match.sides.find(side => side.entrant.id !== match.winner.id).entrant;
  }

  const places = [
    { place: 1, entrant: final.winner },
    { place: 2, entrant: defeated(final) },
  ];
  for (const semifinal of rounds.at(-2) ?? []) {
    const entrant = defeated(semifinal);
    if (entrant) places.push({ place: 3, entrant });
  }
  if (bronzeLimit === 3 && state.slots.filter(Boolean).length >= 5) {
    const quarters = rounds.at(-3) ?? [];
    for (const { entrant } of [...places]) {
      if (places.length === 2 + bronzeLimit) break;
      const quarter = quarters.find(match => match.winner?.id === entrant.id);
      const opponent = quarter && defeated(quarter);
      if (opponent) places.push({ place: 3, entrant: opponent });
    }
  }
  return places;
}

export function roundLabel(remaining) {
  return remaining === 2 ? 'Finală' : remaining === 4 ? 'Semifinale'
    : remaining === 8 ? 'Sferturi de finală' : `Turul de ${remaining}`;
}
