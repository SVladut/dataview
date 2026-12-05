import './bottom-menu.js?v=7';
import { readCatalog } from './competition-api.js?v=7';
import { calculateAwards } from './necesar-model.js?v=2';

const results = document.querySelector('#awards-results');
const panel = document.querySelector('#awards-panel');
const status = document.querySelector('#awards-status');
const refresh = document.querySelector('#awards-refresh');
const rows = panel.querySelectorAll('[data-award]');
const number = new Intl.NumberFormat('ro-RO');

async function loadAwards() {
  if (refresh.disabled) return;
  refresh.disabled = true;
  results.setAttribute('aria-busy', 'true');
  status.dataset.error = 'false';
  status.textContent = 'Se calculează necesarul…';
  try {
    const data = await readCatalog('registrations?withTotals=true');
    const { totals, recommended, awardedCategories } = calculateAwards(data);
    for (const row of rows) {
      const item = row.dataset.award;
      row.querySelector('[data-total]').textContent = number.format(totals[item]);
      row.querySelector('[data-recommended]').textContent = number.format(recommended[item]);
    }
    panel.hidden = false;
    status.textContent = awardedCategories === 0 ? 'Momentan nu există categorii eligibile pentru premiere.'
      : awardedCategories === 1 ? 'Calculat pentru o categorie sau subgrupă eligibilă.'
        : `Calculat pentru ${number.format(awardedCategories)} categorii sau subgrupe eligibile.`;
  } catch (error) {
    panel.hidden = true;
    status.dataset.error = 'true';
    status.textContent = `Necesarul nu a putut fi calculat. ${error.message}`;
  } finally {
    refresh.disabled = false;
    results.setAttribute('aria-busy', 'false');
  }
}

refresh.addEventListener('click', loadAwards);
window.addEventListener('pageshow', event => { if (event.persisted) loadAwards(); });
loadAwards();
