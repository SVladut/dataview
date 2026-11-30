import { buildCompetition, searchKey } from './model.js?v=16';

export function buildClubStatistics(data) {
  const competition = buildCompetition(data);
  const collator = new Intl.Collator('ro', { numeric: true, sensitivity: 'base' });
  const key = name => searchKey(name).replace(/\s+/g, ' ');
  const categories = new Map(competition.categories.map(category => [category.id, category]));
  const athletes = new Map(data.athletes.map(athlete => [athlete.id, { ...athlete, categoryIds: new Set() }]));
  for (const entry of data.registrations) athletes.get(entry.athleteId).categoryIds.add(entry.categoryId);
  const clubs = new Map();
  const ensureClub = name => {
    const id = key(name);
    if (!clubs.has(id)) clubs.set(id, { id, name: name?.trim() || 'Club neprecizat', athletes: [], registrationCount: 0, payment: null });
    return clubs.get(id);
  };
  for (const athlete of athletes.values()) {
    if (!athlete.categoryIds.size) continue;
    const club = ensureClub(athlete.club);
    const entries = [...athlete.categoryIds].map(id => categories.get(id)).sort((a, b) => collator.compare(a.name, b.name));
    club.athletes.push({ ...athlete, categories: entries, registrationCount: entries.length,
      search: searchKey([athlete.name, ...entries.flatMap(category => [category.name, category.fullName, ...category.facets.labels])].join(' ')) });
    club.registrationCount += entries.length;
  }
  const billing = data.billing;
  if (billing) {
    if (billing.source !== 'database' || typeof billing.currency !== 'string' || !/^[A-Z]{3}$/.test(billing.currency) || !Array.isArray(billing.clubs)) throw new Error('Datele de plată sunt invalide.');
    for (const row of billing.clubs) {
      if (typeof row.name !== 'string' || ![row.individualMinor, row.teamMinor, row.totalMinor].every(Number.isSafeInteger) || row.individualMinor + row.teamMinor !== row.totalMinor) throw new Error('Totalul de plată al unui club este invalid.');
      const club = ensureClub(row.name);
      if (club.payment) throw new Error('Un club are totaluri de plată duplicate.');
      club.payment = { individualMinor: row.individualMinor, teamMinor: row.teamMinor, totalMinor: row.totalMinor };
    }
  }
  const rows = [...clubs.values()].map(club => ({ ...club,
    athletes: club.athletes.sort((a, b) => collator.compare(a.name, b.name)),
    athleteCount: club.athletes.length,
    search: searchKey([club.name, ...club.athletes.map(athlete => athlete.search)].join(' ')),
  })).sort((a, b) => collator.compare(a.name, b.name));
  return { clubs: rows, currency: billing?.currency ?? 'RON', billingAvailable: Boolean(billing),
    athleteCount: competition.athleteCount, registrationCount: competition.registrationCount,
    totalMinor: rows.reduce((sum, club) => sum + (club.payment?.totalMinor ?? 0), 0),
    unpricedClubCount: rows.filter(club => !club.payment).length,
  };
}

export function filterClubs(clubs, query, order = 'athletes-desc') {
  const terms = searchKey(query).split(/\s+/).filter(Boolean);
  const collator = new Intl.Collator('ro', { numeric: true, sensitivity: 'base' });
  return clubs.filter(club => terms.every(term => searchKey(club.name).includes(term)) || club.athletes.some(athlete => terms.every(term => searchKey(`${club.name} ${athlete.search}`).includes(term)))).sort((a, b) => {
    const name = collator.compare(a.name, b.name);
    if (order === 'name') return name;
    if (order === 'amount-desc') return (b.payment?.totalMinor ?? -Infinity) - (a.payment?.totalMinor ?? -Infinity) || name;
    if (order === 'entries-desc') return b.registrationCount - a.registrationCount || name;
    return b.athleteCount - a.athleteCount || name;
  });
}
