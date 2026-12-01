import { buildCompetition, sortCategories } from './model.js?v=20';
import { mergeCategories, readCatalogWithVersion, readCategoryState } from './competition-api.js?v=7';
import { channelName, notifyMatch } from './score-session.js?v=22';
import { createCategoryPicker } from './category-picker.js?v=1';

function format(category) {
  return category.facets.family === 't' ? 'course' : category.facets.format;
}

function label(category) {
  return category.id === category.fullName ? category.id : `${category.id} · ${category.fullName}`;
}

export function setupCategoryMerge(onMerge) {
  const dialog = document.querySelector('#category-merge');
  const form = dialog.querySelector('form');
  const source = createCategoryPicker(dialog.querySelector('#merge-source'), { label: 'Categoria sursă', onChange: chooseDestinations });
  const destination = createCategoryPicker(dialog.querySelector('#merge-destination'), { label: 'Categoria destinație', onChange: showDirection });
  const submit = form.querySelector('[type=submit]');
  const close = dialog.querySelector('#merge-close');
  const summary = dialog.querySelector('#merge-summary');
  const status = dialog.querySelector('#merge-status');
  const menu = document.querySelector('[data-merge-categories]');
  let categories = [];
  let catalogTag;
  let busy = false;
  let loadId = 0;

  const category = select => categories.find(item => item.id === select.value);

  function showDirection() {
    const from = category(source);
    const to = category(destination);
    submit.disabled = busy || !from || !to;
    submit.textContent = from && to ? `Mută ${from.id} în ${to.id}` : 'Confirmă comasarea';
    const count = from?.athleteCount;
    summary.textContent = from && to
      ? `${from.id} → ${to.id}. ${count} ${count === 1 ? 'sportiv din categoria sursă' : 'sportivi din categoria sursă'}.`
      : from ? `${from.id} · ${count} ${count === 1 ? 'sportiv de mutat' : 'sportivi de mutat'}. Alege categoria destinație.`
        : 'Alege mai întâi categoria din care muți sportivii.';
  }

  function chooseDestinations() {
    const from = category(source);
    const choices = from ? categories.filter(item => item.id !== from.id && format(item) === format(from)) : [];
    destination.setCategories(choices, from ? 'Nu există o categorie destinație compatibilă.' : 'Alege categoria sursă pentru a vedea destinațiile compatibile.');
    status.textContent = '';
    showDirection();
  }

  async function open() {
    if (dialog.open) return;
    const opened = ++loadId;
    categories = [];
    source.setCategories([], 'Se încarcă categoriile…');
    chooseDestinations();
    dialog.showModal();
    try {
      const { data, etag } = await readCatalogWithVersion();
      if (opened !== loadId || !dialog.open) return;
      catalogTag = etag;
      categories = sortCategories(buildCompetition(data).categories.filter(item => !item.mergedInto && item.detailsPublished !== false));
      const sources = categories.filter(item => item.athleteCount > 0);
      source.setCategories(sources, 'Nu există categorii cu sportivi de mutat.');
      if (sources.length) source.focus();
    } catch (error) {
      if (opened !== loadId || !dialog.open) return;
      source.setCategories([], 'Categoriile nu au putut fi încărcate. Redeschide fereastra pentru a reîncerca.');
      status.textContent = error.message;
    }
  }

  menu?.addEventListener('click', event => { event.preventDefault(); open(); });
  if (new URL(location.href).searchParams.get('manage') === 'merges') open();
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const from = category(source);
    const to = category(destination);
    if (busy || !from || !to) return;
    if (!window.confirm(`Din categoria ${label(from)}\nÎn categoria ${label(to)}\n\nMuți toți participanții din ${from.id} în ${to.id}? Tragerile și subgrupele existente vor fi retrase. Pentru un bracket nou, publică tragerea din categoria destinație.`)) return;
    busy = source.disabled = destination.disabled = close.disabled = true;
    status.textContent = '';
    showDirection();
    try {
      const [sourceState, destinationState] = await Promise.all([readCategoryState(from.id), readCategoryState(to.id)]);
      await mergeCategories({ sourceId: from.id, destinationId: to.id, catalogTag,
        sourceRevision: sourceState.revision, destinationRevision: destinationState.revision });
      onMerge();
      if (typeof BroadcastChannel === 'function') {
        const channel = new BroadcastChannel(channelName);
        notifyMatch(channel);
        channel.close();
      }
      categories = [];
      source.setCategories([], 'Comasarea a fost finalizată. Redeschide fereastra pentru o nouă comasare.');
      destination.setCategories([], 'Sportivii se află acum în categoria destinație.');
      status.textContent = `Participanții au fost mutați din ${label(from)} în ${label(to)}.`;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = close.disabled = false;
      source.disabled = !categories.some(item => item.athleteCount > 0);
      destination.disabled = !category(source) || !categories.some(item => item.id !== source.value && format(item) === format(category(source)));
      showDirection();
    }
  });
}
