import './bottom-menu.js?v=7';
import { readCatalog } from './competition-api.js?v=10';
import { displayUrl } from './display.js?v=1';
import { operatorCategoryUrl, operatorQueueUrl } from './operator-context.js?v=1';
import { operatorQueue } from './operator-model.js?v=1';

const params = new URLSearchParams(location.search);
const mats = ['1', '2', '3'];
const selected = params.get('tatami');
const matList = document.querySelector('#operator-mats');
const panel = document.querySelector('#operator-queue');
const status = document.querySelector('#operator-status');
const retry = document.querySelector('#operator-retry');
const nextLink = document.querySelector('#operator-next');
const rows = document.querySelector('#operator-categories');
const labels = {
  'scheduled': 'Programată',
  'started': 'În desfășurare',
  'review-required': 'De verificat',
  'awaiting-print': 'Trimisă la printat',
  'printed': 'Diplome tipărite',
  'no-matches': 'Fără meciuri',
};

for (const mat of mats) {
  const link = document.createElement('a');
  link.textContent = `Tatami ${mat}`;
  link.href = operatorQueueUrl(mat, true);
  if (mat === selected) link.setAttribute('aria-current', 'true');
  matList.append(link);
}

async function load() {
  nextLink.hidden = retry.hidden = true;
  status.textContent = 'Se încarcă programul…';
  try {
    const [schedule, progress] = await Promise.all([
      readCatalog('brackets/timetable'), readCatalog('brackets/timetable/progress'),
    ]);
    const queue = operatorQueue(schedule.categories, progress, selected);
    const next = queue.find(category => category.actionable);
    if (next) {
      const review = next.status === 'review-required';
      const url = operatorCategoryUrl(next.categoryId, selected, review);
      if (params.get('continue') === '1') {
        location.replace(url);
        return;
      }
      nextLink.href = url;
      nextLink.textContent = review ? 'Verifică rezultate' : 'Deschide categoria';
      nextLink.hidden = false;
    }
    status.textContent = next ? '' : queue.length ? 'Programul tatamiului s-a încheiat.' : 'Acest tatami nu are categorii programate.';
    rows.replaceChildren(...queue.map(category => {
      const row = document.createElement('li');
      row.dataset.status = category.status;
      if (category === next) row.setAttribute('aria-current', 'step');
      const time = document.createElement('time');
      time.textContent = category.start;
      const name = document.createElement('strong');
      name.textContent = category.categoryName;
      const state = document.createElement('span');
      state.textContent = labels[category.status];
      row.append(time, name, state);
      return row;
    }));
  } catch (error) {
    status.textContent = error.message;
    retry.hidden = false;
  }
}

if (mats.includes(selected)) {
  panel.hidden = false;
  document.querySelector('#operator-queue-title').textContent = `Program · Tatami ${selected}`;
  document.querySelector('#operator-display').href = displayUrl();
  retry.addEventListener('click', load);
  window.addEventListener('pageshow', event => { if (event.persisted) load(); });
  load();
}
