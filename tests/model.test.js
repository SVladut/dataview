import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCompetition, filterCategories } from '../public/model.js';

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
