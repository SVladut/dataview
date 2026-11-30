import { categoryFacets, searchKey } from './model.js?v=16';
import { getCategoryFullName } from './category-names.js?v=10';

const collator = new Intl.Collator('ro', { numeric: true, sensitivity: 'base' });
const compareNames = (a, b) => collator.compare(a.name, b.name);

export function formatClubStatistics({ athletes, categories, report }) {
  const names = new Map(athletes.map(athlete => [athlete.id, athlete.name]));
  const details = new Map(categories.map(category => [category.id, {
    ...category,
    fullName: getCategoryFullName(category.id) ?? category.name,
    facets: categoryFacets(category),
  }]));
  const clubs = report.clubs.map(club => ({
    ...club,
    athletes: club.athletes.map(({ id, categoryIds }) => {
      const name = names.get(id);
      const entries = categoryIds.map(categoryId => details.get(categoryId)).sort(compareNames);
      return { id, name, categories: entries, registrationCount: categoryIds.length,
        search: searchKey([name, ...entries.flatMap(category => [category.name, category.fullName, ...category.facets.labels])].join(' ')) };
    }).sort(compareNames),
  }));
  return { ...report, clubs, ...report.totals };
}

export function filterClubs(clubs, query, order = 'athletes-desc') {
  const terms = searchKey(query).split(/\s+/).filter(Boolean);
  return clubs.filter(club => terms.every(term => searchKey(club.name).includes(term)) || club.athletes.some(athlete => terms.every(term => searchKey(`${club.name} ${athlete.search}`).includes(term)))).sort((a, b) => {
    const name = collator.compare(a.name, b.name);
    if (order === 'name') return name;
    if (order === 'amount-desc') return (b.payment?.totalMinor ?? -Infinity) - (a.payment?.totalMinor ?? -Infinity) || name;
    if (order === 'entries-desc') return b.registrationCount - a.registrationCount || name;
    return b.athleteCount - a.athleteCount || name;
  });
}
