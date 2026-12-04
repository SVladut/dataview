import { buildCompetition } from './model.js?v=21';
import { groupTeams } from './team-names.js?v=1';
import { bracketEntrants } from './bracket-model.js?v=21';
import { operatorRequest, readCatalogWithVersion, readCategoryState } from './competition-api.js?v=8';
import { channelName, newDraw, notifyMatch } from './score-session.js?v=22';

export function rosterWithAthlete(entrants, athlete, course = false) {
  if (athlete.team == null) {
    if (entrants.some(person => person.id === athlete.id)) throw new Error('Sportivul este deja în această categorie sau grupă.');
    const person = { id: athlete.id, name: athlete.name, club: athlete.club ?? '' };
    if (!course) person.members = [];
    return [...entrants, person];
  }
  const id = String(athlete.team);
  const original = entrants.find(person => person.id === id);
  const club = athlete.club ?? '';
  const team = original ?? { id, name: `${club || 'Club neprecizat'} ${id}`, club, members: [], memberClubs: [] };
  if (team.members.length >= 10) throw new Error('Echipa are deja numărul maxim de membri.');
  const updated = { ...team, members: [...team.members, athlete.name],
    memberClubs: [...team.members.map((_, i) => team.memberClubs?.[i] ?? team.club), club] };
  return original ? entrants.map(person => person === original ? updated : person) : [...entrants, updated];
}

export function setupAthleteAddition(onChange) {
  const dialog = document.querySelector('#athlete-addition');
  const form = dialog.querySelector('form');
  const existing = dialog.querySelector('#addition-existing');
  const name = dialog.querySelector('#addition-name');
  const club = dialog.querySelector('#addition-club');
  const team = dialog.querySelector('#addition-team');
  const submit = form.querySelector('[type=submit]');
  const close = dialog.querySelector('#addition-close');
  const status = dialog.querySelector('#addition-status');
  let context;
  let busy = false;

  existing.addEventListener('change', () => {
    const athlete = context.people.get(existing.value);
    name.value = athlete?.name ?? '';
    club.value = athlete?.club ?? '';
    name.readOnly = club.readOnly = Boolean(athlete);
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || submit.disabled) return;
    const opened = context;
    const athleteId = existing.value || opened.newId;
    const teamId = opened.category.facets.format === 'team' ? team.value : null;
    if (opened.parent.participants.some(person => person.id === athleteId && String(person.team ?? '') === String(teamId ?? ''))
      && !opened.category.parentCategoryId) {
      status.textContent = 'Sportivul este deja înscris în această categorie și echipă.';
      return;
    }
    if (!window.confirm(`Adaugi pe ${name.value.trim().toLocaleUpperCase('ro')} în ${opened.category.id}?\n\nDacă tragerea este publicată, se reface automat pentru noua componență.`)) return;
    busy = submit.disabled = close.disabled = existing.disabled = name.disabled = club.disabled = team.disabled = true;
    status.textContent = '';
    let saved = false;
    try {
      const categoryId = opened.category.parentCategoryId ?? opened.category.id;
      const groupId = opened.category.parentCategoryId ? opened.category.id : null;
      const [base, group] = await Promise.all([readCategoryState(categoryId), groupId ? readCategoryState(groupId) : null]);
      const entry = opened.parent.participants.find(person => person.id === athleteId && String(person.team ?? '') === String(teamId ?? ''));
      const athlete = { id: athleteId, name: entry?.name ?? name.value.trim(), club: entry?.club ?? club.value.trim(), team: teamId };
      const draw = (group ?? base).document.draw;
      let destinationDraw = null;
      if (draw) {
        const entrants = group ? draw.state.slots.filter(Boolean) : bracketEntrants(opened.parent);
        destinationDraw = newDraw({ id: opened.category.id, fullName: draw.categoryName }, rosterWithAthlete(entrants, athlete));
      }
      await operatorRequest('athletes/add', { method: 'POST', body: JSON.stringify({
        destination: { categoryId, revision: base.revision, groupId, groupRevision: group?.revision },
        athleteId, teamId, name: athlete.name, club: athlete.club, catalogTag: opened.catalogTag, destinationDraw,
      }) }, { reauthenticate: true });
      saved = true;
      await onChange();
      if (typeof BroadcastChannel === 'function') {
        const channel = new BroadcastChannel(channelName); notifyMatch(channel); channel.close();
      }
      status.textContent = `${athlete.name.toLocaleUpperCase('ro')} a fost adăugat în ${opened.category.id}.${draw ? ' Tragerea a fost refăcută automat.' : ''}`;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = close.disabled = false;
      if (!saved) existing.disabled = name.disabled = club.disabled = team.disabled = submit.disabled = false;
    }
  });

  return async category => {
    const opened = { category, newId: `manual-${crypto.randomUUID()}`, people: new Map() };
    context = opened;
    form.reset();
    name.readOnly = club.readOnly = false;
    status.textContent = '';
    dialog.querySelector('#addition-category').textContent = `${category.id} · ${category.fullName}`;
    dialog.querySelector('#addition-team-field').hidden = category.facets.format !== 'team';
    existing.replaceChildren(new Option('Sportiv nou — completează mai jos', ''));
    busy = false;
    existing.disabled = name.disabled = club.disabled = team.disabled = submit.disabled = true;
    close.disabled = false;
    dialog.showModal();
    try {
      const { data, etag } = await readCatalogWithVersion();
      if (context !== opened || !dialog.open) return;
      opened.catalogTag = etag;
      opened.parent = buildCompetition(data).categories.find(row => row.id === (category.parentCategoryId ?? category.id));
      if (!opened.parent) throw new Error('Categoria nu mai este disponibilă. Reîncarcă pagina.');
      const sorted = [...data.athletes].sort((a, b) => a.name.localeCompare(b.name, 'ro'));
      for (const person of sorted) {
        opened.people.set(person.id, person);
        existing.add(new Option(`${person.name.toLocaleUpperCase('ro')} · ${person.club ?? ''}`, person.id));
      }
      const teams = groupTeams(category.parentCategoryId ? category.participants : opened.parent.participants);
      const numericIds = opened.parent.participants.map(person => Number(person.team)).filter(Number.isSafeInteger);
      const nextId = String(Math.max(0, ...numericIds) + 1);
      team.replaceChildren(...teams.filter(row => row.id != null).map(row => new Option(row.name, row.id)), new Option('Echipă nouă', nextId));
      existing.disabled = name.disabled = club.disabled = team.disabled = submit.disabled = false;
      name.focus();
    } catch (error) {
      if (context === opened && dialog.open) status.textContent = error.message;
    }
  };
}
