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

export function filterCategories(categories, query, options = false) {
  const filters = typeof options === 'boolean' ? { populatedOnly: options } : options;
  const terms = searchKey(query).split(/\s+/).filter(Boolean);
  const minimum = filters.minAthletes === '' || filters.minAthletes == null ? 0 : Number(filters.minAthletes);
  const maximum = filters.maxAthletes === '' || filters.maxAthletes == null ? Infinity : Number(filters.maxAthletes);
  return categories.filter(category => {
    const count = category.athleteCount;
    if (filters.populatedOnly && !count) return false;
    if (filters.family && category.facets.family !== filters.family) return false;
    if (filters.gender && category.facets.gender !== filters.gender) return false;
    if (filters.format && category.facets.format !== filters.format) return false;
    if (filters.division && category.facets.division !== filters.division) return false;
    if (filters.status === 'populated' && !count || filters.status === 'empty' && count || filters.status === 'single' && count !== 1 || filters.status === 'contested' && count < 2) return false;
    if (count < minimum || count > maximum || Number.isNaN(minimum) || Number.isNaN(maximum)) return false;
    if (filters.scope === 'category') return terms.every(term => category.categorySearch.includes(term));
    if (filters.scope === 'athlete') return !terms.length || category.athleteSearch.some(value => terms.every(term => value.includes(term)));
    return terms.every(term => category.search.includes(term));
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
