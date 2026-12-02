import test from 'node:test';
import assert from 'node:assert/strict';
import { filterKey, filterOptions, filterPublicCategories, publicCategories } from '../public/public-brackets-model.js';
import { calculateAwards } from '../public/necesar-model.js';

const catalog = {
  updatedAt: null,
  athletes: [{ id: 'a', name: 'Ana Țară', club: 'Club Brașov' }, { id: 'b', name: 'Ioana Șerban', club: 'Club Sibiu' }],
  categories: ['FKAT3', 'FKAT4', 'MKTEAM1', 'FT6'].map(id => ({
    id, name: id, ...(id === 'FKAT4' ? { mergedInto: 'FKAT3' } : {}),
  })),
  registrations: [{ athleteId: 'a', categoryId: 'FKAT3' }, { athleteId: 'b', categoryId: 'FT6' }],
};
const defaults = { category: '', athlete: '', club: '', age: '', sex: '', published: false };
const ids = rows => rows.map(row => row.id);

test('finds published team members and combines club, name, age, sex and category on the same roster', () => {
  const slots = [{ id: '1', name: 'Echipa 1', club: 'Club Brașov · Club Sibiu',
    members: ['Ana Țară', 'Ioana Șerban'], memberClubs: ['Club Brașov', 'Club Sibiu'] }, null];
  const rows = publicCategories(catalog, [{ categoryId: 'MKTEAM1', categoryName: 'Kata echipe', slots }]);
  const query = { ...defaults, category: filterKey('Kata 6-7'), athlete: filterKey('tara ana'),
    club: filterKey('Club Brasov'), age: '6–7 ani', sex: 'male', published: true };
  assert.deepEqual(ids(filterPublicCategories(rows, query)), ['MKTEAM1']);
  assert.deepEqual(ids(filterPublicCategories(rows, { ...query, club: 'club sibiu' })), []);
  assert.deepEqual(ids(filterPublicCategories(rows, { ...query, sex: 'female' })), []);
  assert.deepEqual(filterOptions(rows).clubs, [['club brasov', 'Club Brașov'], ['club sibiu', 'Club Sibiu']]);
});

test('replaces split parents, keeps old merge codes shareable and filters on the actual published roster', () => {
  const rows = publicCategories(catalog, [{ categoryId: 'FKAT3A', parentCategoryId: 'FKAT3', categoryName: 'Grupa A',
    slots: [{ id: 'b', name: 'Ioana Șerban', club: 'Club Sibiu' }, null] }]);
  assert.deepEqual(ids(rows), ['FKAT3A', 'FT6', 'MKTEAM1']);
  const [group] = rows;
  assert.deepEqual(group.sharedIds, ['FKAT3A', 'FKAT3', 'FKAT4']);
  assert.equal(group.ageGroup, '6–7 ani');
  assert.deepEqual(ids(filterPublicCategories(rows, { ...defaults, category: 'fkat4', athlete: 'ioana' })), ['FKAT3A']);
  assert.deepEqual(ids(filterPublicCategories(rows, { ...defaults, category: 'fkat3', athlete: 'tara' })), []);
  assert.equal(rows.find(row => row.id === 'FT6').course, true);
});

test('exposes timed subgroups as courses and budgets awards for each independent roster', () => {
  const athletes = Array.from({ length: 4 }, (_, index) => ({ id: String(index), name: `Sportiv ${index}` }));
  const children = ['FT6A', 'FT6B'].map((categoryId, index) => ({
    categoryId, parentCategoryId: 'FT6', categoryName: `Traseu · Grupa ${index + 1}`, slots: athletes.slice(index * 2, index * 2 + 2),
  }));
  const data = { updatedAt: null, athletes, categories: [{ id: 'FT6', name: 'FT6' }],
    registrations: athletes.map(person => ({ athleteId: person.id, categoryId: 'FT6' })), categoryGroups: children };
  const categories = publicCategories(data, children);
  assert.deepEqual(ids(categories), ['FT6A', 'FT6B']);
  assert.ok(categories.every(category => category.course && category.sharedIds.includes('FT6')));
  assert.deepEqual(calculateAwards(data).totals, { gold: 2, silver: 2, bronze: 0, diplomas: 4 });
});
