import { roundLabel } from './bracket-model.js?v=21';
import { bracketMatchScores, eliminationRounds } from './score-session.js?v=24';
import { kataTables } from './open-kata-view.js?v=1';
import { athleteDisplayName } from './model.js?v=20';
import { courseRanking, courseRun, formatCourseTime } from './course-model.js?v=3';
import { entrantPeople, matchesPerson } from './public-brackets-model.js?v=2';

export function node(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function isHighlighted(entrant, filters) {
  if (!entrant || (!filters.club && !filters.athlete)) return false;
  return entrantPeople(entrant).some(person => matchesPerson(person, filters));
}

function slot(side, sideIndex, match, scores, filters) {
  const entrant = side.entrant;
  const won = entrant && match.winner?.id === entrant.id;
  const row = node('div', sideIndex ? 'public-slot ao' : 'public-slot aka');
  row.classList.toggle('is-winner', Boolean(won));
  row.classList.toggle('is-highlighted', isHighlighted(entrant, filters));
  const name = entrant ? athleteDisplayName(entrant.name) : side.resolved ? 'Tur liber' : 'În așteptare';
  const details = entrant?.members?.length ? entrant.members.map(athleteDisplayName).join(', ') : entrant?.club;
  row.title = [name, details].filter(Boolean).join(' · ');
  const person = node('div', 'public-slot-person');
  person.append(node('strong', '', name));
  if (details) person.append(node('small', '', details));
  const points = scores?.[sideIndex ? 'blue' : 'red'];
  const score = node('span', 'public-points', points ?? '—');
  if (points !== undefined) score.setAttribute('aria-label', `${match.winner ? 'Scor final' : 'Scor în lucru'} ${points}`);
  row.append(person, score);
  if (won) row.append(node('span', 'public-winner', match.automatic ? 'Avansare automată' : 'Câștigător'));
  return row;
}

export function drawView(draw, storage, filters) {
  const rounds = eliminationRounds(draw);
  const grades = draw.openKata && kataTables(draw, entrant => isHighlighted(entrant, filters));
  if (!rounds.length && grades) return grades;
  if (!rounds.length) return node('p', 'public-notice', 'Tragerea nu are meciuri afișabile.');
  const header = node('div', 'public-board-head');
  const finished = rounds.flat().filter(match => match.winner && !match.automatic).length;
  const final = !draw.openKata && rounds.at(-1)[0].winner;
  header.append(node('p', '', final && finished ? `Câștigător · ${athleteDisplayName(final.name)}`
    : `${finished} ${finished === 1 ? 'meci încheiat' : 'meciuri încheiate'}`));
  const scroller = node('div', 'public-board-scroll');
  scroller.tabIndex = 0;
  scroller.setAttribute('role', 'region');
  scroller.setAttribute('aria-label', 'Tablou eliminatoriu, derulează pentru a vedea rundele');
  const board = node('div', 'public-board');
  const pitch = 144;
  const height = rounds[0].length * pitch;
  rounds.forEach((matches, round) => {
    const column = node('section', 'public-round');
    const title = roundLabel(draw.state.slots.length / 2 ** round);
    column.append(node('h3', '', title));
    const matchesArea = node('div', 'public-round-matches');
    matchesArea.style.height = `${height}px`;
    matches.forEach((match, index) => {
      const position = node('div', 'public-match-position');
      position.style.top = `${(index + 0.5) * 2 ** round * pitch}px`;
      const card = node('article', 'public-match');
      card.setAttribute('aria-label', `${title}, meciul ${index + 1}`);
      const scores = bracketMatchScores(draw, match, storage);
      card.append(...match.sides.map((side, sideIndex) => slot(side, sideIndex, match, scores, filters)));
      position.append(card);
      if (round < rounds.length - 1) {
        const connector = node('span', `public-connector ${index % 2 ? 'joins-up' : 'joins-down'}`);
        connector.style.setProperty('--join-height', `${2 ** round * pitch / 2}px`);
        connector.setAttribute('aria-hidden', 'true');
        position.append(connector);
      }
      if (round) position.classList.add('has-incoming');
      matchesArea.append(position);
    });
    column.append(matchesArea);
    board.append(column);
  });
  if (rounds.length > 1) header.append(node('p', 'public-board-help', 'Derulează pentru a vedea toate rundele.'));
  scroller.append(board);
  const wrapper = node('div', 'public-draw-view');
  wrapper.append(header, scroller);
  if (grades) wrapper.append(grades);
  return wrapper;
}

export function courseView(course, category, filters, review) {
  const athletes = course?.athletes ?? category.people;
  if (!athletes.length) return node('p', 'public-notice', 'Lista de start nu este disponibilă.');
  const results = course ? courseRanking(course) : [];
  const completed = new Map(results.map(result => [result.entrant.id, result]));
  const pending = review === 'pending';
  const official = results.length === athletes.length && !pending;
  const order = pending ? athletes : [...results.map(result => result.entrant), ...athletes.filter(person => !completed.has(person.id))];
  const wrapper = node('div', 'public-course-view');
  const caption = official ? 'Clasament final' : pending ? 'Rezultate în verificare'
    : `Rezultate salvate · ${results.length} din ${athletes.length}`;
  const table = node('table', 'public-course-table');
  table.append(node('caption', '', caption));
  const heading = table.createTHead().insertRow();
  for (const label of ['Loc', 'Sportiv', 'Greșeli', 'Timp final']) {
    const cell = node('th', '', label);
    cell.scope = 'col';
    heading.append(cell);
  }
  const body = table.createTBody();
  for (const person of order) {
    const result = completed.get(person.id);
    const row = body.insertRow();
    row.classList.toggle('is-highlighted', isHighlighted(person, filters));
    row.insertCell().textContent = official ? String(result.place) : '—';
    const name = row.insertCell();
    name.append(node('strong', '', athleteDisplayName(person.name)));
    if (person.club) name.append(node('small', '', person.club));
    row.insertCell().textContent = result ? String(courseRun(course, person.id).mistakes) : '—';
    row.insertCell().textContent = result ? formatCourseTime(result.time) : '—';
  }
  wrapper.append(table);
  return wrapper;
}

export function entrantsView(category, filters) {
  const wrapper = node('div', 'public-pending-view');
  const message = category.athleteCount === 0 ? 'Nu sunt sportivi înscriși în această categorie.'
    : 'Tragerea oficială va apărea aici după publicare.';
  wrapper.append(node('p', 'public-notice', message));
  if (!category.people.length) return wrapper;
  const roster = node('ul', 'public-roster');
  roster.setAttribute('aria-label', 'Sportivi înscriși');
  for (const person of category.people) {
    const row = node('li');
    row.classList.toggle('is-highlighted', Boolean((filters.club || filters.athlete) && matchesPerson(person, filters)));
    row.append(node('strong', '', athleteDisplayName(person.name)));
    if (person.club) row.append(node('small', '', person.club));
    roster.append(row);
  }
  wrapper.append(roster);
  return wrapper;
}
