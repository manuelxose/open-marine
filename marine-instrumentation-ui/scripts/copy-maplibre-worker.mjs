import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = join(dirname(fileURLToPath(import.meta.resolve('maplibre-gl'))), 'maplibre-gl-worker.mjs');
const target = new URL('../public/assets/maplibre-gl-worker.mjs', import.meta.url);
mkdirSync(dirname(fileURLToPath(target)), { recursive: true });
copyFileSync(source, target);
