import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCompetition, categoriesWithGroups, categoryFacets, categoryTabCounts, filterCategories, sortCategories } from '../public/model.js';

function fixture() {
  return {
    updatedAt: '2026-11-29T10:00:00Z',
    athletes: [
      { id: '1', name: 'Ștefan Pop', club: 'Club Brașov' },
      { id: '2', name: 'Ana Stan', club: 'Club București' },
      { id: '3', name: 'Sportiv fără înscriere', club: '' },
    ],
    categories: [
      { id: 'a', name: 'Kata 10 ani' },
      { id: 'b', name: 'Kumite 10 ani' },
      { id: 'c', name: 'Kata 8 ani' },
    ],
    registrations: [
      { athleteId: '1', categoryId: 'a' },
      { athleteId: '1', categoryId: 'b' },
      { athleteId: '2', categoryId: 'a' },
      { athleteId: '2', categoryId: 'a' },
    ],
  };
}

test('counts unique registered athletes across categories and ignores duplicate entries', () => {
  const result = buildCompetition(fixture());
  assert.equal(result.athleteCount, 2);
  assert.equal(result.populatedCategoryCount, 2);
  assert.equal(result.registrationCount, 3);
  assert.equal(result.categories.length, 3);
  assert.equal(result.categories.find(category => category.id === 'a').participants.length, 2);
  assert.equal(result.categories.find(category => category.id === 'c').participants.length, 0);
});

test('searches categories, names and clubs without diacritics and combines filters', () => {
  const { categories } = buildCompetition(fixture());
  assert.equal(filterCategories(categories, 'stefan brasov', false).length, 2);
  assert.equal(filterCategories(categories, 'bucuresti', false).length, 1);
  assert.equal(filterCategories(categories, '', true).length, 2);
  assert.equal(filterCategories(categories, '8 ani', true).length, 0);
});

test('the category list nests saved subgroups and searches their codes and athletes', () => {
  const data = fixture();
  data.categories.push({ id: 'FKAT1', name: 'FKAT1' }, { id: 'FKAT10', name: 'FKAT10' });
  data.registrations.push({ athleteId: '1', categoryId: 'FKAT1', age: 9 }, { athleteId: '3', categoryId: 'FKAT1' });
  const catalog = buildCompetition(data);
  const groups = [
    { categoryId: 'FKAT1A', parentCategoryId: 'FKAT1', categoryName: 'Kata · Grupa A', slots: [null, data.athletes[0]] },
    { categoryId: 'FKAT1B', parentCategoryId: 'FKAT1', categoryName: 'Kata · Grupa B', slots: [data.athletes[1], null] },
  ];
  const categories = categoriesWithGroups(catalog.categories, groups);
  assert.equal(categories.length, catalog.categories.length);
  assert.ok(!categories.some(category => category.id === 'FKAT1A' || category.id === 'FKAT1B'));
  const selected = filterCategories(categories, 'fkat1', { scope: 'category' });
  assert.deepEqual(selected.map(category => category.id), ['FKAT1']);
  const [parent] = selected;
  assert.equal(parent.athleteCount, 2);
  assert.deepEqual(parent.subgroups.map(group => [group.id, group.athleteCount]), [['FKAT1A', 1], ['FKAT1B', 1]]);
  assert.deepEqual(parent.subgroups[0].participants.map(person => [person.name, person.age]), [['Ștefan Pop', 9]]);
  assert.deepEqual(parent.subgroups[1].participants.map(person => person.name), ['Ana Stan']);
  const [byAthlete] = filterCategories(selected, 'ana', { scope: 'athlete' });
  assert.deepEqual(byAthlete.subgroups.map(group => group.id), ['FKAT1B']);
  const [byCode] = filterCategories(categories, 'FKAT1B', { scope: 'category' });
  assert.equal(byCode.id, 'FKAT1');
  assert.deepEqual(byCode.subgroups.map(group => group.id), ['FKAT1B']);
  assert.ok(catalog.categories.some(category => category.id === 'FKAT1'));
});

test('a team subgroup uses the saved team names and members after the source registrations change', () => {
  const data = fixture();
  data.categories.push({ id: 'MKTEAM1', name: 'MKTEAM1', kind: 'team' });
  data.registrations.push({ athleteId: '1', categoryId: 'MKTEAM1', team: 12, rank: '8 KYU' });
  const groups = [{ categoryId: 'MKTEAM1A', parentCategoryId: 'MKTEAM1', categoryName: 'Kata echipe · Grupa A', slots: [
    null, { id: '12', name: 'Club Brașov 2', club: 'Club Brașov', members: ['Ștefan Pop', 'Fost membru'],
      memberClubs: ['Club Brașov', 'Club Brașov'] },
  ] }];
  const teamCategory = categoriesWithGroups(buildCompetition(data).categories, groups).find(category => category.id === 'MKTEAM1');
  const [teamGroup] = teamCategory.subgroups;
  assert.equal(teamGroup.teams[0].name, 'Club Brașov 2');
  assert.equal(teamGroup.athleteCount, 2);
  assert.deepEqual(teamGroup.participants.map(person => [person.name, person.rank]), [['Ștefan Pop', '8 KYU'], ['Fost membru', undefined]]);
});

test('filters by published bracket using each subgroup and preserves the other filters', () => {
  const data = fixture();
  data.categories.push({ id: 'FKAT1', name: 'FKAT1' }, { id: 'FT1', name: 'FT1' });
  const categories = categoriesWithGroups(buildCompetition(data).categories, [
    { categoryId: 'FKAT1A', parentCategoryId: 'FKAT1', categoryName: 'Kata A', slots: [data.athletes[0]] },
    { categoryId: 'FKAT1B', parentCategoryId: 'FKAT1', categoryName: 'Kata B', slots: [data.athletes[1]] },
    { categoryId: 'FT1A', parentCategoryId: 'FT1', categoryName: 'Traseu A', slots: [data.athletes[0]] },
  ]);
  const publishedBrackets = new Set(['a', 'FKAT1B']);
  const published = { bracket: 'published', publishedBrackets };
  const unpublished = { bracket: 'unpublished', publishedBrackets };
  assert.deepEqual(filterCategories(categories, '', published).map(category => category.id), ['FKAT1', 'a']);
  const [withBracket] = filterCategories(categories, '', { ...published, gender: 'female', populatedOnly: true });
  assert.deepEqual(withBracket.subgroups.map(group => group.id), ['FKAT1B']);
  const withoutBracket = filterCategories(categories, '', { ...unpublished, gender: 'female' });
  assert.deepEqual(withoutBracket.flatMap(category => category.subgroups.map(group => group.id)), ['FKAT1A', 'FT1A']);
  assert.deepEqual(filterCategories(categories, 'FKAT1A', { ...published, scope: 'category' }), []);
  assert.deepEqual(filterCategories(categories, '', { bracket: 'unpublished' }), []);
});

test('keeps separate athletes sharing a name and sorts category numbers naturally', () => {
  const data = fixture();
  data.athletes[1].name = data.athletes[0].name;
  const result = buildCompetition(data);
  assert.equal(result.athleteCount, 2);
  assert.deepEqual(result.categories.map(category => category.name), ['Kata 8 ani', 'Kata 10 ani', 'Kumite 10 ani']);
});

test('rejects dangling references and duplicate IDs instead of silently showing wrong totals', () => {
  const data = fixture();
  data.registrations.push({ athleteId: 'missing', categoryId: 'a' });
  assert.throws(() => buildCompetition(data), /inexistent/);
  const duplicate = fixture();
  duplicate.athletes.push(duplicate.athletes[0]);
  assert.throws(() => buildCompetition(duplicate), /duplicat/);
});

test('accepts empty initial data but rejects an invalid export date', () => {
  const empty = { athletes: [], categories: [], registrations: [], updatedAt: null };
  assert.equal(buildCompetition(empty).athleteCount, 0);
  assert.throws(() => buildCompetition({ ...empty, updatedAt: 'invalid' }), /invalid/);
});

test('includes team members and their registration details without counting athletes twice', () => {
  const data = fixture();
  data.categories[1].kind = 'team';
  data.registrations.push({ athleteId: '2', categoryId: 'b', team: 1, age: 10, rank: '8 kyu', gender: 'F' });
  const result = buildCompetition(data);
  const team = result.categories.find(category => category.id === 'b');
  assert.equal(result.athleteCount, 2);
  assert.equal(team.athleteCount, 2);
  assert.equal(team.participants.find(athlete => athlete.id === '2').rank, '8 kyu');
});

test('renders aggregate exports without requiring nominal athlete records', () => {
  const data = { updatedAt: '2026-11-29T10:00:00Z', detailsPublished: false,
    athletes: [], registrations: [], totals: { athleteCount: 2, registrationCount: 3 },
    categories: [
      { id: 'a', name: 'Kata 1', athleteCount: 2, registrationCount: 2, teamCount: 0 },
      { id: 'b', name: 'Kata 2', athleteCount: 0, registrationCount: 0, teamCount: 0 },
      { id: 'c', name: 'Kumite 1', athleteCount: 1, registrationCount: 1, teamCount: 0 },
    ] };
  const result = buildCompetition(data);
  assert.equal(result.athleteCount, 2);
  assert.equal(result.registrationCount, 3);
  assert.equal(result.populatedCategoryCount, 2);
  assert.equal(filterCategories(result.categories, '', true).length, 2);
  assert.equal(result.categories[0].participants.length, 0);
  assert.equal(result.detailsPublished, false);
  assert.throws(() => buildCompetition({ ...data, totals: { ...data.totals, registrationCount: 4 } }), /corespunde/);
});

function filterFixture() {
  return buildCompetition({ ...fixture(), categories: [
    { id: 'FKAT1', name: 'FKAT1', discipline: 'Kata' },
    { id: 'MKATOPEN2', name: 'MKATOPEN2', discipline: 'Kata' },
    { id: 'MKTEAM1', name: 'MKTEAM1', kind: 'team' },
    { id: 'FKU1', name: 'FKU1', discipline: 'Kumite' },
    { id: 'MMM1', name: 'MMM1' },
    { id: 'FT1', name: 'FT1' },
  ], registrations: [
    { athleteId: '1', categoryId: 'FKAT1' }, { athleteId: '2', categoryId: 'FKAT1' },
    { athleteId: '1', categoryId: 'MKATOPEN2' }, { athleteId: '2', categoryId: 'MKTEAM1' },
    { athleteId: '1', categoryId: 'MMM1' },
  ] }).categories;
}

test('derives only supported category facets from the published category codes', () => {
  const open = categoryFacets({ id: 'FKATOPEN1', name: 'FKATOPEN1' });
  assert.equal(open.family, 'kata'); assert.equal(open.gender, 'female'); assert.equal(open.division, 'open');
  assert.equal(categoryFacets({ id: 'MKTEAM1', name: 'MKTEAM1' }).format, 'team');
  assert.equal(categoryFacets({ id: 'FT1', name: 'FT1' }).family, 't');
  assert.equal(categoryFacets({ id: 'MMM1', name: 'MMM1' }).family, 'mm');
});

test('combines discipline, category gender, format and Open filters', () => {
  const categories = filterFixture();
  assert.deepEqual(filterCategories(categories, '', { family: 'kata', gender: 'male', format: 'individual', division: 'open' }).map(category => category.id), ['MKATOPEN2']);
  assert.deepEqual(filterCategories(categories, '', { family: 'kata', format: 'team' }).map(category => category.id), ['MKTEAM1']);
  assert.equal(filterCategories(categories, '', { family: 'kumite', gender: 'male' }).length, 0);
});

test('filters empty, populated, single-participant and contested categories with numeric bounds', () => {
  const categories = filterFixture();
  assert.equal(filterCategories(categories, '', { status: 'empty' }).length, 2);
  assert.equal(filterCategories(categories, '', { status: 'populated' }).length, 4);
  assert.equal(filterCategories(categories, '', { status: 'single' }).length, 3);
  assert.equal(filterCategories(categories, '', { status: 'contested', minAthletes: '2', maxAthletes: '2' }).length, 1);
  assert.equal(filterCategories(categories, '', { minAthletes: '5', maxAthletes: '1' }).length, 0);
  assert.equal(filterCategories(categories, '', { maxAthletes: '0' }).length, 2);
});

test('limits search to categories or individual athletes and sorts by participation with stable ties', () => {
  const categories = filterFixture();
  assert.equal(filterCategories(categories, 'stefan', { scope: 'category' }).length, 0);
  assert.equal(filterCategories(categories, 'stefan', { scope: 'athlete' }).length, 3);
  assert.equal(filterCategories(categories, 'stefan ana', { scope: 'athlete' }).length, 0);
  assert.equal(filterCategories(categories, 'feminin', { scope: 'category' }).length, 3);
  assert.equal(sortCategories(categories, 'count-desc')[0].id, 'FKAT1');
  assert.equal(sortCategories(categories, 'count-asc')[0].athleteCount, 0);
  assert.equal(sortCategories(categories, 'name-desc')[0].id, 'MMM1');
});

test('gender tab counts respect every other active filter and do not depend on the selected gender', () => {
  const categories = filterFixture();
  assert.deepEqual(categoryTabCounts(categories, '', { populatedOnly: true, gender: 'female' }), { all: 4, female: 1, male: 3 });
  assert.deepEqual(categoryTabCounts(categories, '', { family: 'kata', division: 'open', gender: 'male' }), { all: 1, female: 0, male: 1 });
  assert.deepEqual(categoryTabCounts(categories, 'nu există', {}), { all: 0, female: 0, male: 0 });
});

test('uses descriptive discipline names while preserving category codes and actual team groups', () => {
  const categories = filterFixture();
  assert.equal(categories.find(category => category.id === 'MMM1').facets.labels[0], 'Makiwara');
  assert.equal(categories.find(category => category.id === 'FT1').facets.labels[0], 'Traseu');
  assert.equal(filterCategories(categories, 'makiwara').length, 1);
  const data = fixture(); data.categories[1].kind = 'team';
  data.registrations = [{ athleteId: '1', categoryId: 'b', team: 1 }, { athleteId: '2', categoryId: 'b', team: 1 }, { athleteId: '1', categoryId: 'b', team: 2 }];
  const category = buildCompetition(data).categories.find(category => category.id === 'b');
  assert.deepEqual(category.participants.map(athlete => athlete.team), [1, 1, 2]);
  assert.equal(category.athleteCount, 2);
});
