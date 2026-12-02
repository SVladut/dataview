import { buildCompetition, categoriesWithGroups } from './model.js?v=20';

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
    totals.bronze += Math.min(count - 2, 2) * perPlace;
  }

  totals.diplomas = totals.gold + totals.silver + totals.bronze;
  const recommended = Object.fromEntries(
    Object.entries(totals).map(([item, count]) => [item, Math.ceil(count * 105 / 100)]),
  );
  return { totals, recommended, awardedCategories };
}
