import './bottom-menu.js?v=7';
import { operatorRequest, readCatalog } from './competition-api.js?v=8';
import { searchKey } from './model.js?v=21';
import { node } from './public-bracket-view.js?v=2';

const panel = document.querySelector('.rankings-panel');
const body = document.querySelector('#ranking-table tbody');
const caption = document.querySelector('#ranking-table caption');
const heading = document.querySelector('#rankings-name');
const status = document.querySelector('#rankings-status');
const retry = document.querySelector('#rankings-retry');
const search = document.querySelector('#rankings-search');
const tabs = document.querySelectorAll('.rankings-views button');
const queueDiplomas = document.querySelector('#queue-club-diplomas');
const diplomaFeedback = document.querySelector('#club-diploma-feedback');
const queueAthleteDiplomas = document.querySelector('#queue-athlete-diplomas');
const athleteFeedback = document.querySelector('#athlete-diploma-feedback');
const numbers = new Intl.NumberFormat('ro-RO');
let view = 'clubs';
let report;
let signature;
let loading = false;
let stale = false;

function rowFor(item) {
  const row = node('tr');
  const name = node('th', '', item.name);
  name.scope = 'row';
  if (view === 'athletes') name.append(node('span', 'ranking-clubs', item.clubs.join(' · ')));
  row.append(node('td', '', numbers.format(item.rank)), name,
    ...[item.gold, item.silver, item.bronze].map(count => node('td', '', numbers.format(count))),
    node('td', 'ranking-points', numbers.format(item.points)));
  return row;
}

function render() {
  const athletes = view === 'athletes';
  caption.textContent = athletes ? 'Clasamentul sportivilor' : 'Clasament pe cluburi';
  heading.textContent = athletes ? 'Sportiv' : 'Club';
  queueDiplomas.hidden = diplomaFeedback.hidden = athletes || !report?.clubs.length;
  queueAthleteDiplomas.hidden = athleteFeedback.hidden = !athletes || !Object.keys(report?.bestAthletes ?? {}).length;
  if (!report) return;
  const terms = searchKey(search.value).split(/\s+/).filter(Boolean);
  const rows = report[view].filter(item => {
    const label = searchKey([item.name, ...item.clubs].join(' '));
    return terms.every(term => label.includes(term));
  });
  body.replaceChildren(...rows.map(rowFor));
  panel.hidden = !rows.length;
  status.textContent = stale ? 'Clasamentul nu s-a putut actualiza.'
    : rows.length ? ''
      : report[view].length ? 'Niciun rezultat pentru această căutare.'
        : athletes ? 'Clasamentul apare după confirmarea primului podium.' : 'Nu sunt cluburi înscrise.';
}

async function load() {
  if (loading || document.hidden) return;
  loading = true;
  try {
    const next = await readCatalog('rankings');
    const nextSignature = JSON.stringify(next);
    if (stale || nextSignature !== signature) {
      stale = false;
      report = next;
      signature = nextSignature;
      render();
    }
    retry.hidden = true;
  } catch {
    stale = true;
    status.textContent = report ? 'Clasamentul nu s-a putut actualiza.' : 'Clasamentul nu s-a putut încărca.';
    retry.hidden = false;
  } finally { loading = false; }
}

for (const tab of tabs) {
  tab.addEventListener('click', () => {
    view = tab.dataset.view;
    tabs.forEach(button => button.setAttribute('aria-pressed', String(button === tab)));
    render();
  });
}
search.addEventListener('input', render);
retry.addEventListener('click', load);
function connectPrintButton(button, feedback, endpoint) {
  const message = feedback.querySelector('[role=status]');
  button.addEventListener('click', async () => {
    button.disabled = true;
    message.textContent = 'Se pregătesc diplomele…';
    try {
      const response = await operatorRequest('operator/rankings/' + endpoint, { method: 'POST' });
      const { count, changed } = await response.json();
      const label = count === 1 ? '1 diplomă' : `${numbers.format(count)} diplome`;
      message.textContent = changed ? `${label} în lista de printare.` : 'Diplomele acestui clasament sunt deja în lista de printare.';
    } catch (error) {
      message.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}
connectPrintButton(queueDiplomas, diplomaFeedback, 'club-diplomas');
connectPrintButton(queueAthleteDiplomas, athleteFeedback, 'best-athlete-diplomas');
document.addEventListener('visibilitychange', load);
setInterval(load, 12000);
load();
