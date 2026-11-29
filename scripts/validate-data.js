import { readFile } from 'node:fs/promises';
import { buildCompetition } from '../public/model.js';

const path = new URL('../public/data/registrations.json', import.meta.url);
const competition = buildCompetition(JSON.parse(await readFile(path, 'utf8')));
console.log(`Date valide: ${competition.athleteCount} sportivi, ${competition.categories.length} categorii, ${competition.populatedCategoryCount} categorii cu sportivi.`);
