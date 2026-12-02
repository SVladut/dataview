import { athleteDisplayName, buildCompetition, categoriesWithGroups, sortCategories } from './model.js?v=20';
import { adjustAthlete, readCatalog, readCatalogWithVersion, readCategoryState } from './competition-api.js?v=7';
import { channelName, newDraw, notifyMatch } from './score-session.js?v=22';
import { createCategoryPicker } from './category-picker.js?v=1';

const parentId = category => category.parentCategoryId ?? category.id;
const label = category => category.id === category.fullName ? category.id : `${category.id} · ${category.fullName}`;

async function loadRoster(category) {
  const categoryId = parentId(category);
  const groupId = category.parentCategoryId ? category.id : null;
  const [base, group] = await Promise.all([readCategoryState(categoryId), groupId ? readCategoryState(groupId) : null]);
  return { ref: { categoryId, revision: base.revision, groupId, groupRevision: group?.revision }, draw: group?.document.draw };
}

function changeGroupDraw(category, draw, athlete, adding) {
  if (!category.parentCategoryId || category.facets.family === 't') return null;
  if (!draw) throw new Error('Grupa a fost modificată. Redeschide lista sportivilor.');
  const entrants = draw.state.slots.filter(Boolean);
  if (adding) entrants.push({ id: athlete.id, name: athlete.name, club: athlete.club ?? '', members: [] });
  const roster = adding ? entrants : entrants.filter(person => person.id !== athlete.id);
  return roster.length ? newDraw({ id: category.id, fullName: draw.categoryName }, roster) : null;
}

export function setupAthleteActions(onChange) {
  const dialog = document.querySelector('#athlete-adjustment');
  const form = dialog.querySelector('form');
  const destination = createCategoryPicker(dialog.querySelector('#adjustment-destination'), { label: 'Categoria destinație', onChange: showDirection });
  const name = dialog.querySelector('#adjustment-name');
  const club = dialog.querySelector('#adjustment-club');
  const submit = form.querySelector('[type=submit]');
  const close = dialog.querySelector('#adjustment-close');
  const status = dialog.querySelector('#adjustment-status');
  const direction = dialog.querySelector('#adjustment-direction');
  let context;
  let busy = false;

  function showDirection() {
    if (!context?.moving) return;
    const target = context.destinations.get(destination.value);
    direction.textContent = target ? `${context.category.id} → ${target.id} · ${athleteDisplayName(context.athlete.name)}` : '';
    submit.disabled = busy || !target;
  }

  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || submit.disabled) return;
    const { athlete, category, moving, catalogTag, destinations } = context;
    const target = moving ? destinations.get(destination.value) : null;
    if (moving && !target) return;
    if (target && !window.confirm(`Muți doar pe ${athleteDisplayName(athlete.name)}?\n\nDin ${label(category)}\nÎn ${label(target)}\n\nTragerile afectate se actualizează pentru noua componență.`)) return;
    busy = submit.disabled = close.disabled = destination.disabled = name.disabled = club.disabled = true;
    status.textContent = '';
    let saved = false;
    try {
      const [source, next] = await Promise.all([loadRoster(category), target ? loadRoster(target) : null]);
      await adjustAthlete({ source: source.ref, destination: next?.ref, athleteId: athlete.id,
        teamId: athlete.team == null ? null : String(athlete.team), catalogTag, name: name.value, club: club.value,
        sourceDraw: target ? changeGroupDraw(category, source.draw, athlete, false) : null,
        destinationDraw: target ? changeGroupDraw(target, next.draw, athlete, true) : null });
      saved = true;
      onChange();
      if (typeof BroadcastChannel === 'function') {
        const channel = new BroadcastChannel(channelName);
        notifyMatch(channel);
        channel.close();
      }
      status.textContent = target ? `${athleteDisplayName(athlete.name)} a fost mutat din ${category.id} în ${target.id}.`
        : 'Datele înscrierii au fost salvate.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = close.disabled = false;
      if (!saved) {
        destination.disabled = !context.destinations.size;
        name.disabled = club.disabled = false;
        submit.disabled = moving && !destination.value;
      }
    }
  });

  return async (action, athlete, category) => {
    const moving = action === 'move';
    const opened = { moving, athlete, category, destinations: new Map() };
    context = opened;
    dialog.querySelector('h2').textContent = moving ? 'Mută sportivul' : 'Editează înscrierea';
    dialog.querySelector('#adjustment-athlete').textContent = `${athleteDisplayName(athlete.name)} · ${label(category)}`;
    dialog.querySelector('#adjustment-destination-field').hidden = !moving;
    dialog.querySelector('#adjustment-fields').hidden = moving;
    name.required = !moving;
    name.value = athlete.name;
    club.value = athlete.club ?? '';
    name.disabled = club.disabled = destination.disabled = submit.disabled = true;
    submit.textContent = moving ? 'Confirmă transferul' : 'Salvează';
    direction.textContent = moving ? `Din ${category.id}` : 'Modifici numele și clubul din această înscriere.';
    status.textContent = '';
    destination.setCategories([], 'Se încarcă destinațiile compatibile…');
    dialog.showModal();
    try {
      const { data: registrations, etag } = await readCatalogWithVersion();
      if (context !== opened || !dialog.open) return;
      opened.catalogTag = etag;
      const from = buildCompetition(registrations).categories.find(row => row.id === parentId(category));
      const latest = from?.participants.find(person => person.id === athlete.id && String(person.team) === String(athlete.team));
      if (!latest) throw new Error('Sportivul nu mai este înscris în această categorie.');
      opened.athlete = latest;
      name.value = latest.name;
      club.value = latest.club ?? '';
      dialog.querySelector('#adjustment-athlete').textContent = `${athleteDisplayName(latest.name)} · ${label(category)}`;
      if (!moving) {
        name.disabled = club.disabled = submit.disabled = false;
        name.focus();
        return;
      }
      const data = await readCatalog('registrations?withTotals=true');
      if (context !== opened || !dialog.open) return;
      const catalog = buildCompetition(data);
      const rows = categoriesWithGroups(catalog.categories, data.categoryGroups);
      const compatible = sortCategories(rows
        .filter(row => row.facets.format === 'individual' && (row.facets.family === 't') === (category.facets.family === 't')
          && (row.id === parentId(category) || !row.participants.some(person => person.id === athlete.id)))
        .flatMap(row => row.subgroups ?? [row]).filter(row => row.id !== category.id));
      for (const candidate of compatible) {
        opened.destinations.set(candidate.id, candidate);
      }
      destination.setCategories(compatible, 'Nu există o categorie destinație disponibilă pentru acest sportiv.');
      if (compatible.length) destination.focus();
    } catch (error) {
      if (context !== opened || !dialog.open) return;
      destination.setCategories([], 'Categoriile nu au putut fi încărcate. Redeschide fereastra pentru a reîncerca.');
      status.textContent = error.message;
    }
  };
}
