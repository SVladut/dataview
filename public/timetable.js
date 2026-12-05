import { operatorRequest, readCatalog } from './competition-api.js?v=8';
import { node } from './public-bracket-view.js?v=2';

const board = document.querySelector('#schedule');
const status = document.querySelector('#schedule-status');
const retry = document.querySelector('#schedule-retry');
const edit = document.querySelector('#schedule-edit');
const check = document.querySelector('#schedule-check');
const overlapPanel = document.querySelector('#schedule-overlaps');
const overlapStatus = document.querySelector('#overlaps-status');
const overlapList = document.querySelector('#overlaps-list');
const downloads = document.querySelectorAll('.timetable-controls a[download]');
const instructions = document.querySelector('.timetable-instructions');
const letters = ['A', 'B', 'C'];
const operatorPath = 'operator/timetable';
const showingOverlaps = () => check.getAttribute('aria-expanded') === 'true';
const recommendationQuery = '?recommend=true';
const progressLabels = new Map([
  ['started', 'În desfășurare'],
  ['review-required', 'Rezultate de verificat'],
  ['awaiting-print', 'Așteaptă tipărirea'],
  ['printed', 'Finalizată · Diplome tipărite'],
]);
let timetable;
let progress = new Map();
let loadingProgress = false;
let editing = false;
let loading = false;
let saving = false;
let exporting = false;
let dragged;

function categoryRow(category, letter, index, length) {
  const row = node('li');
  row.id = 'schedule-' + category.categoryId;
  row.dataset.category = category.categoryId;
  row.tabIndex = -1;
  const link = node(editing ? 'div' : 'a', 'schedule-category');
  if (!editing) link.href = './brackets.html?' + new URLSearchParams({ view: 'public', tablou: category.categoryId });
  const time = node('time', 'schedule-time', category.start);
  time.dateTime = category.start;
  const details = node('span', 'schedule-details');
  const badge = node('span', 'schedule-progress');
  badge.hidden = true;
  details.append(node('code', '', category.categoryId), node('strong', '', category.categoryName || category.categoryId), badge);
  link.append(time, details);
  row.append(link);
  if (editing) {
    const controls = node('div', 'move-controls');
    const handle = node('span', 'drag-handle', '⠿');
    handle.draggable = true;
    handle.title = 'Trage categoria ' + category.categoryId;
    handle.setAttribute('aria-hidden', 'true');
    handle.addEventListener('dragstart', event => {
      dragged = category.categoryId;
      event.dataTransfer.setData('text/plain', dragged);
      event.dataTransfer.effectAllowed = 'move';
      row.classList.add('is-dragging');
    });
    handle.addEventListener('dragend', clearDrag);
    controls.append(handle);
    for (const [action, label, symbol, offset] of [['up', 'Mută mai sus', '↑', -1], ['down', 'Mută mai jos', '↓', 1]]) {
      const button = node('button', 'move-step', symbol);
      button.type = 'button';
      button.dataset.action = action;
      button.title = label;
      button.setAttribute('aria-label', label + ' ' + category.categoryId);
      button.disabled = index + offset < 0 || index + offset >= length;
      button.addEventListener('click', () => move(category.categoryId, letter, index + offset, action));
      controls.append(button);
    }
    const select = node('select', 'move-mat');
    select.dataset.action = 'mat';
    select.setAttribute('aria-label', 'Schimbă tatamiul pentru ' + category.categoryId);
    select.append(...letters.map(mat => new Option('Tatami ' + mat, mat)));
    select.value = letter;
    select.addEventListener('change', () => move(category.categoryId, select.value, Infinity, 'mat'));
    controls.append(select);
    row.append(controls);
  }
  return row;
}

function matSection(letter, categories) {
  const section = node('section', 'schedule-mat');
  section.id = 'tatami-' + letter;
  const header = node('header', 'mat-heading');
  header.append(node('h2', '', 'Tatami ' + letter), node('span', '', categories.length === 1 ? '1 categorie' : categories.length + ' categorii'));
  section.append(header);
  if (categories.length || editing) {
    const list = node('ol', 'mat-categories');
    const rows = categories.map((category, index) => categoryRow(category, letter, index, categories.length));
    if (categories.length) {
      const firstAfternoon = categories.findIndex(category => category.afterLunch);
      const lunch = node('li', 'schedule-lunch');
      lunch.append(node('span', '', timetable.lunchStart + ' – ' + timetable.lunchEnd), node('strong', '', 'Pauză de masă'));
      if (firstAfternoon < 0) rows.push(lunch);
      else {
        lunch.dataset.before = categories[firstAfternoon].categoryId;
        rows.splice(firstAfternoon, 0, lunch);
      }
    }
    list.append(...rows);
    if (editing) {
      const end = node('li', 'drop-end', 'Mută aici la final');
      list.append(end);
      list.addEventListener('dragover', event => {
        if (!dragged || saving) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const target = event.target.closest('li') ?? end;
        const bounds = target.getBoundingClientRect();
        const after = target.dataset.category && event.clientY > bounds.top + bounds.height / 2;
        board.querySelector('.drop-before, .drop-after')?.classList.remove('drop-before', 'drop-after');
        target.classList.add(after ? 'drop-after' : 'drop-before');
      });
      list.addEventListener('drop', event => {
        if (!dragged || saving) return;
        event.preventDefault();
        const target = event.target.closest('li') ?? end;
        const bounds = target.getBoundingClientRect();
        const targetId = target.dataset.category ?? target.dataset.before;
        const index = categories.findIndex(category => category.categoryId === targetId);
        const after = target.dataset.category !== undefined && event.clientY > bounds.top + bounds.height / 2;
        const source = categories.findIndex(category => category.categoryId === dragged);
        const insertion = index < 0 ? Infinity : index + Number(after);
        const id = dragged;
        clearDrag();
        move(id, letter, source >= 0 && source < insertion ? insertion - 1 : insertion);
      });
    }
    section.append(list);
  } else {
    section.append(node('p', 'mat-empty', 'Nicio categorie programată.'));
  }
  return section;
}

function clearDrag() {
  dragged = undefined;
  board.querySelectorAll('.is-dragging, .drop-before, .drop-after').forEach(element =>
    element.classList.remove('is-dragging', 'drop-before', 'drop-after'));
}

function render() {
  const { categories } = timetable;
  const sections = categories.length ? letters.map(letter =>
    matSection(letter, categories.filter(category => category.tatami === letter))) : [];
  board.replaceChildren(...sections);
  renderProgress();
  document.querySelector('#day-start').textContent = timetable.opening;
  document.querySelector('#lunch').textContent = timetable.lunchStart + ' – ' + timetable.lunchEnd;
  document.querySelector('.timetable-hours').hidden = false;
  document.querySelector('.mat-nav').hidden = !categories.length;
  edit.hidden = !categories.length;
  check.hidden = !categories.length;
  downloads.forEach(link => { link.hidden = !categories.length; });
  edit.textContent = editing ? 'Închide editarea' : 'Editează programul';
  instructions.hidden = !editing;
  renderOverlaps();
}

function renderProgress() {
  for (const row of board.querySelectorAll('[data-category]')) {
    const state = progress.get(row.dataset.category) ?? '';
    if (row.dataset.progress === state) continue;
    row.dataset.progress = state;
    const badge = row.querySelector('.schedule-progress');
    badge.textContent = progressLabels.get(state) ?? '';
    badge.hidden = !badge.textContent;
  }
}

async function refreshProgress() {
  if (document.hidden || loadingProgress) return;
  loadingProgress = true;
  try {
    const rows = await readCatalog('brackets/timetable/progress');
    progress = new Map(rows.map(row => [row.categoryId, row.status]));
    renderProgress();
  } catch {
    // Keep the last confirmed markings and retry on the next refresh.
  } finally { loadingProgress = false; }
}

function renderOverlaps() {
  const { categories, overlaps = [] } = timetable;
  overlapPanel.hidden = check.hidden || !showingOverlaps();
  const affected = new Set(overlapPanel.hidden ? [] : overlaps.flatMap(pair => [pair.firstCategoryId, pair.secondCategoryId]));
  board.querySelectorAll('[data-category]').forEach(row =>
    row.classList.toggle('has-overlap', affected.has(row.dataset.category)));
  if (overlapPanel.hidden) return;

  const byId = new Map(categories.map(category => [category.categoryId, category]));
  overlapStatus.textContent = overlaps.length === 0 ? 'Nicio suprapunere găsită.'
    : overlaps.length === 1 ? '1 suprapunere găsită.' : `${overlaps.length} suprapuneri găsite.`;
  overlapList.replaceChildren(...overlaps.map(pair => {
    const item = node('li', 'overlap-result');
    const details = node('div', 'overlap-details');
    details.append(node('strong', '', `${pair.start} – ${pair.end}`), node('span', '', `${pair.ageGroup} · ${pair.grade}`));
    const links = node('div', 'overlap-categories');
    for (const id of [pair.firstCategoryId, pair.secondCategoryId]) {
      const category = byId.get(id);
      const link = node('a', 'overlap-category');
      link.href = '#schedule-' + id;
      link.append(node('strong', '', `${id} · Tatami ${category.tatami}`), node('span', '', category.categoryName));
      links.append(link);
    }
    const suggestion = node('div', 'overlap-recommendation');
    const recommendation = pair.recommendation;
    if (recommendation) {
      const { categoryId, tatami, start, afterCategoryId } = recommendation;
      const position = afterCategoryId ? `după ${afterCategoryId}` : 'la începutul listei';
      suggestion.append(node('strong', '', `Mută ${categoryId} pe Tatami ${tatami} ${position}`),
        node('span', '', `Start estimat ${start}`));
    } else {
      suggestion.append(node('span', '', 'Nu există o mutare sigură pentru una dintre cele două categorii. Încearcă o reordonare mai amplă.'));
    }
    item.append(details, links, suggestion);
    return item;
  }));
}

async function load(recommend = showingOverlaps()) {
  if (loading || saving) return;
  loading = true;
  check.disabled = true;
  retry.hidden = true;
  try {
    timetable = await readCatalog('brackets/timetable' + (recommend ? recommendationQuery : ''));
    render();
    status.textContent = timetable.categories.length ? '' : 'Nu există încă nicio categorie programată.';
    return true;
  } catch {
    status.textContent = board.children.length ? 'Programul afișat nu a putut fi actualizat.' : 'Programul nu poate fi încărcat momentan.';
    retry.hidden = false;
  } finally {
    loading = false;
    check.disabled = false;
  }
}

async function move(id, letter, index, focusAction) {
  if (!editing || saving || loading || exporting) return;
  const mats = Object.fromEntries(letters.map(mat => [mat, timetable.categories
    .filter(category => category.tatami === mat && category.categoryId !== id).map(category => category.categoryId)]));
  mats[letter].splice(index, 0, id);
  const current = timetable.categories.filter(category => category.tatami === letter);
  if (current.length === mats[letter].length && current.every((category, i) => category.categoryId === mats[letter][i])) return;

  saving = true;
  board.inert = true;
  edit.disabled = true;
  check.disabled = true;
  downloads.forEach(link => link.setAttribute('aria-disabled', 'true'));
  status.textContent = 'Se salvează și se recalculează orele…';
  let reload = false;
  try {
    const response = await operatorRequest(operatorPath + (showingOverlaps() ? recommendationQuery : ''), {
      method: 'PUT', body: JSON.stringify({ revision: timetable.revision, mats }),
    });
    timetable = await response.json();
    status.textContent = 'Ordinea a fost salvată. Orele au fost actualizate.';
  } catch (error) {
    reload = error.status === 409;
    status.textContent = reload ? 'Programul s-a schimbat între timp.' : 'Ordinea nu a putut fi salvată. Încearcă din nou.';
  } finally {
    saving = false;
    board.inert = false;
    edit.disabled = false;
    check.disabled = false;
    downloads.forEach(link => link.removeAttribute('aria-disabled'));
    if (reload) {
      await load();
      if (retry.hidden) status.textContent = 'Programul s-a schimbat între timp. Ordinea actuală a fost reîncărcată.';
    } else render();
    if (focusAction) {
      const row = [...board.querySelectorAll('[data-category]')].find(item => item.dataset.category === id);
      const control = row?.querySelector(`[data-action="${focusAction}"]:not(:disabled)`) ?? row?.querySelector('select');
      control?.focus();
    }
  }
}

check.addEventListener('click', async () => {
  const open = showingOverlaps();
  if (!open) {
    status.textContent = 'Se verifică suprapunerile și mutările posibile…';
    if (!await load(true) || check.hidden) return;
  }
  check.setAttribute('aria-expanded', String(!open));
  check.textContent = open ? 'Verifică suprapunerile' : 'Ascunde suprapunerile';
  renderOverlaps();
});
edit.addEventListener('click', async () => {
  if (loading) return;
  if (editing) {
    editing = false;
    render();
    status.textContent = '';
    return;
  }
  edit.disabled = true;
  check.disabled = true;
  try {
    const response = await operatorRequest(operatorPath + (showingOverlaps() ? recommendationQuery : ''));
    timetable = await response.json();
    editing = true;
    status.textContent = '';
    render();
  } catch (error) {
    status.textContent = error.message;
  } finally {
    edit.disabled = false;
    check.disabled = false;
  }
});
for (const link of downloads) {
  link.addEventListener('click', async event => {
    event.preventDefault();
    if (saving || exporting) return;
    exporting = true;
    downloads.forEach(button => button.setAttribute('aria-disabled', 'true'));
    status.textContent = 'Se generează PDF-ul…';
    try {
      const response = await fetch(link.href, { cache: 'no-store' });
      if (response.status === 404 && link.id === 'draws-export') {
        throw new Error('Nu există trageri publicate sau liste de start pentru categoriile din program.');
      }
      if (!response.ok) throw new Error('PDF-ul nu a putut fi generat.');
      const url = URL.createObjectURL(await response.blob());
      const file = node('a');
      file.href = url;
      file.download = link.download;
      document.body.append(file);
      file.click();
      file.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      status.textContent = 'PDF-ul a fost generat.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      exporting = false;
      downloads.forEach(button => button.removeAttribute('aria-disabled'));
    }
  });
}
retry.addEventListener('click', () => load());
window.addEventListener('pageshow', event => {
  if (event.persisted) {
    load();
    refreshProgress();
  }
});
document.addEventListener('visibilitychange', refreshProgress);
setInterval(refreshProgress, 12000);
load();
refreshProgress();
