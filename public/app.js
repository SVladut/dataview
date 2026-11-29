import { buildCompetition, filterCategories } from './model.js';

const list = document.querySelector('#category-list');
const search = document.querySelector('#search');
const populatedOnly = document.querySelector('#populated-only');
const reset = document.querySelector('#reset-filters');
const number = new Intl.NumberFormat('ro-RO');
const openCategories = new Set();
let competition;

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
  const wrapper = element('div', 'table-scroll');
  const table = element('table');
  table.append(element('caption', '', `Sportivi înscriși · ${category.name}`));
  const head = element('thead');
  const headings = element('tr');
  const has = field => category.participants.some(athlete => athlete[field] !== undefined && athlete[field] !== null && athlete[field] !== '');
  const columns = [
    { label: 'Nr.', value: (_, index) => number.format(index + 1) },
    ...(has('team') ? [{ label: 'Echipa', value: athlete => athlete.team ?? '—' }] : []),
    { label: 'Sportiv', value: athlete => athlete.name },
    ...(has('club') ? [{ label: 'Club', value: athlete => athlete.club || '—' }] : []),
    ...(has('age') ? [{ label: 'Vârstă', value: athlete => athlete.age ? `${athlete.age} ani` : '—' }] : []),
    ...(has('weight') ? [{ label: 'Greutate', value: athlete => athlete.weight ? `${athlete.weight} kg` : '—' }] : []),
    ...(has('rank') ? [{ label: 'Grad', value: athlete => athlete.rank || '—' }] : []),
    ...(has('gender') ? [{ label: 'Sex', value: athlete => athlete.gender || '—' }] : []),
  ];
  if (columns.length === 2) table.classList.add('names-table');
  for (const column of columns) {
    const cell = element('th', '', column.label);
    cell.scope = 'col';
    headings.append(cell);
  }
  head.append(headings);
  const body = element('tbody');
  category.participants.forEach((athlete, index) => {
    const row = element('tr');
    for (const column of columns) row.append(element('td', '', column.value(athlete, index)));
    body.append(row);
  });
  table.append(head, body);
  wrapper.append(table);
  return wrapper;
}

function categoryRow(category) {
  const details = element('details', 'category');
  details.open = openCategories.has(category.id);
  const summary = element('summary');
  const name = element('span', 'category-name');
  name.append(element('strong', '', category.name));
  if (category.description) name.append(element('span', 'category-meta', category.description));
  const count = category.athleteCount;
  const badge = element('span', `count-badge${count ? '' : ' is-empty'}`, number.format(count));
  badge.setAttribute('aria-label', `${count} ${count === 1 ? 'sportiv înscris' : 'sportivi înscriși'}`);
  summary.append(name, badge);
  const content = element('div', 'category-content');
  let populated = false;
  const populate = () => {
    if (!populated && details.open) {
      content.append(participantTable(category));
      populated = true;
    }
  };
  details.addEventListener('toggle', () => {
    if (details.open) openCategories.add(category.id);
    else openCategories.delete(category.id);
    populate();
  });
  populate();
  details.append(summary, content);
  return details;
}

function render() {
  if (!competition) return;
  const categories = filterCategories(competition.categories, search.value, populatedOnly.checked);
  const filtered = Boolean(search.value.trim() || populatedOnly.checked);
  reset.hidden = !filtered;
  if (!competition.categories.length) {
    list.replaceChildren(emptyMessage('Înscrierile vor apărea aici.', 'Categoriile și sportivii vor fi afișați după actualizarea datelor.'));
  } else if (!categories.length) {
    list.replaceChildren(emptyMessage('Nicio categorie găsită.', 'Încearcă altă căutare sau resetează filtrele.'));
  } else {
    list.replaceChildren(...categories.map(categoryRow));
  }
  document.querySelector('#results-count').textContent = competition.updatedAt
    ? `${number.format(categories.length)} din ${number.format(competition.categories.length)} categorii`
    : 'Nicio actualizare disponibilă';
}

async function load() {
  list.setAttribute('aria-busy', 'true');
  document.querySelector('#stats').setAttribute('aria-busy', 'true');
  try {
    const response = await fetch(new URL('./data/registrations.json', import.meta.url), { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    competition = buildCompetition(await response.json());
    document.querySelector('#athlete-count').textContent = competition.updatedAt ? number.format(competition.athleteCount) : '—';
    document.querySelector('#category-count').textContent = competition.updatedAt ? number.format(competition.populatedCategoryCount) : '—';
    document.querySelector('#registration-count').textContent = competition.updatedAt ? number.format(competition.registrationCount) : '—';
    document.querySelector('#total-categories').textContent = competition.updatedAt ? number.format(competition.categories.length) : '—';
    document.querySelector('#data-note').textContent = competition.updatedAt
      ? `Ultima actualizare: ${new Intl.DateTimeFormat('ro-RO', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Bucharest' }).format(new Date(competition.updatedAt))}`
      : 'Datele înscrierilor nu sunt încă disponibile.';
    search.placeholder = competition.detailsPublished ? 'Caută o categorie sau un sportiv…' : 'Caută o categorie…';
    document.querySelector('#search-label').textContent = competition.detailsPublished ? 'Caută o categorie sau un sportiv' : 'Caută o categorie';
    document.querySelector('#categories-description').textContent = competition.detailsPublished
      ? 'Alege o categorie pentru a vedea sportivii înscriși.'
      : 'Alege o categorie pentru a vedea numărul de sportivi și înscrieri.';
    render();
  } catch (error) {
    competition = undefined;
    const message = emptyMessage('Înscrierile nu au putut fi încărcate.', 'Verifică conexiunea și încearcă din nou.');
    const retry = element('button', 'text-button', 'Reîncearcă');
    retry.type = 'button';
    retry.addEventListener('click', load);
    message.append(element('br'), retry);
    message.setAttribute('role', 'alert');
    list.replaceChildren(message);
    console.error('Încărcarea înscrierilor a eșuat:', error);
  } finally {
    list.setAttribute('aria-busy', 'false');
    document.querySelector('#stats').setAttribute('aria-busy', 'false');
  }
}

search.addEventListener('input', render);
populatedOnly.addEventListener('change', render);
reset.addEventListener('click', () => {
  search.value = '';
  populatedOnly.checked = false;
  render();
  search.focus();
});
load();
