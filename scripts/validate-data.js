import { readFile } from 'node:fs/promises';
import { buildCompetition } from '../public/model.js';
import { buildClubStatistics } from '../public/statistics-model.js';

const path = new URL('../public/data/registrations.json', import.meta.url);
const data = JSON.parse(await readFile(path, 'utf8'));
const competition = buildCompetition(data);
if (!data.billing) throw new Error('Lipsesc statisticile de plată ale cluburilor. Rulează exportul cu --club-statistics.');
buildClubStatistics(data);
if (!competition.updatedAt) throw new Error('Exportul datelor lipsește. Publicarea unui fișier gol a fost oprită.');
console.log(`Date valide: ${competition.athleteCount} sportivi, ${competition.categories.length} categorii, ${competition.populatedCategoryCount} categorii cu sportivi.`);
