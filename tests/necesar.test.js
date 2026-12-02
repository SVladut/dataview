import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAwards } from '../public/necesar-model.js';

function catalog(categories, registrations = []) {
  const athletes = [...new Set(registrations.map(row => row.athleteId))].map(id => ({ id, name: id }));
  return { updatedAt: null, categories: categories.map(category => ({ name: category.id, ...category })), athletes, registrations };
}

function entries(categoryId, count, team = false) {
  return Array.from({ length: count * (team ? 3 : 1) }, (_, index) => ({
    categoryId, athleteId: `${categoryId}-${index + 1}`,
    ...(team ? { team: 1 + Math.floor(index / 3) } : {}),
  }));
}

test('awards only populated podiums from two entrants and allocates three medals per team place', () => {
  for (const [count, expected] of [[0, [0, 0, 0]], [1, [0, 0, 0]], [2, [1, 1, 0]],
    [3, [1, 1, 1]], [4, [1, 1, 2]], [8, [1, 1, 2]]]) {
    for (const team of [false, true]) {
      const id = team ? 'FKTEAM3' : 'FKAT3';
      const { totals } = calculateAwards(catalog([{ id }], entries(id, count, team)));
      const [gold, silver, bronze] = expected.map(value => value * (team ? 3 : 1));
      assert.deepEqual(totals, { gold, silver, bronze, diplomas: gold + silver + bronze }, `${id} / ${count}`);
    }
  }
});

test('counts merged destinations and published subgroups once, including splits by team', () => {
  const data = catalog(
    [{ id: 'FKAT3', mergedInto: 'FKAT4' }, { id: 'FKAT4' }, { id: 'FKAT5' }, { id: 'FKTEAM3' }],
    [...entries('FKAT3', 4), ...entries('FKAT4', 2), ...entries('FKAT5', 8), ...entries('FKTEAM3', 5)],
  );
  data.categoryGroups = [
    { parentCategoryId: 'FKAT5', categoryId: 'FKAT5A', categoryName: 'Grupa A',
      slots: [...data.athletes.filter(person => /^FKAT5-[1-3]$/.test(person.id)), null] },
    { parentCategoryId: 'FKAT5', categoryId: 'FKAT5B', categoryName: 'Grupa B',
      slots: data.athletes.filter(person => /^FKAT5-[4-8]$/.test(person.id)) },
    ...[[1, 2], [3, 4, 5]].map((ids, index) => ({
      parentCategoryId: 'FKTEAM3', categoryId: `FKTEAM3${index ? 'B' : 'A'}`, categoryName: `Echipe ${index + 1}`,
      slots: ids.map(id => ({ id: String(id), name: `Echipa ${id}`, club: 'Club test', members: ['Ana', 'Mara', 'Ioana'] })),
    })),
  ];
  assert.deepEqual(calculateAwards(data), {
    totals: { gold: 9, silver: 9, bronze: 6, diplomas: 24 },
    recommended: { gold: 10, silver: 10, bronze: 7, diplomas: 26 },
    awardedCategories: 5,
  });
});

test('uses server totals when present and rounds the reserve separately for each item', () => {
  const categories = Array.from({ length: 20 }, (_, index) => ({ id: `FKAT${index + 1}` }));
  const data = catalog([...categories, { id: 'FKTEAM3' }]);
  data.statisticsCategories = Object.fromEntries(categories.map(({ id }) => [id, { athleteCount: 2 }]));
  data.statisticsCategories.FKTEAM3 = { athleteCount: 12, teamCount: 2 };
  assert.deepEqual(calculateAwards(data), {
    totals: { gold: 23, silver: 23, bronze: 0, diplomas: 46 },
    recommended: { gold: 25, silver: 25, bronze: 0, diplomas: 49 },
    awardedCategories: 21,
  });
  delete data.statisticsCategories.FKTEAM3;
  assert.equal(calculateAwards(data).recommended.gold, 21);
});
