// Spúšťa sa po vite build: zapíše dist/sw.js so zoznamom všetkých súborov buildu (10.2).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderServiceWorker } from './sw-template.mjs';

// dist sa hľadá vedľa priečinka scripts, nie v pracovnom adresári.
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const SW_FILE = 'sw.js';

// Cesty s lomkou na každom systéme, relatívne k dist.
function listFiles(prefix) {
  return readdirSync(join(DIST, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix + entry.name;
    return entry.isDirectory() ? listFiles(`${path}/`) : [path];
  });
}

function isPrecached(path) {
  return path !== SW_FILE && !path.endsWith('.map');
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

// Rovnaké súbory s rovnakým obsahom dajú rovnaký buildId.
function fingerprint(files) {
  return sha256(files.map((file) => `${file} ${sha256(readFileSync(join(DIST, file)))}`).join('\n'));
}

// Poradie nezávisí od súborového systému.
const files = listFiles('').filter(isPrecached).sort();
writeFileSync(join(DIST, SW_FILE), renderServiceWorker(files, fingerprint(files)));
