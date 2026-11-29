import { readFile } from 'node:fs/promises';
import { buildCompetition } from '../public/model.js';

const path = new URL('../public/data/registrations.json', import.meta.url);
const competition = buildCompetition(JSON.parse(await readFile(path, 'utf8')));
if (!competition.updatedAt) throw new Error('Exportul datelor lipsește. Publicarea unui fișier gol a fost oprită.');
console.log(`Date valide: ${competition.athleteCount} sportivi, ${competition.categories.length} categorii, ${competition.populatedCategoryCount} categorii cu sportivi.`);
