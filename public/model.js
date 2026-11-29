export function searchKey(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('ro').trim();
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
      const description = [category.discipline, category.ageGroup, category.gender, category.weight].filter(Boolean).join(' · ');
      return { ...category, description, participants: [],
        athleteCount: count(category.athleteCount), registrationCount: count(category.registrationCount),
        teamCount: count(category.teamCount), detailsPublished: false,
        search: searchKey([category.name, description].join(' ')),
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
    const participants = [...members.get(category.id).values()].sort((a, b) => (a.team ?? 0) - (b.team ?? 0) || collator.compare(a.name, b.name));
    const description = [category.discipline, category.ageGroup, category.gender, category.weight].filter(Boolean).join(' · ');
    return {
      ...category,
      description,
      participants,
      athleteCount: new Set(participants.map(athlete => athlete.id)).size,
      search: searchKey([category.name, description, ...participants.flatMap(athlete => [athlete.name, athlete.club])].join(' ')),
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

export function filterCategories(categories, query, populatedOnly) {
  const terms = searchKey(query).split(/\s+/).filter(Boolean);
  return categories.filter(category => (!populatedOnly || category.athleteCount > 0) && terms.every(term => category.search.includes(term)));
}
