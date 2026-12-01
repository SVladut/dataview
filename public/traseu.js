import { athleteDisplayName, buildCompetition } from './model.js?v=16';
import { courseRanking, courseRun, courseTime, formatCourseTime } from './course-model.js?v=1';
import { readCourse, restoreCourse } from './course-session.js?v=2';
import { categoryStorage, changeCategory, readCatalog, selectDisplay, syncCategory } from './competition-api.js?v=7';
import { courseSelection, openDisplayWindow, tatami, tatamiUrl } from './display.js?v=1';

const categoryId = new URLSearchParams(location.search).get('category');
const status = document.querySelector('#list-status');
const wrapper = document.querySelector('#course-table-wrap');
const continueButton = document.querySelector('#course-continue');
let course;
let nextId;
let opening = false;

function node(tag, label = '') {
  const element = document.createElement(tag);
  element.textContent = label;
  return element;
}

async function openRun(id) {
  if (opening) return;
  opening = true;
  const popup = openDisplayWindow();
  const url = tatamiUrl('./score.html');
  url.searchParams.set('category', categoryId);
  url.searchParams.set('athlete', id);
  if (!popup) url.searchParams.set('popup', 'blocked');
  try {
    await selectDisplay(tatami, courseSelection(categoryId, id));
    location.assign(url);
  } catch (error) { status.textContent = error.message; }
  finally { opening = false; }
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

async function refresh() {
  try {
    if (!await syncCategory(categoryId)) return;
    const storage = categoryStorage(categoryId);
    if (storage.mergedInto) {
      location.replace(tatamiUrl(`./traseu.html?category=${encodeURIComponent(storage.mergedInto)}`));
      return;
    }
    if (storage.mergePending) {
      location.reload();
      return;
    }
    const latest = readCourse(categoryId, storage);
    if (latest) {
      course = latest;
      render();
    }
  } catch (error) { status.textContent = error.message; }
}

continueButton.addEventListener('click', () => { if (nextId) openRun(nextId); });
window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });

async function load() {
  const category = buildCompetition(await readCatalog()).categories.find(row => row.id === categoryId);
  if (category?.facets.family !== 't') throw new Error('Selectează o categorie Traseu din lista de categorii.');
  if (category.mergedInto) {
    location.replace(tatamiUrl(`./traseu.html?category=${encodeURIComponent(category.mergedInto)}`));
    return;
  }
  document.querySelector('#list-category').textContent = category.fullName;
  const back = tatamiUrl('./#categories');
  back.searchParams.set('q', category.name);
  back.searchParams.set('scope', 'category');
  document.querySelector('#course-back').href = back.href;
  if (category.detailsPublished === false) throw new Error('Lista nominală nu este încă publicată.');
  await syncCategory(category.id);
  course = readCourse(category.id, categoryStorage(category.id));
  if (!course?.athletes.length && category.participants.length) {
    course = await changeCategory(category.id, storage => {
      const previous = readCourse(category.id, storage);
      return previous?.athletes.length ? previous : restoreCourse(category, storage);
    }, { initialize: true });
  }
  course ??= { athletes: [], runs: {} };
  render();
  setInterval(refresh, 1400);
}

load().catch(error => { status.textContent = error.message; });
