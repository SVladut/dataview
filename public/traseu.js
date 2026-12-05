import { athleteDisplayName, buildCompetition } from './model.js?v=16';
import { courseRanking, courseRun, courseTime, formatCourseTime } from './course-model.js?v=3';
import { newCourse, readCourse, restoreCourse } from './course-session.js?v=3';
import { bracketEntrants, groupSuffix, splitEntrants } from './bracket-model.js?v=21';
import { channelName, notifyMatch } from './score-session.js?v=22';
import { cancelCategorySplit, categoryStorage, changeCategory, readCatalogWithVersion,
  splitCourseCategory, syncCategory } from './competition-api.js?v=10';
import { courseSelection, openDisplayWindow, tatami, tatamiUrl } from './display.js?v=1';
import { operatorCategoryUrl, operatorMode, operatorQueueUrl, workflowUrl } from './operator-context.js?v=1';
import { setupOperatorReview } from './operator-review.js?v=1';

const categoryId = new URLSearchParams(location.search).get('category');
const workflow = operatorMode();
const reviewPage = workflow && new URLSearchParams(location.search).get('review') === '1';
const status = document.querySelector('#list-status');
const wrapper = document.querySelector('#course-table-wrap');
const continueButton = document.querySelector('#course-continue');
const groupsList = document.querySelector('#course-groups');
const split = document.querySelector('#course-split');
const undo = document.querySelector('#course-undo-split');
const dialog = document.querySelector('#course-split-dialog');
const form = dialog.querySelector('form');
const count = document.querySelector('#course-group-count');
const preview = document.querySelector('#course-split-preview');
const splitStatus = document.querySelector('#course-split-status');
const submit = form.querySelector('[type=submit]');
const close = document.querySelector('#course-split-close');
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(channelName) : null;
const courseUrl = id => workflowUrl(`./traseu.html?category=${encodeURIComponent(id)}`);
let course;
let category;
let draft;
let nextId;
let opening = false;
let refreshing = false;

function node(tag, label = '') {
  const element = document.createElement(tag);
  element.textContent = label;
  return element;
}

async function openRun(id) {
  if (opening || !course) return;
  opening = true;
  const popup = openDisplayWindow();
  const url = workflowUrl('./score.html');
  url.searchParams.set('category', categoryId);
  url.searchParams.set('athlete', id);
  if (!popup) url.searchParams.set('popup', 'blocked');
  try {
    await changeCategory(categoryId, () => id, {
      presentation: { tatami, selection: athlete => courseSelection(categoryId, athlete) },
      requireReview: workflow,
    });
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
  const pending = categoryStorage(categoryId).resultReview === 'pending';
  continueButton.hidden ||= reviewPage;
  continueButton.textContent = pending ? 'Verifică rezultate' : finished ? 'Deschide arbitrajul' : 'Continuă cronometrarea';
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

function renderState(storage) {
  const redirect = storage.mergedInto ?? (storage.withdrawn ? storage.parentCategoryId : null);
  if (redirect) {
    location.replace(courseUrl(redirect));
    return;
  }
  course = readCourse(categoryId, storage);
  undo.hidden = groupsList.hidden = !storage.groups.length;
  split.hidden = Boolean(storage.parentCategoryId || storage.groups.length || category?.participants.length < 2);
  split.disabled = Boolean(Object.keys(course?.runs ?? {}).length);
  split.title = split.disabled ? 'Împărțirea este disponibilă înainte de cronometrare.' : '';
  if (storage.groups.length) {
    wrapper.hidden = continueButton.hidden = true;
    status.textContent = `${storage.groups.length} grupe publicate. Alege o grupă pentru lista de start și cronometrare.`;
    groupsList.replaceChildren(...storage.groups.map(group => {
      const item = node('li');
      const link = node('a');
      link.href = courseUrl(group.categoryId);
      link.append(node('strong', group.categoryId), node('span', group.categoryName),
        node('small', `${group.participantCount} ${group.participantCount === 1 ? 'sportiv' : 'sportivi'}`));
      item.append(link);
      return item;
    }));
    return;
  }
  if (course) render();
  else {
    wrapper.hidden = continueButton.hidden = true;
    status.textContent = 'Nu există sportivi înscriși în această categorie.';
  }
}

async function refresh() {
  if (refreshing || document.hidden) return;
  refreshing = true;
  try {
    if (!await syncCategory(categoryId)) return;
    const storage = categoryStorage(categoryId);
    if (!storage.mergedInto && !storage.parentCategoryId && !storage.groups.length
        && (storage.mergePending || !groupsList.hidden)) {
      location.reload();
      return;
    }
    renderState(storage);
  } catch (error) { status.textContent = error.message; }
  finally { refreshing = false; }
}

continueButton.addEventListener('click', () => {
  if (categoryStorage(categoryId).resultReview === 'pending') {
    location.assign(operatorCategoryUrl(categoryId, tatami, true));
  } else if (nextId) openRun(nextId);
});
window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });

async function load() {
  if (!/^[MF]T\d+[A-Z]*$/.test(categoryId ?? '')) {
    throw new Error('Selectează o categorie Traseu din lista de categorii.');
  }
  const [{ data }] = await Promise.all([readCatalogWithVersion(), syncCategory(categoryId)]);
  const storage = categoryStorage(categoryId);
  const parentId = storage.parentCategoryId;
  category = buildCompetition(data).categories.find(row => row.id === (parentId ?? categoryId));
  if (category?.facets.family !== 't') throw new Error('Categoria Traseu nu a fost găsită.');
  const redirect = storage.mergedInto ?? category.mergedInto ?? (storage.withdrawn ? parentId : null);
  if (redirect) {
    location.replace(courseUrl(redirect));
    return;
  }
  const saved = readCourse(categoryId, storage);
  document.querySelector('#list-category').textContent = saved?.categoryName ?? category.fullName;
  const back = document.querySelector('#course-back');
  if (workflow) {
    back.href = operatorQueueUrl(tatami);
    back.textContent = 'Înapoi la program';
  } else if (parentId) {
    back.href = courseUrl(parentId);
    back.textContent = `Înapoi la ${parentId}`;
  } else {
    const url = tatamiUrl('./#categories');
    url.searchParams.set('q', category.name);
    url.searchParams.set('scope', 'category');
    back.href = url;
  }
  if (category.detailsPublished === false) throw new Error('Lista nominală nu este încă publicată.');
  if (!parentId && !storage.groups.length && !saved?.athletes.length && category.participants.length) {
    await changeCategory(categoryId, latest => {
      const previous = readCourse(categoryId, latest);
      return previous?.athletes.length || latest.groups.length || latest.mergedInto ? previous : restoreCourse(category, latest);
    }, { initialize: true, requireReview: workflow });
  }
  renderState(categoryStorage(categoryId));
  setInterval(refresh, 1400);
}

function updatePreview() {
  preview.textContent = '';
  if (!draft || !count.validity.valid) return;
  const total = draft.athletes.length;
  const size = Math.floor(total / count.valueAsNumber);
  const perGroup = total % count.valueAsNumber ? `${size}–${size + 1}` : size;
  preview.textContent = `${total} sportivi · ${perGroup} în fiecare grupă.`;
}

split.addEventListener('click', async () => {
  const expectedStorage = categoryStorage(categoryId);
  split.disabled = true;
  try {
    const { data, etag } = await readCatalogWithVersion();
    const latest = buildCompetition(data).categories.find(row => row.id === categoryId);
    const athletes = latest && bracketEntrants(latest);
    if (!athletes || athletes.length < 2) throw new Error('Sunt necesari cel puțin doi sportivi.');
    if (expectedStorage !== categoryStorage(categoryId)) throw new Error('Categoria s-a actualizat. Încearcă din nou.');
    draft = { athletes, category: latest, etag, expectedStorage };
    count.max = String(athletes.length);
    count.value = '2';
    splitStatus.textContent = '';
    updatePreview();
    dialog.showModal();
    count.focus();
  } catch (error) { status.textContent = error.message; }
  finally { split.disabled = Boolean(Object.keys(course?.runs ?? {}).length); }
});

count.addEventListener('input', updatePreview);
close.addEventListener('click', () => dialog.close());
dialog.addEventListener('cancel', event => { if (submit.disabled) event.preventDefault(); });
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled || !draft) return;
  submit.disabled = close.disabled = count.disabled = true;
  splitStatus.textContent = '';
  try {
    const courses = splitEntrants(draft.athletes, count.valueAsNumber).map((participants, index) => {
      const suffix = groupSuffix(index);
      return newCourse({ id: categoryId + suffix, fullName: `${draft.category.fullName} · Grupa ${suffix}`, participants });
    });
    await splitCourseCategory(categoryId, courses, draft.etag, draft.expectedStorage);
    dialog.close();
    renderState(categoryStorage(categoryId));
    notifyMatch(channel);
  } catch (error) { splitStatus.textContent = error.message; }
  finally { submit.disabled = close.disabled = count.disabled = false; }
});

undo.addEventListener('click', async () => {
  const storage = categoryStorage(categoryId);
  if (undo.disabled || !storage.groups.length) return;
  if (!window.confirm('Anulezi împărțirea? Grupele și rezultatele lor vor fi arhivate, iar diplomele în așteptare vor fi retrase.')) return;
  undo.disabled = true;
  try {
    await cancelCategorySplit(categoryId, storage);
    notifyMatch(channel);
    location.reload();
  } catch (error) { status.textContent = error.message; }
  finally { undo.disabled = false; }
});

setupOperatorReview(categoryId);
load().catch(error => { status.textContent = error.message; });
