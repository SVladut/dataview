import { getCategoryAgeGroup } from './category-names.js?v=11';
import { buildCompetition, categoriesWithGroups, searchKey } from './model.js?v=20';

const collator = new Intl.Collator('ro', { numeric: true, sensitivity: 'base' });
export const filterKey = value => searchKey(value).replace(/[–—−]/g, '-').replace(/\s+/g, ' ');
const matchesWords = (value, query) => query.split(' ').every(word => value.includes(word));

export function matchesPerson(person, filters) {
  return (!filters.club || (person.clubs ?? [person.club]).some(club => filters.club === filterKey(club)))
    && matchesWords(filterKey(person.name), filters.athlete);
}

function ageGroup(category) {
  return getCategoryAgeGroup(category.id) ?? (category.ageGroup || '').trim();
}

export function entrantPeople(entrant) {
  if (!entrant.members?.length) return [entrant];
  return entrant.members.map((name, index) => {
    const club = entrant.memberClubs?.[index];
    const clubs = club == null ? (entrant.club ?? '').split(' · ') : [club];
    return { id: `${entrant.id}-${index}`, name, club: clubs[0], clubs };
  });
}

export function publicCategories(catalog, draws) {
  const official = new Map(draws.map(draw => [draw.categoryId, draw]));
  const groups = new Map();
  for (const draw of draws) {
    if (!draw.parentCategoryId) continue;
    if (!groups.has(draw.parentCategoryId)) groups.set(draw.parentCategoryId, []);
    groups.get(draw.parentCategoryId).push(draw);
  }
  const byId = new Map(buildCompetition(catalog).categories.map(category => [category.id, category]));
  const former = new Map();
  for (const category of byId.values()) {
    if (!category.mergedInto) continue;
    if (!former.has(category.mergedInto)) former.set(category.mergedInto, []);
    former.get(category.mergedInto).push(category.id);
  }

  const current = categoriesWithGroups([...byId.values()], catalog.categoryGroups);
  return current.flatMap(parent => {
    const subgroups = new Map((parent.subgroups ?? []).map(group => [group.id, group]));
    // The catalog contains the rosters; the draw list also exposes officially published group IDs.
    const rows = groups.has(parent.id) ? groups.get(parent.id).map(draw =>
      subgroups.get(draw.categoryId) ?? { ...parent, id: draw.categoryId, parentCategoryId: parent.id,
        fullName: draw.categoryName || draw.categoryId, participants: [], athleteCount: null })
      : [parent];
    return rows.map(row => {
      const saved = official.get(row.id);
      const course = row.facets.family === 't';
      const aliases = former.get(parent.id) ?? [];
      const name = saved?.categoryName || row.fullName;
      const people = Array.isArray(saved?.slots) ? saved.slots.filter(Boolean).flatMap(entrantPeople) : row.participants;
      return { id: row.id, name, parentId: row.parentCategoryId, gender: parent.facets.gender,
        ageGroup: ageGroup(parent), course, published: Boolean(saved) && !course,
        people, athleteCount: Array.isArray(saved?.slots) ? people.length : row.athleteCount,
        categoryKey: filterKey([row.id, parent.id, ...aliases, name, parent.fullName, row.description].join(' ')),
        sharedIds: [row.id, parent.id, ...aliases],
      };
    });
  }).sort((a, b) => Number(b.published) - Number(a.published) || collator.compare(a.id, b.id));
}

export function filterPublicCategories(categories, filters) {
  return categories.filter(category => (!filters.published || category.published)
    && (!filters.sex || category.gender === filters.sex)
    && (!filters.age || category.ageGroup === filters.age)
    && matchesWords(category.categoryKey, filters.category)
    && (!(filters.club || filters.athlete) || category.people.some(person => matchesPerson(person, filters))));
}

export function filterOptions(categories) {
  const clubNames = new Map();
  const ages = new Set();
  for (const category of categories) {
    if (category.ageGroup) ages.add(category.ageGroup);
    for (const person of category.people) {
      for (const club of person.clubs ?? [person.club]) {
        const key = filterKey(club);
        if (key && !clubNames.has(key)) clubNames.set(key, club.trim());
      }
    }
  }
  const firstAge = age => Number(age.match(/\d+/)?.[0] ?? 100);
  return {
    clubs: [...clubNames].sort((a, b) => collator.compare(a[1], b[1])),
    ages: [...ages].sort((a, b) => firstAge(a) - firstAge(b) || collator.compare(b, a)),
  };
}
