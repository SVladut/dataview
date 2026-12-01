import './bottom-menu.js?v=4';
import { getCategoryFullName } from './category-names.js?v=10';
import { categoryFacets, searchKey } from './model.js?v=16';
import { readBrackets, readCatalog } from './competition-api.js?v=5';
import { tatamiUrl } from './display.js?v=1';
import { channelName } from './score-session.js?v=22';

const search = document.querySelector('#brackets-search');
const publishedOnly = document.querySelector('#brackets-published');
const list = document.querySelector('#brackets-list');
const status = document.querySelector('#brackets-status');
let categories = [];
let fingerprint;
let loading = false;

function node(tag, value) {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

function render() {
  if (fingerprint === undefined) return;
  const query = searchKey(search.value);
  const matches = categories.filter(category => (!publishedOnly.checked || category.published)
    && searchKey(category.id + ' ' + category.name).includes(query));
  list.replaceChildren(...matches.map(category => {
    const row = node('li', '');
    row.className = 'brackets-row';
    const label = node('div', '');
    const heading = node('h2', category.name);
    heading.className = 'brackets-category';
    label.append(node('code', category.id), heading);
    const action = category.published ? node('a', 'Vezi bracketul') : node('span', 'Tragere în așteptare');
    if (category.published) {
      action.href = tatamiUrl(`./bracket.html?category=${encodeURIComponent(category.id)}&view=public`);
      action.setAttribute('aria-label', `Vezi bracketul ${category.id} · ${category.name}`);
    }
    row.append(label, action);
    return row;
  }));
  const shown = matches.filter(category => category.published).length;
  status.textContent = matches.length ? `${shown} trageri publicate din ${matches.length} categorii afișate.` : 'Nu există categorii pentru aceste filtre.';
}

async function refresh() {
  if (loading || document.hidden) return;
  loading = true;
  try {
    const [catalog, saved] = await Promise.all([readCatalog(), readBrackets()]);
    const official = new Map(saved.map(draw => [draw.categoryId, draw.categoryName]));
    const divided = new Set(saved.map(draw => draw.parentCategoryId).filter(Boolean));
    const byId = new Map(catalog.categories.filter(category => !category.mergedInto && categoryFacets(category).family !== 't' && !divided.has(category.id))
      .map(category => [category.id, getCategoryFullName(category.id) ?? category.name]));
    for (const [id, name] of official) if (!byId.has(id)) byId.set(id, name ?? id);
    const collator = new Intl.Collator('ro', { numeric: true });
    const next = Array.from(byId, ([id, name]) => ({ id, name, published: official.has(id) }))
      .sort((a, b) => Number(b.published) - Number(a.published) || collator.compare(a.id, b.id));
    const key = JSON.stringify(next);
    if (key !== fingerprint) {
      categories = next;
      fingerprint = key;
      render();
    }
  } catch {
    fingerprint = undefined;
    list.replaceChildren();
    status.textContent = 'Tragerile nu pot fi citite momentan. Reîncarcă pagina pentru a încerca din nou.';
  } finally { loading = false; }
}

search.addEventListener('input', render);
publishedOnly.addEventListener('change', render);
document.addEventListener('visibilitychange', refresh);
window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(channelName) : null;
channel?.addEventListener('message', refresh);
setInterval(refresh, 12000);
refresh();
