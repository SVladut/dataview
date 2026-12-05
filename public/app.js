import { athleteDisplayName, buildCompetition, categoriesWithGroups, categoryTabCounts, filterCategories, searchKey, sortCategories } from './model.js?v=21';
import './bottom-menu.js?v=6';
import { groupTeams } from './team-names.js?v=1';
import { readBrackets, readCatalog } from './competition-api.js?v=7';
import { tatamiUrl } from './display.js?v=1';
import { setupCategoryMerge } from './category-merge.js?v=2';
import { setupAthleteActions } from './athlete-actions.js?v=4';
import { setupAthleteAddition } from './athlete-addition.js?v=1';

const list = document.querySelector('#category-list');
const search = document.querySelector('#search');
const populatedOnly = document.querySelector('#populated-only');
const reset = document.querySelector('#reset-filters');
const number = new Intl.NumberFormat('ro-RO');
const openCategories = new Set();
const controls = [
  { id: 'search', key: 'q', label: 'Căutare', initial: '' },
  { id: 'search-scope', key: 'scope', label: 'Caută', initial: 'all' },
  { id: 'family', key: 'family', label: 'Probă', initial: '' },
  { id: 'gender', key: 'gender', label: 'Categorie', initial: '' },
  { id: 'format', key: 'format', label: 'Format', initial: '' },
  { id: 'division', key: 'division', label: 'Tip', initial: '' },
  { id: 'bracket-status-filter', key: 'bracket', label: 'Bracket', initial: '' },
  { id: 'sort-order', key: 'sort', label: 'Sortare', initial: 'name-asc' },
].map(control => ({ ...control, node: document.getElementById(control.id) }));
const expandAll = document.querySelector('#expand-all');
let competition;
let publishedBrackets = null;
let visibleCategories = [];
const openAthleteAction = setupAthleteActions(() => load(true));
const openAthleteAddition = setupAthleteAddition(() => load(true));


function currentFilters() {
  return { populatedOnly: populatedOnly.checked,
    scope: document.querySelector('#search-scope').value,
    family: document.querySelector('#family').value,
    gender: document.querySelector('#gender').value,
    format: document.querySelector('#format').value,
    division: document.querySelector('#division').value,
    bracket: document.querySelector('#bracket-status-filter').value,
    publishedBrackets };
}

function syncUrl() {
  const url = new URL(location.href);
  for (const key of ['status', 'min', 'max']) url.searchParams.delete(key);
  for (const control of controls) {
    if (control.node.value !== control.initial) url.searchParams.set(control.key, control.node.value);
    else url.searchParams.delete(control.key);
  }
  if (populatedOnly.checked) url.searchParams.set('populated', '1');
  else url.searchParams.delete('populated');
  history.replaceState(null, '', url);
}

function restoreFilters() {
  const params = new URL(location.href).searchParams;
  for (const control of controls) {
    const value = params.get(control.key);
    if (value === null) continue;
    if (control.node.tagName === 'SELECT' && ![...control.node.options].some(option => option.value === value)) continue;
    control.node.value = value;
  }
  populatedOnly.checked = params.get('populated') === '1';
}

function updateExpandButton() {
  expandAll.disabled = !visibleCategories.length;
  const expanded = visibleCategories.length > 0 && visibleCategories.every(category => openCategories.has(category.id));
  expandAll.textContent = expanded ? 'Închide toate' : 'Deschide toate';
  expandAll.setAttribute('aria-expanded', String(expanded));
}

function renderActiveFilters() {
  const active = controls.filter(control => control.node.value !== control.initial);
  const container = document.querySelector('#active-filters');
  const chips = active.map(control => {
    const value = control.node.tagName === 'SELECT' ? control.node.selectedOptions[0].textContent : control.node.value;
    const chip = element('button', 'filter-chip', `${control.label}: ${value}`);
    if (control.id === 'gender') chip.dataset.gender = control.node.value;
    chip.type = 'button';
    chip.setAttribute('aria-label', `Elimină filtrul ${control.label}: ${value}`);
    const close = element('span', '', '×');
    close.setAttribute('aria-hidden', 'true');
    chip.append(close);
    chip.addEventListener('click', () => { control.node.value = control.initial; applyFilters(); control.node.focus(); });
    return chip;
  });
  if (populatedOnly.checked) {
    const chip = element('button', 'filter-chip', 'Doar cu sportivi');
    chip.type = 'button';
    chip.setAttribute('aria-label', 'Elimină filtrul Doar cu sportivi');
    const close = element('span', '', '×'); close.setAttribute('aria-hidden', 'true'); chip.append(close);
    chip.addEventListener('click', () => { populatedOnly.checked = false; applyFilters(); populatedOnly.focus(); });
    chips.push(chip);
  }
  container.replaceChildren(...chips);
  container.hidden = !chips.length;
  reset.hidden = !chips.length;
  document.querySelector('#reset-filters-top').hidden = !chips.length;
  const badge = document.querySelector('#filter-count');
  badge.textContent = String(chips.length);
  badge.hidden = !chips.length;
}

function applyFilters() {
  render();
  syncUrl();
}

function nameMatches(athlete) {
  const terms = searchKey(search.value).split(/\s+/).filter(Boolean);
  const value = searchKey([athlete.name, athlete.club].join(' '));
  return terms.length > 0 && terms.every(term => value.includes(term));
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function emptyMessage(title, description) {
  const message = element('div', 'empty-message');
  message.append(element('strong', '', title), element('span', '', description));
  return message;
}

function participantTable(category) {
  if (category.detailsPublished === false && category.athleteCount > 0) {
    const content = element('div', 'category-summary');
    content.append(element('p', '', `${number.format(category.athleteCount)} ${category.athleteCount === 1 ? 'sportiv' : 'sportivi'} · ${number.format(category.registrationCount)} ${category.registrationCount === 1 ? 'înscriere' : 'înscrieri'}${category.teamCount ? ` · ${number.format(category.teamCount)} ${category.teamCount === 1 ? 'echipă' : 'echipe'}` : ''}`));
    content.append(element('p', 'category-meta', 'Lista nominală a sportivilor nu este încă publicată.'));
    return content;
  }
  if (!category.participants.length) return element('p', 'empty-message', 'Nu există sportivi înscriși în această categorie.');
  if (category.facets.format === 'team' && !category.teamGroup && category.participants.some(athlete => athlete.team != null)) {
    const wrapper = element('div', 'team-groups');
    for (const { name, members } of category.teams ?? groupTeams(category.participants)) {
      if (document.querySelector('#search-scope').value === 'athlete' && search.value.trim() && !members.some(nameMatches)) continue;
      const group = element('section', 'team-card');
      const header = element('div', 'team-heading');
      header.append(element('h3', '', name));
      group.append(header, participantTable({ ...category, participants: members, teamGroup: true }));
      wrapper.append(group);
    }
    return wrapper;
  }
  const participants = !category.teamGroup && document.querySelector('#search-scope').value === 'athlete' && search.value.trim()
    ? category.participants.filter(nameMatches) : category.participants;
  const wrapper = element('div', 'table-scroll');
  const table = element('table');
  const categoryTitle = category.fullName === category.name ? category.name : `${category.name} · ${category.fullName}`;
  const caption = participants.length === category.participants.length ? `Sportivi înscriși · ${categoryTitle}`
    : `${participants.length} rezultate din ${category.participants.length} sportivi · ${categoryTitle}`;
  table.append(element('caption', '', caption));
  const head = element('thead');
  const headings = element('tr');
  const has = field => category.participants.some(athlete => athlete[field] !== undefined && athlete[field] !== null && athlete[field] !== '');
  const columns = [
    { label: 'Nr.', value: (_, index) => number.format(index + 1) },
    ...(has('team') && !category.teamGroup ? [{ label: 'Echipa', value: athlete => athlete.team ?? '—' }] : []),
    { label: 'Sportiv', field: 'name', value: athlete => athlete.name },
    ...(has('club') ? [{ label: 'Club', value: athlete => athlete.club || '—' }] : []),
    ...(has('age') ? [{ label: 'Vârstă', value: athlete => athlete.age ? `${athlete.age} ani` : '—' }] : []),
    ...(has('weight') ? [{ label: 'Greutate', value: athlete => athlete.weight ? `${athlete.weight} kg` : '—' }] : []),
    ...(has('rank') ? [{ label: 'Grad', value: athlete => athlete.rank || '—' }] : []),
    ...(has('gender') ? [{ label: 'Sex', value: athlete => athlete.gender || '—' }] : []),
  ];
  if (columns.length <= 3) table.classList.add('names-table');
  for (const column of columns) {
    const cell = element('th', '', column.label);
    cell.scope = 'col';
    headings.append(cell);
  }
  head.append(headings);
  const body = element('tbody');
  participants.forEach((athlete, index) => {
    const row = element('tr');
    if (document.querySelector('#search-scope').value !== 'category' && nameMatches(athlete)) row.classList.add('athlete-match');
    for (const column of columns) {
      const cell = element('td');
      if (column.field === 'name') {
        const person = element('span', 'athlete-person');
        const initials = athlete.name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toLocaleUpperCase('ro');
        const avatar = element('span', 'athlete-avatar', initials); avatar.setAttribute('aria-hidden', 'true');
        person.append(avatar, element('span', '', athleteDisplayName(athlete.name)), athleteActions(athlete, category));
        cell.append(person);
      } else cell.textContent = column.value(athlete, index);
      row.append(cell);
    }
    body.append(row);
  });
  table.append(head, body);
  wrapper.append(table);
  return wrapper;
}

function athleteActions(athlete, category) {
  const actions = element('span', 'athlete-actions');
  const choices = category.facets.format === 'team'
    ? [['edit', '✎', 'Editează sportivul'], ['remove', '×', 'Șterge sportivul din categorie']]
    : [['move', '⇄', 'Mută sportivul'], ['edit', '✎', 'Editează sportivul'], ['remove', '×', 'Șterge sportivul din categorie']];
  for (const [action, icon, label] of choices) {
    const button = element('button', action === 'remove' ? 'danger-button' : '', icon);
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', `${label} ${athlete.name}`);
    button.addEventListener('click', () => openAthleteAction(action, athlete, category));
    actions.append(button);
  }
  return actions;
}

function bracketLink(category) {
  const course = category.facets.family === 't';
  const bracket = element('a', 'bracket-link', course ? 'Listă de start' : 'Bracket');
  bracket.href = tatamiUrl(`./${course ? 'traseu' : 'bracket'}.html?category=${encodeURIComponent(category.id)}`);
  bracket.setAttribute('aria-label', `${bracket.textContent} pentru ${category.name}`);
  return bracket;
}

function subgroupList(subgroups) {
  const list = element('div', 'category-subgroups');
  for (const group of subgroups) {
    const section = element('section', 'category-subgroup');
    const header = element('header', 'category-subgroup-heading');
    const title = element('h3', '', group.name);
    const count = group.athleteCount;
    header.append(title, element('span', '', `${number.format(count)} ${count === 1 ? 'sportiv' : 'sportivi'}`), bracketLink(group), addAthleteButton(group));
    section.append(header, participantTable(group));
    list.append(section);
  }
  return list;
}

function addAthleteButton(category) {
  const button = element('button', 'add-athlete-button', '+ Adaugă sportiv');
  button.type = 'button';
  button.setAttribute('aria-label', `Adaugă sportiv în ${category.id}`);
  button.addEventListener('click', () => openAthleteAddition(category));
  return button;
}

function categoryRow(category) {
  const details = element('details', 'category');
  details.dataset.family = category.facets.family;
  details.dataset.gender = category.facets.gender;
  details.open = openCategories.has(category.id);
  const summary = element('summary');
  const name = element('span', 'category-name');
  name.append(element('strong', '', category.name));
  if (category.fullName !== category.name) name.append(element('span', 'category-full-name', category.fullName));
  const meta = element('span', 'category-meta', category.facets.labels.filter(label => label !== 'Open' && label !== 'Standard').join(' · '));
  if (category.facets.division === 'open') meta.append(element('span', 'open-tag', 'OPEN'));
  name.append(meta, bracketLink(category));
  const mark = element('span', 'category-mark', { kata: 'K', kumite: 'KU', mm: 'MM', t: 'T', other: 'V' }[category.facets.family]);
  mark.setAttribute('aria-hidden', 'true');
  const count = category.athleteCount;
  const badge = element('span', `count-badge${count ? '' : ' is-empty'}`, number.format(count));
  badge.setAttribute('aria-label', `${count} ${count === 1 ? 'sportiv înscris' : 'sportivi înscriși'}`);
  summary.append(mark, name, badge);
  const content = element('div', 'category-content');
  let populated = false;
  const populate = () => {
    if (!populated && details.open) {
      if (!category.subgroups) content.append(addAthleteButton(category));
      content.append(category.subgroups ? subgroupList(category.subgroups) : participantTable(category));
      populated = true;
    }
  };
  details.addEventListener('toggle', () => {
    if (details.open) openCategories.add(category.id);
    else openCategories.delete(category.id);
    populate();
    updateExpandButton();
  });
  populate();
  details.append(summary, content);
  return details;
}

function render() {
  if (!competition) return;
  const filters = currentFilters();
  const unavailable = Boolean(filters.bracket && !publishedBrackets);
  const categories = sortCategories(filterCategories(competition.categories, search.value, filters), document.querySelector('#sort-order').value);
  visibleCategories = categories;
  const tabCounts = categoryTabCounts(competition.categories, search.value, filters);
  document.querySelector('#gender-all-count').textContent = number.format(tabCounts.all);
  document.querySelector('#gender-female-count').textContent = number.format(tabCounts.female);
  document.querySelector('#gender-male-count').textContent = number.format(tabCounts.male);
  renderActiveFilters();
  for (const button of document.querySelectorAll('[data-gender-filter]')) {
    button.setAttribute('aria-pressed', String(button.dataset.genderFilter === filters.gender));
  }
  if (unavailable) {
    const message = emptyMessage('Starea bracketurilor este indisponibilă.', 'Încearcă din nou pentru a actualiza lista.');
    const retry = element('button', 'text-button', 'Reîncearcă');
    retry.type = 'button';
    retry.addEventListener('click', () => load());
    message.append(retry);
    list.replaceChildren(message);
  } else if (!competition.categories.length) {
    list.replaceChildren(emptyMessage('Înscrierile vor apărea aici.', 'Categoriile și sportivii vor fi afișați după actualizarea datelor.'));
  } else if (!categories.length) {
    list.replaceChildren(emptyMessage('Nicio categorie găsită.', 'Încearcă altă căutare sau resetează filtrele.'));
  } else {
    list.replaceChildren(...categories.map(categoryRow));
  }
  document.querySelector('#results-count').textContent = unavailable ? '' : competition.updatedAt
    ? `${number.format(categories.length)} din ${number.format(competition.categories.length)} categorii`
    : 'Nicio actualizare disponibilă';
  document.querySelector('#visible-results').textContent = unavailable ? 'Rezultate indisponibile'
    : `${number.format(categories.length)} ${categories.length === 1 ? 'categorie găsită' : 'categorii găsite'}`;
  const athleteIds = new Set(categories.flatMap(category => (category.subgroups ?? [category])
    .flatMap(row => row.participants.map(athlete => athlete.id))));
  document.querySelector('#filtered-athletes').textContent = unavailable ? '' : competition.detailsPublished
    ? `${number.format(athleteIds.size)} sportivi în categoriile afișate`
    : `${number.format(categories.reduce((sum, category) => sum + category.athleteCount, 0))} participări în categoriile afișate`;
  updateExpandButton();
}

let loading = false;
async function load(background = false) {
  if (loading) return;
  loading = true;
  if (!background) {
    list.setAttribute('aria-busy', 'true');
    document.querySelector('#stats').setAttribute('aria-busy', 'true');
  }
  try {
    const [data, nextBrackets] = await Promise.all([
      readCatalog('registrations?withTotals=true', background && Boolean(competition)),
      readBrackets().then(draws => new Set(draws.map(draw => draw.categoryId))).catch(() => null),
    ]);
    const bracketsChanged = nextBrackets?.size !== publishedBrackets?.size
      || (nextBrackets && [...nextBrackets].some(id => !publishedBrackets?.has(id)));
    publishedBrackets = nextBrackets;
    if (!data) {
      if (bracketsChanged && currentFilters().bracket) render();
      return;
    }
    const catalog = buildCompetition(data);
    competition = { ...catalog, categories: categoriesWithGroups(catalog.categories, data.categoryGroups) };
    const totals = data.statisticsTotals;
    document.querySelector('#athlete-count').textContent = number.format(totals.athleteCount);
    document.querySelector('#category-count').textContent = number.format(totals.populatedCategoryCount);
    document.querySelector('#registration-count').textContent = number.format(totals.registrationCount);
    document.querySelector('#total-categories').textContent = competition.updatedAt ? number.format(competition.categories.length) : '—';
    const families = new Set(competition.categories.map(category => category.facets.family));
    for (const option of document.querySelector('#family').options) option.hidden = Boolean(option.value && !families.has(option.value));
    search.placeholder = competition.detailsPublished ? 'Caută o categorie sau un sportiv…' : 'Caută o categorie…';
    document.querySelector('#search-label').textContent = competition.detailsPublished ? 'Caută o categorie sau un sportiv' : 'Caută o categorie';
    document.querySelector('#categories-description').textContent = competition.detailsPublished
      ? 'Alege o categorie pentru a vedea sportivii înscriși.'
      : 'Alege o categorie pentru a vedea numărul de sportivi și înscrieri.';
    render();
  } catch (error) {
    competition = undefined;
    for (const id of ['athlete-count', 'category-count', 'registration-count', 'total-categories']) {
      document.getElementById(id).textContent = '—';
    }
    document.querySelector('#filtered-athletes').textContent = '';
    document.querySelector('#visible-results').textContent = 'Datele actuale sunt indisponibile';
    expandAll.disabled = true;
    const message = emptyMessage('Înscrierile nu au putut fi încărcate.', 'Verifică conexiunea și încearcă din nou.');
    const retry = element('button', 'text-button', 'Reîncearcă');
    retry.type = 'button';
    retry.addEventListener('click', () => load());
    message.append(element('br'), retry);
    message.setAttribute('role', 'alert');
    list.replaceChildren(message);
    console.error('Încărcarea înscrierilor a eșuat:', error);
  } finally {
    loading = false;
    list.setAttribute('aria-busy', 'false');
    document.querySelector('#stats').setAttribute('aria-busy', 'false');
  }
}

document.querySelector('#filters-form').addEventListener('submit', event => event.preventDefault());
for (const control of controls) control.node.addEventListener(control.node.tagName === 'SELECT' ? 'change' : 'input', applyFilters);
populatedOnly.addEventListener('change', applyFilters);
function resetFilters() {
  for (const control of controls) control.node.value = control.initial;
  populatedOnly.checked = false;
  applyFilters();
  search.focus();
}
reset.addEventListener('click', resetFilters);
document.querySelector('#reset-filters-top').addEventListener('click', resetFilters);
for (const button of document.querySelectorAll('[data-gender-filter]')) button.addEventListener('click', () => {
  document.querySelector('#gender').value = button.dataset.genderFilter;
  applyFilters();
});
document.addEventListener('keydown', event => {
  const target = event.target;
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !target.closest('input,textarea,select,[contenteditable=true]')) {
    event.preventDefault(); search.focus();
  }
});
expandAll.addEventListener('click', () => {
  const closeAll = visibleCategories.every(category => openCategories.has(category.id));
  for (const category of visibleCategories) {
    if (closeAll) openCategories.delete(category.id); else openCategories.add(category.id);
  }
  render();
});
restoreFilters();
if (matchMedia('(max-width: 680px)').matches) document.querySelector('#filter-panel').open = false;
function refreshCatalog() {
  if (!document.hidden) load(true);
}

load();
setupCategoryMerge(() => load(true));
setInterval(refreshCatalog, 12000);
document.addEventListener('visibilitychange', refreshCatalog);
