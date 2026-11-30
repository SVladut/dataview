import { readFile } from 'node:fs/promises';
import { buildCompetition } from '../public/model.js';

const path = new URL('../tests/fixtures/registrations.json', import.meta.url);
const data = JSON.parse(await readFile(path, 'utf8'));
const competition = buildCompetition(data);
if (data.billing?.source !== 'database' || !Array.isArray(data.billing.clubs)) {
  throw new Error('Lipsesc statisticile de plată ale cluburilor. Rulează exportul cu --club-statistics.');
}
for (const { name, individualMinor, teamMinor, totalMinor } of data.billing.clubs) {
  if (typeof name !== 'string' || ![individualMinor, teamMinor, totalMinor].every(Number.isSafeInteger)
    || individualMinor + teamMinor !== totalMinor) throw new Error('Totalul de plată al unui club este invalid.');
}
if (!competition.updatedAt) throw new Error('Exportul datelor lipsește.');
console.log(`Date valide: ${competition.athleteCount} sportivi, ${competition.categories.length} categorii, ${competition.populatedCategoryCount} categorii cu sportivi.`);
