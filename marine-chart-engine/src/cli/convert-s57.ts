import path from 'node:path';
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { convertS57 } from '../s57/s57-convert.js';

const usage = [
  'Usage:',
  '  npm run convert:s57 -- --input <chart.000 or exchange set folder> --output <chart.mbtiles> [--id <id>] [--label <name>]',
  '',
  'Encrypted S-63/oeSENC charts are not supported.',
].join('\n');

try {
  const { values } = parseArgs({
    options: { input: { type: 'string' }, output: { type: 'string' }, id: { type: 'string' }, label: { type: 'string' } },
  });
  if (!values.input || !values.output) throw new Error(usage);
  const source = path.resolve(values.input);
  const target = path.resolve(values.output);
  if (!fs.existsSync(source)) throw new Error(`Input file not found: ${source}`);
  if (path.extname(target).toLowerCase() !== '.mbtiles') throw new Error('Output file must end with .mbtiles');
  const chartId = values.id ?? path.basename(target, '.mbtiles');
  convertS57({ chartId, label: values.label ?? chartId, source, target });
} catch (error) {
  // The chart server shows the last line to the user.
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
