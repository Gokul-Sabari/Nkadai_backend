import { readFile } from 'node:fs/promises';
import { seedManifest } from '../src/modules/catalog/contracts.js';

const file = process.argv[2] ?? 'prisma/seed.example.json';
const manifest = seedManifest.parse(JSON.parse(await readFile(file, 'utf8')));
console.log(JSON.stringify({ valid: true, counts: Object.fromEntries(Object.entries(manifest).map(([key, entries]) => [key, entries.length])) }));
