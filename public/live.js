import { readCatalog } from './competition-api.js?v=8';
import { clockTime, liveMats, liveOverview, timeLabel } from './live-model.js?v=2';

const $ = selector => document.querySelector(selector);
const mats = $('#live-mats');
const controls = $('#mat-controls');
const buttons = [...controls.querySelectorAll('button')];
const cards = [1, 2, 3].map(number => {
  const card = $('#mat-template').content.firstElementChild.cloneNode(true);
  card.id = 'mat-' + number;
  card.inert = number !== 1;
  const title = card.querySelector('h2');
  title.id = 'live-tatami-' + number;
  title.querySelector('span').textContent = number;
  card.setAttribute('aria-labelledby', title.id);
  mats.append(card);
  return card;
});
let selected = 0;
let drag;
function fitSelected() {
  mats.style.height = cards[selected].getBoundingClientRect().height + 'px';
}

// Keep the carousel as tall as the visible card when a category list expands.
const sizeObserver = new ResizeObserver(fitSelected);
sizeObserver.observe(cards[selected]);

function goTo(index) {
  mats.scrollTo({ left: cards[index].offsetLeft });
}

buttons.forEach((button, index) => {
  button.addEventListener('click', () => goTo(index));
  button.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const direction = event.key === 'ArrowLeft' ? -1 : 1;
    const next = Math.max(0, Math.min(cards.length - 1, index + direction));
    buttons[next].focus();
    goTo(next);
  });
});
mats.addEventListener('scroll', () => {
  if (drag?.active) return;
  const index = Math.round(mats.scrollLeft / cards[1].offsetLeft);
  if (!cards[index] || index === selected) return;
  if (cards[selected].contains(document.activeElement)) buttons[index].focus({ preventScroll: true });
  cards[selected].inert = true;
  buttons[selected].setAttribute('aria-pressed', 'false');
  sizeObserver.unobserve(cards[selected]);
  selected = index;
  cards[index].inert = false;
  buttons[index].setAttribute('aria-pressed', 'true');
  sizeObserver.observe(cards[index]);
  fitSelected();
}, { passive: true });

// Touch and trackpad gestures scroll natively. Add click-and-drag for a mouse.
mats.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'mouse' || event.button !== 0 || event.target.closest('a, summary')) return;
  drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: mats.scrollLeft, active: false };
});

mats.addEventListener('pointermove', event => {
  if (drag?.pointerId !== event.pointerId || !(event.buttons & 1)) return;
  const delta = event.clientX - drag.x;
  if (!drag.active) {
    if (Math.abs(delta) < 8 || Math.abs(delta) <= Math.abs(event.clientY - drag.y)) return;
    drag.active = true;
    mats.classList.add('is-dragging');
    mats.setPointerCapture(event.pointerId);
  }
  event.preventDefault();
  mats.scrollLeft = drag.left - delta;
});

function finishDrag(event) {
  if (drag?.pointerId !== event.pointerId) return;
  const { active, x } = drag;
  drag = undefined;
  if (!active) return;
  mats.classList.remove('is-dragging');
  const delta = event.clientX - x;
  const threshold = Math.min(75, mats.clientWidth * .18);
  const step = event.type === 'pointerup' && Math.abs(delta) >= threshold ? -Math.sign(delta) : 0;
  goTo(Math.max(0, Math.min(cards.length - 1, selected + step)));
}

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) mats.addEventListener(type, finishDrag);
mats.addEventListener('pointerleave', () => { if (!drag?.active) drag = undefined; });
controls.hidden = false;

let schedule;
let scheduleAt = -Infinity;
let results;
let synchronizedAt;
let loading = false;
let lastMinute;
const renderedRows = new WeakMap();
const now = () => results ? results.serverTime + performance.now() - synchronizedAt : Date.now();

function categoryRow(category) {
  const row = document.createElement('li');
  const link = document.createElement('a');
  const done = category.completedAt != null;
  link.className = done ? 'done' : 'pending';
  link.href = './brackets.html?' + new URLSearchParams({ view: 'public', tablou: category.categoryId });
  const mark = document.createElement('span');
  mark.textContent = done ? '✓' : '○';
  mark.setAttribute('aria-label', done ? 'Finalizată' : 'Nefinalizată');
  const name = document.createElement('span');
  const code = document.createElement('b');
  code.textContent = category.categoryId;
  name.append(code, document.createTextNode(category.categoryName));
  const start = document.createElement('time');
  start.textContent = category.start.slice(0, 5);
  start.dateTime = category.start;
  start.title = 'Start planificat ' + category.start;
  link.append(mark, name, start);
  row.append(link);
  return row;
}

function renderCategoryList(details, categories) {
  const key = JSON.stringify(categories);
  if (renderedRows.get(details) === key) return;
  details.querySelector('ol').replaceChildren(...categories.map(categoryRow));
  details.querySelector('summary span').textContent = '(' + categories.length + ')';
  details.hidden = !categories.length;
  renderedRows.set(details, key);
}

function render() {
  if (!results || !schedule) return;
  const time = now();
  const views = liveMats(schedule, results.completions, time);
  const total = schedule.categories.length;
  const done = views.reduce((sum, mat) => sum + mat.done, 0);
  const percent = total ? Math.floor(done * 100 / total) : 0;
  $('#overall-count').textContent = total ? done + ' din ' + total + ' categorii finalizate' : 'Nicio categorie programată';
  $('#overall-percent').textContent = percent + '%';
  $('#overall-fill').style.width = percent + '%';
  const overview = liveOverview(schedule, views, time);
  $('.overall-times').hidden = !overview;
  if (overview) {
    $('#overall-planned').textContent = timeLabel(overview.planned);
    $('#overall-finish').textContent = timeLabel(overview.eta);
    $('#overall-finish-label').textContent = overview.finished ? 'Încheiat la' : 'Final estimat';
    const pace = $('#overall-pace');
    pace.textContent = overview.pace;
    pace.dataset.pace = overview.paceTone;
    $('#overall-redistribution').hidden = overview.finished;
    $('#overall-redistributed').textContent = timeLabel(overview.redistributed);
    $('#overall-saving').textContent = overview.saving || 'Fără câștig estimat';
  }
  views.forEach((v, i) => {
    const card = cards[i];
    card.querySelector('.mat-percent').textContent = v.total ? v.percent + '%' : '—';
    card.querySelector('.mat-bar span').style.width = v.percent + '%';
    card.querySelector('.mat-count').textContent = v.done + ' / ' + v.total + ' categorii finalizate';
    card.querySelector('.finish-label').textContent = v.finished ? 'Încheiat la' : 'Final estimat';
    card.querySelector('.finish').textContent = timeLabel(v.eta);
    card.querySelector('.planned').textContent = timeLabel(v.planned);
    const pace = card.querySelector('.mat-pace');
    pace.textContent = [v.status, v.pace].filter(Boolean).join(' · ');
    pace.dataset.pace = !v.pace ? '' : v.eta >= v.planned + 30 ? 'late' : 'ok';
    renderCategoryList(card.querySelector('[data-categories="pending"]'), v.categories.filter(category => category.completedAt == null));
    renderCategoryList(card.querySelector('[data-categories="done"]'), v.categories.filter(category => category.completedAt != null));
  });
}

async function refresh() {
  if (loading || document.hidden) return;
  loading = true;
  const refreshSchedule = performance.now() - scheduleAt >= 60000;
  try {
    const [nextSchedule, nextResults] = await Promise.all([
      refreshSchedule ? readCatalog('brackets/timetable') : schedule, readCatalog('live/results'),
    ]);
    synchronizedAt = performance.now();
    if (refreshSchedule) scheduleAt = synchronizedAt;
    schedule = nextSchedule;
    results = nextResults;
    $('#clock').textContent = clockTime(now());
    $('#live-feedback').textContent = '';
    render();
  } catch {
    if (!results) $('#overall-count').textContent = 'Date indisponibile';
    $('#live-feedback').textContent = (results ? 'Ultima actualizare la ' + clockTime(results.serverTime) + '. ' : '')
      + 'Conexiunea cu programul live este indisponibilă. Reîncercăm automat.';
  } finally { loading = false; }
}
function tick() {
  const time = now();
  $('#clock').textContent = clockTime(time);
  const minute = Math.floor(time / 60000);
  if (minute !== lastMinute) { lastMinute = minute; render(); }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  scheduleAt = -Infinity;
  refresh();
});
setInterval(refresh, 12000);
setInterval(tick, 1000);
tick();
refresh();
