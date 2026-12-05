import './bottom-menu.js?v=7';
import { categoryStorage, readBrackets, readCatalog, syncCategory } from './competition-api.js?v=10';
import { readDraw, channelName } from './score-session.js?v=22';
import { readCourse } from './course-session.js?v=2';
import { filterKey, filterOptions, filterPublicCategories, publicCategories } from './public-brackets-model.js?v=2';
import { courseView, drawView, entrantsView, node } from './public-bracket-view.js?v=5';

const form = document.querySelector('.brackets-filters');
const list = document.querySelector('#brackets-list');
const status = document.querySelector('#brackets-status');
const retry = document.querySelector('#brackets-retry');
const reset = form.querySelector('[type=reset]');
const fields = {
  category: form.querySelector('#brackets-search'),
  athlete: form.querySelector('#brackets-athlete'),
  club: form.querySelector('#brackets-club'),
  age: form.querySelector('#brackets-age'),
  sex: form.querySelector('#brackets-sex'),
  published: form.querySelector('#brackets-published'),
};
const keys = { category: 'categorie', athlete: 'sportiv', club: 'club', age: 'varsta', sex: 'sex' };
const params = new URLSearchParams(location.search);
const publicView = params.get('view') === 'public';
const share = document.querySelector('#brackets-share');
const exportButton = document.querySelector('#brackets-export');
const exportHint = document.querySelector('#brackets-export-hint');
if (publicView) {
  document.querySelector('.timetable-link').hidden = exportButton.hidden = exportHint.hidden = false;
  exportHint.textContent = 'Se încarcă tragerile pentru export…';
} else {
  share.hidden = false;
  const menu = document.createElement('competition-menu');
  menu.setAttribute('page', 'brackets');
  document.body.append(menu);
}
let linked = params.get('tablou') || '';
let opened = params.get('deschis') || null;
let openShared = Boolean(linked && !params.has('deschis'));
let categories = [];
let fingerprint;
let loading = false;
let loadFailed = false;
let detail;
let exportIds = [];
let exporting = false;

for (const key of ['category', 'athlete', 'sex']) fields[key].value = params.get(keys[key]) ?? '';
if (linked) fields.category.value = linked;
fields.published.checked = params.get('publicate') === '1';

function filters() {
  return {
    category: linked ? '' : filterKey(fields.category.value),
    athlete: filterKey(fields.athlete.value),
    club: fields.club.value,
    age: fields.age.value,
    sex: fields.sex.value,
    published: fields.published.checked,
  };
}

function saveUrl() {
  const url = new URL(location.href);
  for (const [field, key] of Object.entries(keys)) {
    const value = field === 'category' && linked ? '' : fields[field].value.trim();
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  for (const [key, value] of [['tablou', linked], ['deschis', opened ?? (linked ? '0' : '')],
    ['publicate', fields.published.checked ? '1' : '']]) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  if (url.href !== location.href) history.replaceState(null, '', url);
}

function fillOptions(field, label, options) {
  const select = fields[field];
  const current = fingerprint === undefined ? params.get(keys[field]) : select.value;
  select.replaceChildren(new Option(label, ''), ...options.map(([value, name]) => new Option(name, value)));
  if (current && !options.some(([value]) => value === current)) select.add(new Option(current, current));
  select.value = current || '';
}

function updateDetail(target, storage) {
  const { category, panel } = target;
  const draw = category.course || !storage ? null : readDraw(category.id, storage);
  const scroller = panel.querySelector('.public-board-scroll');
  const position = scroller ? { left: scroller.scrollLeft, top: scroller.scrollTop } : null;
  const focused = scroller && document.activeElement === scroller;
  let content;
  if (storage?.mergedInto || storage?.withdrawn || storage?.groups.length) {
    content = node('p', 'public-notice', 'Categoria s-a actualizat. Lista tragerilor se va reîncărca.');
  } else if (category.course) {
    content = courseView(storage && readCourse(category.id, storage), category, target.filters, storage?.resultReview);
  } else if (draw) {
    content = drawView(draw, storage, target.filters);
  } else {
    content = entrantsView(category, target.filters);
  }
  panel.replaceChildren(content);
  const nextScroller = panel.querySelector('.public-board-scroll');
  if (nextScroller && position) {
    nextScroller.scrollTo(position);
    if (focused) nextScroller.focus({ preventScroll: true });
  }
}

async function refreshDetail() {
  const target = detail;
  if (!target || target.loading || document.hidden) return;
  if (!target.category.published && !target.category.course) {
    if (target.storage !== null) {
      updateDetail(target);
      target.storage = null;
    }
    return;
  }
  target.loading = true;
  try {
    await syncCategory(target.category.id);
    if (detail !== target) return;
    const storage = categoryStorage(target.category.id);
    if (target.storage === storage) return;
    updateDetail(target, storage);
    target.storage = storage;
  } catch (error) {
    if (detail !== target) return;
    if (!target.storage) target.panel.replaceChildren(node('p', 'public-notice', error.message));
    if (!target.panel.querySelector('.public-detail-retry')) {
      const notice = node('p', 'public-detail-retry', 'Actualizarea scorurilor a eșuat. ');
      const button = node('button', 'quiet-button', 'Reîncearcă');
      button.type = 'button';
      button.addEventListener('click', refreshDetail);
      notice.append(button);
      target.panel.prepend(notice);
    }
    target.storage = undefined;
  } finally { target.loading = false; }
}

function categoryRow(category, selectedFilters) {
  const row = node('li', 'brackets-row');
  row.dataset.category = category.id;
  row.dataset.sex = category.gender;
  const expanded = category.id === opened;
  const button = node('button', 'brackets-open');
  const panelId = `tablou-${category.id}`;
  button.type = 'button';
  button.setAttribute('aria-expanded', String(expanded));
  button.setAttribute('aria-controls', panelId);
  const label = node('span', 'brackets-label');
  const meta = node('span', 'brackets-meta');
  meta.append(node('code', '', category.id));
  if (category.parentId) meta.append(node('span', '', `Grupă din ${category.parentId}`));
  if (category.ageGroup) meta.append(node('span', '', category.ageGroup));
  label.append(meta, node('strong', 'brackets-category', category.name));
  const indicators = node('span', 'brackets-indicators');
  if (category.athleteCount !== null) {
    const count = category.athleteCount;
    indicators.append(node('span', 'brackets-count', `${count} ${count === 1 ? 'sportiv' : 'sportivi'}`));
  }
  const state = category.course ? 'Traseu' : category.published ? 'Tragere publicată' : 'În așteptare';
  const badge = node('span', 'brackets-state', state);
  badge.dataset.published = String(category.published);
  const chevron = node('span', 'brackets-chevron', '⌄');
  chevron.setAttribute('aria-hidden', 'true');
  indicators.append(badge, chevron);
  button.append(label, indicators);
  button.addEventListener('click', () => {
    opened = expanded ? null : category.id;
    openShared = false;
    render();
    saveUrl();
    [...list.children].find(item => item.dataset.category === category.id)?.firstElementChild.focus({ preventScroll: true });
  });
  row.append(button);
  const panel = node('div', 'brackets-detail');
  panel.id = panelId;
  panel.hidden = !expanded;
  if (expanded) {
    detail = { category, panel, filters: selectedFilters };
    panel.append(node('p', 'public-notice', 'Se încarcă tabloul…'));
  }
  row.append(panel);
  return row;
}

function render() {
  if (fingerprint === undefined) return;
  const selectedFilters = filters();
  const filtered = filterPublicCategories(categories, selectedFilters)
    .filter(category => !linked || category.sharedIds.includes(linked));
  const revealShared = openShared && filtered.length > 0;
  if (revealShared) {
    opened = filtered.find(category => category.id === linked)?.id ?? (filtered.length === 1 ? filtered[0].id : null);
    openShared = false;
  }
  if (!filtered.some(category => category.id === opened)) opened = null;
  detail = undefined;
  list.replaceChildren(...filtered.map(category => categoryRow(category, selectedFilters)));
  const published = filtered.filter(category => category.published).length;
  if (publicView) {
    exportIds = filtered.filter(category => category.published || (category.course && category.people.length)).map(category => category.id);
    if (!exporting) updateExportButton();
  }
  status.textContent = filtered.length
    ? `${filtered.length} ${filtered.length === 1 ? 'categorie' : 'categorii'} · ${published} ${published === 1 ? 'tragere publicată' : 'trageri publicate'}`
    : 'Nu există categorii pentru aceste filtre.';
  if (loadFailed) status.textContent += ' Actualizarea listei a eșuat.';
  reset.hidden = !linked && !Object.values(selectedFilters).some(Boolean);
  if (revealShared && matchMedia('(max-width: 680px)').matches) {
    requestAnimationFrame(() => list.scrollIntoView({ block: 'start' }));
  }
  refreshDetail();
}

function updateExportButton() {
  exportButton.disabled = exporting || !exportIds.length || loadFailed;
  if (!exporting) {
    exportHint.textContent = loadFailed ? 'Actualizează lista pentru a exporta PDF-ul.'
      : exportIds.length ? `Exportă ${exportIds.length === 1 ? 'o categorie' : `${exportIds.length} categorii`} cu trageri sau liste de start.`
        : 'Nicio tragere sau listă de start pentru aceste filtre.';
  }
}

exportButton.addEventListener('click', async () => {
  if (exportButton.disabled) return;
  exporting = true;
  updateExportButton();
  exportButton.textContent = 'Se generează…';
  exportHint.textContent = 'Se pregătesc planșele PDF.';
  try {
    const response = await fetch('./api/brackets/pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ categories: exportIds }),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.detail || 'PDF-ul nu a putut fi generat.');
    }
    const url = URL.createObjectURL(await response.blob());
    const link = node('a');
    link.href = url;
    link.download = 'VictoryCup-Trageri.pdf';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    exporting = false;
    updateExportButton();
    exportHint.textContent = 'PDF-ul a fost generat.';
  } catch (error) {
    exporting = false;
    updateExportButton();
    exportHint.textContent = error.message;
  } finally { exportButton.textContent = 'Exportă PDF'; }
});

async function refresh() {
  if (loading || document.hidden) return;
  loading = true;
  try {
    const [catalog, draws] = await Promise.all([readCatalog('registrations?withTotals=true'), readBrackets(true)]);
    const next = publicCategories(catalog, draws);
    const key = JSON.stringify(next, (field, value) => field === 'people'
      ? value.map(person => [person.id, person.name, person.club, person.clubs, person.team]) : value);
    const recovered = loadFailed;
    loadFailed = false;
    retry.hidden = true;
    if (key !== fingerprint) {
      categories = next;
      const options = filterOptions(categories);
      fillOptions('club', 'Toate cluburile', options.clubs);
      fillOptions('age', 'Toate vârstele', options.ages.map(age => [age, age]));
      fingerprint = key;
      render();
    } else if (recovered) render();
  } catch {
    loadFailed = true;
    retry.hidden = false;
    if (fingerprint === undefined) {
      status.textContent = 'Tragerile nu pot fi citite momentan.';
      if (publicView && !exporting) updateExportButton();
    }
    else render();
  } finally { loading = false; }
}

form.addEventListener('submit', event => event.preventDefault());
form.addEventListener('input', event => {
  if (event.target === fields.category) {
    linked = '';
    openShared = false;
  }
  render();
  if (fingerprint !== undefined) saveUrl();
});
form.addEventListener('reset', event => {
  event.preventDefault();
  linked = '';
  openShared = false;
  for (const key of Object.keys(keys)) fields[key].value = '';
  fields.published.checked = false;
  render();
  saveUrl();
  fields.category.focus();
});
retry.addEventListener('click', refresh);
document.addEventListener('visibilitychange', () => { refresh(); refreshDetail(); });
window.addEventListener('pageshow', event => { if (event.persisted) { refresh(); refreshDetail(); } });
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(channelName) : null;
channel?.addEventListener('message', refreshDetail);
setInterval(refresh, 12000);
setInterval(refreshDetail, 3000);
refresh();
