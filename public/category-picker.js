import { FAMILY_LABELS, searchKey } from './model.js?v=20';

const searchIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';

function node(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function categoryContent(category) {
  const content = node('span', 'category-picker-copy');
  const meta = node('span', 'category-picker-meta');
  meta.append(node('strong', 'category-picker-code', category.id));
  const count = category.athleteCount;
  if (Number.isFinite(count)) meta.append(node('span', 'category-picker-count', `${count} ${count === 1 ? 'sportiv' : 'sportivi'}`));
  content.append(meta, node('span', 'category-picker-name', category.fullName || category.name || category.id));
  if (category.parentCategoryId) content.append(node('span', 'category-picker-group', `Subgrupă din ${category.parentCategoryId}`));
  return content;
}

/** Shared category selection for transfers and merges. Only supplied eligible rows can be chosen. */
export function createCategoryPicker(host, { label, onChange = () => {} }) {
  const id = host.id;
  host.classList.add('category-picker');
  host.innerHTML = `
    <fieldset class="category-picker-fieldset" disabled>
      <legend class="sr-only"></legend>
      <div class="category-picker-selection" hidden>
        <span class="category-picker-check" aria-hidden="true">✓</span>
        <div class="category-picker-selected-copy"></div>
        <button type="button" class="category-picker-change">Schimbă</button>
      </div>
      <div class="category-picker-browser">
        <div class="category-picker-search">
          ${searchIcon}
          <input id="${id}-search" type="search" role="combobox" autocomplete="off" spellcheck="false"
            aria-autocomplete="list" aria-expanded="true" aria-controls="${id}-results"
            aria-describedby="${id}-count" placeholder="Caută după cod, vârstă, denumire…">
          <button type="button" class="category-picker-clear" aria-label="Șterge căutarea" hidden>×</button>
        </div>
        <div class="category-picker-filters">
          <select class="category-picker-family"></select>
          <select class="category-picker-gender">
            <option value="">Feminin și masculin</option>
            <option value="female">Feminin</option>
            <option value="male">Masculin</option>
          </select>
        </div>
        <div class="category-picker-topline">
          <span id="${id}-count" role="status" aria-live="polite"></span>
          <button type="button" class="category-picker-reset" hidden>Resetează</button>
        </div>
        <div id="${id}-results" class="category-picker-results" role="listbox"></div>
        <p class="category-picker-empty"></p>
      </div>
    </fieldset>`;
  const fieldset = host.querySelector('fieldset');
  const search = host.querySelector('input');
  const family = host.querySelector('.category-picker-family');
  const gender = host.querySelector('.category-picker-gender');
  const browser = host.querySelector('.category-picker-browser');
  const results = host.querySelector('[role=listbox]');
  const count = host.querySelector('[role=status]');
  const empty = host.querySelector('.category-picker-empty');
  const reset = host.querySelector('.category-picker-reset');
  const clear = host.querySelector('.category-picker-clear');
  const selection = host.querySelector('.category-picker-selection');
  const change = host.querySelector('.category-picker-change');
  host.querySelector('legend').textContent = label;
  search.setAttribute('aria-label', `Caută: ${label.toLocaleLowerCase('ro')}`);
  results.setAttribute('aria-label', label);
  family.setAttribute('aria-label', `Probă: ${label.toLocaleLowerCase('ro')}`);
  gender.setAttribute('aria-label', `Gen: ${label.toLocaleLowerCase('ro')}`);
  let categories = [];
  let selected;
  let active = -1;
  let message = 'Se încarcă categoriile…';

  function activate(index) {
    const options = [...results.children];
    active = options.length ? Math.max(0, Math.min(index, options.length - 1)) : -1;
    options.forEach((option, i) => option.classList.toggle('is-active', i === active));
    if (active < 0) search.removeAttribute('aria-activedescendant');
    else {
      search.setAttribute('aria-activedescendant', options[active].id);
      options[active].scrollIntoView({ block: 'nearest' });
    }
  }

  function choose(category) {
    if (fieldset.disabled) return;
    selected = category;
    host.querySelector('.category-picker-selected-copy').replaceChildren(categoryContent(category));
    selection.hidden = false;
    browser.hidden = true;
    search.setAttribute('aria-expanded', 'false');
    change.focus({ preventScroll: true });
    onChange();
  }

  function render() {
    const terms = searchKey(search.value).replace(/[–—−]/g, '-').split(/\s+/).filter(Boolean);
    const filtered = categories.filter(category => {
      const text = searchKey([category.id, category.fullName, category.description, category.categorySearch,
        category.parentCategoryId, ...(category.facets?.labels ?? [])].join(' ')).replace(/[–—−]/g, '-');
      return (!family.value || category.facets?.family === family.value)
        && (!gender.value || category.facets?.gender === gender.value)
        && terms.every(term => text.includes(term));
    });
    results.replaceChildren(...filtered.map((category, index) => {
      const option = node('button', 'category-picker-option');
      option.type = 'button';
      option.tabIndex = -1;
      option.id = `${id}-option-${index}`;
      option.dataset.categoryId = category.id;
      option.dataset.gender = category.facets?.gender ?? '';
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(category.id === selected?.id));
      option.append(categoryContent(category), node('span', 'category-picker-option-mark', category.id === selected?.id ? '✓' : '+'));
      option.lastChild.setAttribute('aria-hidden', 'true');
      option.addEventListener('mousedown', event => event.preventDefault());
      option.addEventListener('click', () => choose(category));
      return option;
    }));
    active = -1;
    search.removeAttribute('aria-activedescendant');
    results.scrollTop = 0;
    const hasFilters = Boolean(search.value || family.value || gender.value);
    clear.hidden = !search.value;
    reset.hidden = !hasFilters;
    count.textContent = categories.length ? `${filtered.length} ${filtered.length === 1 ? 'categorie' : 'categorii'}${hasFilters ? ` din ${categories.length}` : ' disponibile'}` : '';
    empty.hidden = Boolean(filtered.length);
    empty.textContent = categories.length ? 'Nicio categorie găsită. Încearcă alt cod sau resetează filtrele.' : message;
    host.classList.toggle('is-disabled', fieldset.disabled);
    host.querySelector('.category-picker-filters').hidden = !categories.length;
  }

  function resetFilters() {
    search.value = family.value = gender.value = '';
    render();
  }

  search.addEventListener('input', render);
  family.addEventListener('change', render);
  gender.addEventListener('change', render);
  clear.addEventListener('click', () => { search.value = ''; render(); search.focus(); });
  reset.addEventListener('click', () => { resetFilters(); search.focus(); });
  change.addEventListener('click', () => {
    browser.hidden = !browser.hidden;
    search.setAttribute('aria-expanded', String(!browser.hidden));
    if (!browser.hidden) { render(); search.focus(); }
  });
  search.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      activate(active < 0 ? (event.key === 'ArrowDown' ? 0 : results.children.length - 1) : active + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (active >= 0) results.children[active]?.click();
      else if (results.children.length === 1) results.firstChild.click();
    } else if (event.key === 'Escape' && selected) {
      event.preventDefault();
      event.stopPropagation();
      browser.hidden = true;
      search.setAttribute('aria-expanded', 'false');
      change.focus();
    }
  });

  render();
  return {
    get value() { return selected?.id ?? ''; },
    get disabled() { return fieldset.disabled; },
    set disabled(value) { fieldset.disabled = value; host.classList.toggle('is-disabled', value); },
    setCategories(rows, emptyMessage = 'Nu există categorii disponibile.') {
      categories = rows;
      selected = undefined;
      message = emptyMessage;
      selection.hidden = true;
      browser.hidden = false;
      search.setAttribute('aria-expanded', 'true');
      const families = new Set(rows.map(category => category.facets?.family).filter(Boolean));
      family.replaceChildren(new Option('Toate probele', ''), ...Object.entries(FAMILY_LABELS)
        .filter(([key]) => families.has(key)).map(([key, title]) => new Option(title, key)));
      fieldset.disabled = !rows.length;
      resetFilters();
    },
    focus() { (selected && browser.hidden ? change : search).focus({ preventScroll: true }); },
  };
}
