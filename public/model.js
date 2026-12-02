import { getCategoryFullName } from './category-names.js?v=10';

export function searchKey(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('ro').trim();
}

export function athleteDisplayName(value) {
  return String(value ?? '').toLocaleUpperCase('ro');
}

export const FAMILY_LABELS = { kata: 'Kata', kumite: 'Kumite', mm: 'Makiwara', t: 'Traseu', other: 'Alte probe' };

export function categoryFacets(category) {
  const code = category.id.toUpperCase();
  const title = searchKey(`${category.discipline ?? ''} ${category.name}`);
  const family = /KAT|KTEAM/.test(code) || title.includes('kata') ? 'kata'
    : /KU/.test(code) || title.includes('kumite') ? 'kumite'
      : /^[MF]MM\d+$/.test(code) ? 'mm' : /^[MF]T\d+$/.test(code) ? 't' : 'other';
  const gender = /^[MF](KAT|KTEAM|KU|MM|T)/.test(code) ? (code[0] === 'F' ? 'female' : 'male') : 'unknown';
  const format = category.kind === 'team' || code.includes('KTEAM') ? 'team' : 'individual';
  const division = code.includes('OPEN') ? 'open' : 'standard';
  const labels = [FAMILY_LABELS[family], gender === 'female' ? 'Feminin' : gender === 'male' ? 'Masculin' : '',
    format === 'team' ? 'Pe echipe' : 'Individual', division === 'open' ? 'Open' : 'Standard'].filter(Boolean);
  return { family, gender, format, division, labels };
}

function recordsById(records, label) {
  if (!Array.isArray(records)) throw new Error(`Lista ${label} lipsește.`);
  const result = new Map();
  for (const record of records) {
    if (!record || typeof record.id !== 'string' || !record.id.trim() || typeof record.name !== 'string' || !record.name.trim()) {
      throw new Error(`Înregistrare invalidă în ${label}.`);
    }
    if (result.has(record.id)) throw new Error(`Identificator duplicat în ${label}.`);
    result.set(record.id, record);
  }
  return result;
}

export function buildCompetition(data) {
  if (!data || typeof data !== 'object') throw new Error('Datele competiției lipsesc.');
  const athletes = recordsById(data.athletes, 'sportivi');
  const categories = recordsById(data.categories, 'categorii');
  if (!Array.isArray(data.registrations)) throw new Error('Lista înscrierilor lipsește.');
  if (data.updatedAt !== null && (typeof data.updatedAt !== 'string' || !Number.isFinite(Date.parse(data.updatedAt)))) {
    throw new Error('Data actualizării este invalidă.');
  }
  if (data.detailsPublished === false) {
    const count = value => {
      if (!Number.isSafeInteger(value) || value < 0) throw new Error('O statistică are o valoare invalidă.');
      return value;
    };
    if (athletes.size || data.registrations.length) throw new Error('Exportul statistic conține date nominale.');
    const collator = new Intl.Collator('ro', { numeric: true, sensitivity: 'base' });
    const rows = [...categories.values()].map(category => {
      const facets = categoryFacets(category);
      const fullName = getCategoryFullName(category.id) ?? category.name;
      const description = [category.discipline, category.ageGroup, category.gender, category.weight].filter(Boolean).join(' · ');
      const categorySearch = searchKey([category.name, fullName, description, ...facets.labels].join(' '));
      return { ...category, fullName, description, facets, categorySearch, athleteSearch: [], participants: [],
        athleteCount: count(category.athleteCount), registrationCount: count(category.registrationCount),
        teamCount: count(category.teamCount), detailsPublished: false,
        search: categorySearch,
      };
    }).sort((a, b) => collator.compare(a.name, b.name));
    const registrationCount = count(data.totals?.registrationCount);
    if (rows.reduce((sum, row) => sum + row.registrationCount, 0) !== registrationCount) {
      throw new Error('Totalul înscrierilor nu corespunde categoriilor.');
    }
    return { categories: rows, athleteCount: count(data.totals?.athleteCount), registrationCount,
      populatedCategoryCount: rows.filter(row => row.athleteCount > 0).length,
      updatedAt: data.updatedAt, detailsPublished: false,
    };
  }
  const members = new Map([...categories.keys()].map(id => [id, new Map()]));
  const registeredAthletes = new Set();
  for (const registration of data.registrations) {
    if (!registration || !athletes.has(registration.athleteId) || !categories.has(registration.categoryId)) {
      throw new Error('O înscriere face referire la un sportiv sau o categorie inexistentă.');
    }
    const entryKey = JSON.stringify([registration.athleteId, registration.team ?? null]);
    members.get(registration.categoryId).set(entryKey, { ...athletes.get(registration.athleteId), ...registration });
    registeredAthletes.add(registration.athleteId);
  }
  const collator = new Intl.Collator('ro', { numeric: true, sensitivity: 'base' });
  const rows = [...categories.values()].map(category => {
    const facets = categoryFacets(category);
    const fullName = getCategoryFullName(category.id) ?? category.name;
    const participants = [...members.get(category.id).values()].sort((a, b) => (a.team ?? 0) - (b.team ?? 0) || collator.compare(a.name, b.name));
    const description = [category.discipline, category.ageGroup, category.gender, category.weight].filter(Boolean).join(' · ');
    const categorySearch = searchKey([category.name, fullName, description, ...facets.labels].join(' '));
    const athleteSearch = participants.map(athlete => searchKey([athlete.name, athlete.club].join(' ')));
    return {
      ...category,
      fullName,
      description,
      facets, categorySearch, athleteSearch,
      participants,
      athleteCount: data.statisticsCategories?.[category.id]?.athleteCount ?? new Set(participants.map(athlete => athlete.id)).size,
      search: [categorySearch, ...athleteSearch].join(' '),
    };
  }).sort((a, b) => collator.compare(a.name, b.name));
  return {
    categories: rows,
    athleteCount: registeredAthletes.size,
    registrationCount: rows.reduce((sum, row) => sum + row.participants.length, 0),
    populatedCategoryCount: rows.filter(row => row.participants.length > 0).length,
    updatedAt: data.updatedAt,
    detailsPublished: true,
  };
}

export function categoriesWithGroups(categories, groups = []) {
  const byParent = new Map();
  for (const group of groups) {
    if (!byParent.has(group.parentCategoryId)) byParent.set(group.parentCategoryId, []);
    byParent.get(group.parentCategoryId).push(group);
  }
  const aliases = new Map();
  for (const { id, mergedInto } of categories) {
    if (mergedInto) aliases.set(mergedInto, [aliases.get(mergedInto), id].filter(Boolean).join(' '));
  }
  return categories.filter(category => !category.mergedInto).map(category => {
    const formerCodes = aliases.get(category.id);
    if (formerCodes) category = { ...category, categorySearch: `${category.categorySearch} ${searchKey(formerCodes)}`,
      search: `${category.search} ${searchKey(formerCodes)}` };
    const savedGroups = byParent.get(category.id);
    if (!savedGroups || category.detailsPublished === false) return category;
    const subgroups = savedGroups.map(group => subgroupCategory(category, group));
    const participants = subgroups.flatMap(group => group.participants);
    return { ...category, subgroups, participants, athleteCount: new Set(participants.map(person => person.id)).size };
  });
}

function subgroupCategory(parent, group) {
  const { categoryId: id, categoryName: fullName } = group;
  const entrants = group.slots.filter(Boolean);
  const individuals = parent.facets.format !== 'team';
  let participants;
  let teams;
  if (individuals) {
    const byId = new Map(parent.participants.map(person => [person.id, person]));
    participants = entrants.map(({ id: athleteId, name, club }) =>
      ({ ...byId.get(athleteId), id: athleteId, categoryId: id, name, club }));
  } else {
    const byTeam = new Map();
    for (const person of parent.participants) {
      const team = String(person.team);
      if (!byTeam.has(team)) byTeam.set(team, []);
      byTeam.get(team).push(person);
    }
    teams = entrants.map(entrant => {
      const roster = [...(byTeam.get(entrant.id) ?? [])];
      const members = entrant.members.map((name, index) => {
        const club = entrant.memberClubs?.[index] ?? entrant.club;
        const match = roster.findIndex(person => person.name === name && (person.club ?? '') === club);
        const [registered] = match === -1 ? [] : roster.splice(match, 1);
        return { ...registered, id: registered?.id ?? JSON.stringify([parent.id, entrant.id, name, club, index]),
          categoryId: id, team: entrant.id, name, club };
      });
      return { id: entrant.id, name: entrant.name, club: entrant.club, members };
    });
    participants = teams.flatMap(team => team.members);
  }
  const categorySearch = searchKey([id, fullName, parent.id, parent.categorySearch].join(' '));
  const athleteSearch = participants.map(athlete => searchKey([athlete.name, athlete.club].join(' ')));
  return { ...parent, id, name: id, fullName, parentCategoryId: parent.id, participants, teams,
    athleteCount: new Set(participants.map(athlete => athlete.id)).size,
    registrationCount: participants.length, teamCount: teams?.length ?? 0,
    categorySearch, athleteSearch, search: [categorySearch, ...athleteSearch].join(' ') };
}

export function filterCategories(categories, query, options = false) {
  const filters = typeof options === 'boolean' ? { populatedOnly: options } : options;
  const normalized = searchKey(query);
  const terms = normalized.split(/\s+/).filter(Boolean);
  const exactCategory = filters.scope === 'category' && categories.find(category => category.subgroups &&
    (searchKey(category.id) === normalized || category.subgroups.some(group => searchKey(group.id) === normalized)));
  const minimum = filters.minAthletes === '' || filters.minAthletes == null ? 0 : Number(filters.minAthletes);
  const maximum = filters.maxAthletes === '' || filters.maxAthletes == null ? Infinity : Number(filters.maxAthletes);
  const matchesSearch = category => {
    if (filters.scope === 'category') return terms.every(term => category.categorySearch.includes(term));
    if (filters.scope === 'athlete') return !terms.length || category.athleteSearch.some(value => terms.every(term => value.includes(term)));
    return terms.every(term => category.search.includes(term));
  };
  const matchesBracket = category => !filters.bracket || (filters.publishedBrackets
    && filters.publishedBrackets.has(category.id) === (filters.bracket === 'published'));
  const eligible = categories.filter(category => {
    if (exactCategory && category !== exactCategory) return false;
    const count = category.athleteCount;
    if (filters.populatedOnly && !count) return false;
    if (filters.family && category.facets.family !== filters.family) return false;
    if (filters.gender && category.facets.gender !== filters.gender) return false;
    if (filters.format && category.facets.format !== filters.format) return false;
    if (filters.division && category.facets.division !== filters.division) return false;
    if (filters.status === 'populated' && !count || filters.status === 'empty' && count || filters.status === 'single' && count !== 1 || filters.status === 'contested' && count < 2) return false;
    if (count < minimum || count > maximum || Number.isNaN(minimum) || Number.isNaN(maximum)) return false;
    return true;
  });
  return eligible.flatMap(category => {
    if (!category.subgroups) return matchesBracket(category) && matchesSearch(category) ? [category] : [];
    const exactGroup = exactCategory && category.subgroups.find(group => searchKey(group.id) === normalized);
    const subgroups = (exactGroup ? [exactGroup] : category.subgroups.filter(matchesSearch)).filter(matchesBracket);
    return subgroups.length ? [{ ...category, subgroups }] : [];
  });
}

export function sortCategories(categories, order = 'name-asc') {
  const collator = new Intl.Collator('ro', { numeric: true, sensitivity: 'base' });
  const compareName = (a, b) => collator.compare(a.name, b.name);
  return [...categories].sort((a, b) => order === 'count-desc' ? b.athleteCount - a.athleteCount || compareName(a, b)
    : order === 'count-asc' ? a.athleteCount - b.athleteCount || compareName(a, b)
      : order === 'name-desc' ? compareName(b, a) : compareName(a, b));
}

export function categoryTabCounts(categories, query, filters = {}) {
  const eligible = filterCategories(categories, query, { ...filters, gender: '' });
  return { all: eligible.length, female: eligible.filter(category => category.facets.gender === 'female').length,
    male: eligible.filter(category => category.facets.gender === 'male').length };
}
