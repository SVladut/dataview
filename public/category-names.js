// Catalogul din SiteInscrieriKarate/categories.js, transcris din Categorii_karate.xlsx.
// Intervalele de vârstă, inclusiv suprapunerile la 9 ani, sunt păstrate exact.
const rows = [
  ['T1', 'Sub 6 ani', '10–9 KYU'],
  ['T2', 'Sub 6 ani', '8–7 KYU'],
  ['T3', '6–7 ani', '10–9 KYU'],
  ['T4', '6–7 ani', '8–7 KYU'],
  ['T5', '8–9 ani', '10–9 KYU'],
  ['T6', '8–9 ani', '8–7 KYU'],
  ['T7', '9–10 ani', '10–9 KYU'],
  ['T8', '9–10 ani', '8–7 KYU'],
  ['T9', '11–12 ani', '10–9 KYU'],
  ['T10', '11–12 ani', '8–7 KYU'],
  ['MM1', 'Sub 6 ani', '10–9 KYU'],
  ['MM2', 'Sub 6 ani', '8–7 KYU'],
  ['MM3', '6–7 ani', '10–9 KYU'],
  ['MM4', '6–7 ani', '8–7 KYU'],
  ['MM5', '8–9 ani', '10–9 KYU'],
  ['MM6', '8–9 ani', '8–7 KYU'],
  ['MM7', '9–10 ani', '10–9 KYU'],
  ['MM8', '9–10 ani', '8–7 KYU'],
  ['MM9', '11–12 ani', '10–9 KYU'],
  ['MM10', '11–12 ani', '8–7 KYU'],
  ['KAT1', 'Sub 6 ani', '10–9 KYU'],
  ['KAT2', 'Sub 6 ani', '8–7 KYU'],
  ['KAT3', '6–7 ani', '10–9 KYU'],
  ['KAT4', '6–7 ani', '8–7 KYU'],
  ['KAT5', '6–7 ani', '6–4 KYU'],
  ['KAT6', '8–9 ani', '10–9 KYU'],
  ['KAT7', '8–9 ani', '8–7 KYU'],
  ['KAT8', '8–9 ani', '6–4 KYU'],
  ['KAT9', '8–9 ani', '3–1 KYU'],
  ['KAT10', '9–10 ani', '10–9 KYU'],
  ['KAT11', '9–10 ani', '8–7 KYU'],
  ['KAT12', '9–10 ani', '6–4 KYU'],
  ['KAT13', '9–10 ani', '3–1 KYU'],
  ['KAT14', '11–12 ani', '10–9 KYU'],
  ['KAT15', '11–12 ani', '8–7 KYU'],
  ['KAT16', '11–12 ani', '6–4 KYU'],
  ['KAT17', '11–12 ani', '3–1 KYU'],
  ['KAT18', '13–15 ani', '10–4 KYU'],
  ['KAT19', '13–15 ani', '3–1 KYU'],
  ['KAT20', '16–17 ani', '10–4 KYU'],
  ['KAT21', '16–17 ani', '3–1 KYU'],
  ['KAT22', '16–17 ani', 'DAN'],
  ['KAT23', 'Seniori', '10–4 KYU'],
  ['KAT24', 'Seniori', '3–1 KYU'],
  ['KAT25', 'Seniori', 'DAN'],
  ['KATOPEN1', '11–12 ani'],
  ['KATOPEN2', '13–15 ani'],
  ['KATOPEN3', '16–17 ani'],
  ['KATOPEN4', 'Seniori'],
  ['KTEAM1', '6–7 ani'],
  ['KTEAM2', '8–9 ani'],
  ['KTEAM3', '9–10 ani'],
  ['KTEAM4', '11–12 ani'],
  ['KTEAM5', '13–15 ani'],
  ['KTEAM6', '16–17 ani'],
  ['KTEAM7', '18 ani și peste'],
  ['KU1', '8–9 ani', '8–7 KYU'],
  ['KU2', '8–9 ani', '6–4 KYU'],
  ['KU3', '8–9 ani', '3–1 KYU'],
  ['KU4', '9–10 ani', '8–7 KYU'],
  ['KU5', '9–10 ani', '6–4 KYU'],
  ['KU6', '9–10 ani', '3–1 KYU'],
  ['KU7', '11–12 ani', '8–7 KYU'],
  ['KU8', '11–12 ani', '6–4 KYU'],
  ['KU9', '11–12 ani', '3–1 KYU'],
  ['KU10', '13–15 ani', '8–7 KYU'],
  ['KU11', '13–15 ani', '6–4 KYU'],
  ['KU12', '13–15 ani', '3–1 KYU'],
  ['KU13', '13–15 ani', 'DAN'],
  ['KU14', '16–17 ani', '8–7 KYU'],
  ['KU15', '16–17 ani', '6–4 KYU'],
  ['KU16', '16–17 ani', '3–1 KYU'],
  ['KU17', '16–17 ani', 'DAN'],
  ['KU18', 'Seniori', '8–7 KYU'],
  ['KU19', 'Seniori', '6–4 KYU'],
  ['KU20', 'Seniori', '3–1 KYU'],
  ['KU21', 'Seniori', 'DAN'],
  ['KUOPEN1', '13–15 ani'],
  ['KUOPEN2', '16–17 ani'],
  ['KUOPEN3', 'Seniori'],
];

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
