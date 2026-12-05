// Catalogul din SiteInscrieriKarate/categories.js, transcris din Categorii_karate.xlsx.
// Intervalele de vârstă, inclusiv suprapunerile la 9 ani, sunt păstrate exact.
import rows from './category-rules.js';

const categories = new Map(rows.map(([code, age, grade]) => [code, { age, grade }]));
const labels = { KAT: 'Kata', KATOPEN: 'Kata Open', KTEAM: 'Kata echipe',
  KU: 'Kumite', KUOPEN: 'Kumite Open', MM: 'Makiwara', T: 'Traseu' };

function findCategory(id) {
  const match = /^([MF])(KATOPEN|KAT|KTEAM|KUOPEN|KU|MM|T)([1-9]\d*)$/.exec(String(id).toUpperCase());
  if (!match) return null;
  const [, gender, family, number] = match;
  const category = categories.get(`${family}${number}`);
  return category ? { ...category, gender, family } : null;
}

export function getCategoryAgeGroup(id) {
  const age = findCategory(id)?.age;
  return age === '18 ani și peste' ? 'Seniori' : age;
}

export function getCategoryFullName(id) {
  const category = findCategory(id);
  if (!category) return null;
  return [labels[category.family], category.gender === 'M' ? 'Masculin' : 'Feminin', category.age, category.grade]
    .filter(Boolean).join(' ');
}

export function withoutGroupSuffix(name) {
  return name.replace(/\s*·\s*grupa\s+[\p{L}\d]+\s*$/iu, '');
}
