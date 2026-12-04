import { buildCompetition, categoriesWithGroups } from './model.js?v=20';
import { getCategoryAgeGroup } from './category-names.js?v=10';

function bronzeLimit(category) {
  const ageGroup = getCategoryAgeGroup(category.parentCategoryId ?? category.id) ?? category.ageGroup;
  const ageRange = /^(?:(sub)\s+|\d+\s*[–-]\s*)?(\d+)\s+ani$/i.exec(ageGroup?.trim() ?? '');
  if (!ageRange) return 2;
  const upperAge = Number(ageRange[2]) - (ageRange[1] ? 1 : 0);
  return upperAge <= 12 ? 3 : 2;
}

export function calculateAwards(data) {
  const { categories } = buildCompetition(data);
  const active = categoriesWithGroups(categories, data.categoryGroups);
  const totals = { gold: 0, silver: 0, bronze: 0, diplomas: 0 };
  let awardedCategories = 0;

  for (const category of active.flatMap(category => category.subgroups ?? [category])) {
    const team = category.facets.format === 'team';
    const count = team
      ? category.teamCount ?? data.statisticsCategories?.[category.id]?.teamCount
        ?? new Set(category.participants.filter(person => person.team != null).map(person => String(person.team))).size
      : category.athleteCount;
    if (count < 2) continue;

    const perPlace = team ? 3 : 1;
    awardedCategories++;
    totals.gold += perPlace;
    totals.silver += perPlace;
    totals.bronze += Math.min(count - 2, bronzeLimit(category)) * perPlace;
  }

  totals.diplomas = totals.gold + totals.silver + totals.bronze;
  const recommended = Object.fromEntries(
    Object.entries(totals).map(([item, count]) => [item, Math.ceil(count * 105 / 100)]),
  );
  return { totals, recommended, awardedCategories };
}
