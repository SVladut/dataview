import './bottom-menu.js?v=7';
import { athleteDisplayName, searchKey } from './model.js?v=16';
import { formatClubStatistics, filterClubs } from './statistics-model.js?v=11';
import { readCatalog } from './competition-api.js?v=2';
import { tatamiUrl } from './display.js?v=1';

const list = document.querySelector('#club-list');
const search = document.querySelector('#club-search');
const sort = document.querySelector('#club-sort');
const expand = document.querySelector('#expand-clubs');
const billingNote = document.querySelector('#billing-note');
const billingExplanation = billingNote.textContent;
const openClubs = new Set();
const number = new Intl.NumberFormat('ro-RO');
let statistics;
let visibleClubs = [];
const node = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};
const money = amount => amount == null ? '—' : new Intl.NumberFormat('ro-RO', { style: 'currency', currency: statistics.currency }).format(amount / 100);

function updateExpand() {
  expand.disabled = !visibleClubs.length;
  expand.textContent = visibleClubs.length && visibleClubs.every(club => openClubs.has(club.id)) ? 'Închide toate' : 'Deschide toate';
}

function clubContent(club) {
  const content = node('div', 'club-content');
  if (club.payment) {
    const bill = node('div', 'club-bill');
    for (const [label, amount] of [['Taxe sportivi', club.payment.individualMinor], ['Taxe echipe', club.payment.teamMinor], ['Total club', club.payment.totalMinor]]) {
      const item = node('div'); item.append(node('span', '', label), node('strong', '', money(amount))); bill.append(item);
    }
    content.append(bill);
  } else content.append(node('p', 'billing-note', 'Nu există sume de plată înregistrate pentru acest club.'));
  if (!club.athletes.length) { content.append(node('p', 'empty-message', 'Clubul are taxe înregistrate, dar nu are sportivi în categoriile exportate.')); return content; }
  const words = searchKey(search.value).split(/\s+/).filter(Boolean);
  const clubMatch = words.every(word => searchKey(club.name).includes(word));
  const athletes = clubMatch ? club.athletes : club.athletes.filter(athlete => words.every(word => searchKey(`${club.name} ${athlete.search}`).includes(word)));
  const table = node('table', 'club-athlete-table');
  table.append(node('caption', '', `${athletes.length} din ${club.athleteCount} sportivi · ${club.name}`));
  const head = node('thead'); const heading = node('tr');
  for (const text of ['Nr.', 'Sportiv', 'Probe înscrise', 'Categorii']) { const cell = node('th', '', text); cell.scope = 'col'; heading.append(cell); }
  head.append(heading); table.append(head); const body = node('tbody');
  athletes.forEach((athlete, index) => {
    const row = node('tr'); row.append(node('td', '', index + 1), node('td', 'club-athlete-name', athleteDisplayName(athlete.name)), node('td', 'entry-number', athlete.registrationCount));
    const cell = node('td'); const categories = node('div', 'athlete-categories');
    for (const category of athlete.categories) {
      const link = node('a', 'category-link', `${category.name} · ${category.fullName}`);
      link.href = tatamiUrl(`./?q=${encodeURIComponent(category.name)}&scope=category#categories`);
      link.dataset.gender = category.facets.gender; categories.append(link);
    }
    cell.append(categories); row.append(cell); body.append(row);
  });
  table.append(body); const scroll = node('div', 'table-scroll'); scroll.append(table); content.append(scroll);
  if (athletes.length !== club.athleteCount) content.append(node('p', 'billing-note', 'Totalul de plată este pentru întregul club.'));
  return content;
}

function clubRow(club) {
  const details = node('details', 'club-card'); details.open = openClubs.has(club.id);
  const summary = node('summary'); const name = node('span', 'club-name');
  name.append(node('strong', '', club.name), node('span', '', `${number.format(club.athleteCount)} sportivi · ${number.format(club.registrationCount)} înscrieri`));
  summary.append(name, node('span', 'club-amount', money(club.payment?.totalMinor)));
  const content = node('div'); let loaded = false;
  const populate = () => { if (details.open && !loaded) { content.append(clubContent(club)); loaded = true; } };
  details.addEventListener('toggle', () => { if (details.open) openClubs.add(club.id); else openClubs.delete(club.id); populate(); updateExpand(); });
  details.append(summary, content); populate(); return details;
}

function render() {
  if (!statistics) return;
  visibleClubs = filterClubs(statistics.clubs, search.value, sort.value);
  list.replaceChildren(...(visibleClubs.length ? visibleClubs.map(clubRow) : [node('p', 'empty-message', 'Niciun club găsit. Încearcă altă căutare.')]));
  document.querySelector('#club-results-count').textContent = `${number.format(visibleClubs.length)} din ${number.format(statistics.clubs.length)} cluburi`;
  updateExpand();
  const url = new URL(location.href);
  if (search.value) url.searchParams.set('q', search.value); else url.searchParams.delete('q');
  if (sort.value !== 'athletes-desc') url.searchParams.set('sort', sort.value); else url.searchParams.delete('sort');
  history.replaceState(null, '', url);
}

let loading = false;
async function load(background = false) {
  if (loading) return;
  loading = true;
  if (!background) list.setAttribute('aria-busy', 'true');
  try {
    const data = await readCatalog('statistics', background && Boolean(statistics));
    if (!data) return;
    statistics = formatClubStatistics(data);
    document.querySelector('#club-count').textContent = number.format(statistics.clubs.length);
    document.querySelector('#club-athlete-count').textContent = number.format(statistics.athleteCount);
    document.querySelector('#club-registration-count').textContent = `${number.format(statistics.registrationCount)} participări în categorii`;
    document.querySelector('#club-payment-total').textContent = statistics.billingAvailable ? money(statistics.totalMinor) : '—';
    billingNote.textContent = statistics.billingAvailable ? billingExplanation : 'Sumele de plată nu sunt încă disponibile.';
    render();
  } catch (error) {
    statistics = undefined;
    for (const id of ['club-count', 'club-athlete-count', 'club-payment-total']) {
      document.getElementById(id).textContent = '—';
    }
    document.querySelector('#club-registration-count').textContent = 'Participări indisponibile';
    document.querySelector('#club-results-count').textContent = '';
    billingNote.textContent = 'Sumele actuale nu au putut fi verificate.';
    const message = node('div', 'empty-message'); message.setAttribute('role', 'alert');
    message.append(node('strong', '', 'Statisticile nu au putut fi încărcate.'));
    const retry = node('button', 'text-button', 'Reîncearcă'); retry.type = 'button'; retry.addEventListener('click', () => load()); message.append(retry);
    list.replaceChildren(message); expand.disabled = true; console.error('Încărcarea statisticilor a eșuat:', error);
  } finally {
    loading = false;
    list.setAttribute('aria-busy', 'false');
    document.querySelector('#club-overview').setAttribute('aria-busy', 'false');
  }
}

document.querySelector('#club-search-form').addEventListener('submit', event => event.preventDefault());
search.addEventListener('input', render); sort.addEventListener('change', render);
expand.addEventListener('click', () => { const close = visibleClubs.every(club => openClubs.has(club.id)); for (const club of visibleClubs) { if (close) openClubs.delete(club.id); else openClubs.add(club.id); } render(); });
const params = new URL(location.href).searchParams;
search.value = params.get('q') || '';
if ([...sort.options].some(option => option.value === params.get('sort'))) sort.value = params.get('sort');
function refreshStatistics() {
  if (!document.hidden) load(true);
}

load();
setInterval(refreshStatistics, 12000);
document.addEventListener('visibilitychange', refreshStatistics);
