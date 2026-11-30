import { athleteDisplayName, buildCompetition } from './model.js?v=16';
import { courseRanking, courseRun, courseTime, formatCourseTime } from './course-model.js?v=1';
import { courseKey, readCourse, restoreCourse } from './course-session.js?v=1';
import { openCourseAudience } from './score-session.js?v=19';

const categoryId = new URLSearchParams(location.search).get('category');
const status = document.querySelector('#list-status');
const wrapper = document.querySelector('#course-table-wrap');
const continueButton = document.querySelector('#course-continue');
let course;
let nextId;

function node(tag, label = '') {
  const element = document.createElement(tag);
  element.textContent = label;
  return element;
}

function openRun(id) {
  const url = new URL('./score.html', location.href);
  url.search = new URLSearchParams({ category: categoryId, athlete: id });
  try {
    openCourseAudience(categoryId, id);
    location.assign(url);
  } catch (error) { status.textContent = error.message; }
}

function render() {
  const results = courseRanking(course);
  const finished = results.length === course.athletes.length;
  const places = new Map(results.map(({ entrant, place }) => [entrant.id, place]));
  const athletes = finished ? results.map(({ entrant }) => entrant) : course.athletes;
  const current = athletes.find(athlete => courseRun(course, athlete.id).startedAt !== null)
    ?? athletes.find(athlete => {
      const run = courseRun(course, athlete.id);
      return run.elapsedMs > 0 && !run.finished;
    })
    ?? athletes.find(athlete => !courseRun(course, athlete.id).finished)
    ?? results.reduce((last, { entrant }) => !last || courseRun(course, entrant.id).finishedAt > courseRun(course, last.id).finishedAt ? entrant : last, null);
  nextId = current?.id;
  status.textContent = athletes.length ? `${results.length} din ${athletes.length} rezultate salvate${finished ? ' · Clasament final' : ''}`
    : 'Nu există sportivi înscriși în această categorie.';
  wrapper.hidden = continueButton.hidden = !athletes.length;
  continueButton.textContent = finished ? 'Deschide arbitrajul' : 'Continuă cronometrarea';
  if (!athletes.length) return;

  const table = node('table');
  const head = table.createTHead().insertRow();
  for (const label of [finished ? 'Loc' : 'Nr.', 'Sportiv', 'Timp cronometrat', 'Greșeli', 'Timp final', 'Arbitraj']) {
    const cell = node('th', label);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = table.createTBody();
  athletes.forEach((athlete, index) => {
    const run = courseRun(course, athlete.id);
    const row = body.insertRow();
    row.insertCell().textContent = String(finished ? places.get(athlete.id) : index + 1);
    const person = row.insertCell();
    person.append(node('strong', athleteDisplayName(athlete.name)));
    if (athlete.club) person.append(node('small', athlete.club));
    row.insertCell().textContent = run.startedAt !== null ? 'În desfășurare'
      : run.elapsedMs ? formatCourseTime(Math.floor(run.elapsedMs / 10)) : '—';
    row.insertCell().textContent = run.finished ? String(run.mistakes) : '—';
    const time = row.insertCell();
    time.className = 'course-total';
    time.textContent = run.finished ? formatCourseTime(courseTime(run)) : '—';
    const open = node('button', run.finished ? 'Vezi timpul' : 'Deschide');
    open.type = 'button';
    open.setAttribute('aria-label', `${open.textContent} pentru ${athleteDisplayName(athlete.name)}`);
    open.addEventListener('click', () => openRun(athlete.id));
    row.insertCell().append(open);
  });
  wrapper.replaceChildren(table);
}

function refresh() {
  try {
    const latest = readCourse(categoryId);
    if (latest) {
      course = latest;
      render();
    }
  } catch (error) { status.textContent = error.message; }
}

continueButton.addEventListener('click', () => { if (nextId) openRun(nextId); });
window.addEventListener('storage', event => { if (event.key === courseKey(categoryId)) refresh(); });
window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });

try {
  const response = await fetch('./data/registrations.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('Lista de start nu a putut fi încărcată.');
  const category = buildCompetition(await response.json()).categories.find(row => row.id === categoryId);
  if (category?.facets.family !== 't') throw new Error('Selectează o categorie Traseu din lista de categorii.');
  document.querySelector('#list-category').textContent = category.fullName;
  const back = new URL('./#categories', location.href);
  back.search = new URLSearchParams({ q: category.name, scope: 'category' });
  document.querySelector('#course-back').href = back.href;
  if (category.detailsPublished === false) throw new Error('Lista nominală nu este încă publicată.');
  course = restoreCourse(category);
  render();
} catch (error) { status.textContent = error.message; }
