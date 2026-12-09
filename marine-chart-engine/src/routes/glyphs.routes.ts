import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';

/** Fonts the chart styles use (Noto Sans, SIL OFL), served by the MapLibre demo glyph server. */
export const GLYPH_FONTS = ['Noto Sans Regular', 'Noto Sans Bold'] as const;
const UPSTREAM = 'https://demotiles.maplibre.org/font';
// Latin-1, Latin Extended-A and general punctuation (–, ·, …): every chart label in the UI's languages.
const WARM_RANGES = ['0-255', '256-511', '8192-8447'];

const validRange = (range: string): boolean => {
  const match = /^(\d+)-(\d+)$/.exec(range);
  if (!match) return false;
  const [start, end] = [Number(match[1]), Number(match[2])];
  return start % 256 === 0 && end === start + 255 && end <= 65535;
};

/**
 * Glyph PBFs for the map labels and soundings, fetched once and kept on disk (they never change), so text
 * still draws with no internet on board.
 */
export class GlyphCache {
  constructor(private readonly dir: string, private readonly fetchImpl: typeof fetch = fetch) {}

  async get(font: string, range: string): Promise<Buffer | null> {
    if (!(GLYPH_FONTS as readonly string[]).includes(font) || !validRange(range)) return null;
    const file = path.join(this.dir, font, `${range}.pbf`);
    const cached = await fs.readFile(file).catch(() => null);
    if (cached) return cached;
    try {
      const response = await this.fetchImpl(`${UPSTREAM}/${encodeURIComponent(font)}/${range}.pbf`, {
        headers: { 'User-Agent': 'OpenMarine-ChartEngine/0.1.0' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) return null;
      const data = Buffer.from(await response.arrayBuffer());
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(`${file}.tmp`, data);
      await fs.rename(`${file}.tmp`, file);
      return data;
    } catch {
      return null;
    }
  }

  /** Fetch the common ranges while online, so the first passage offline already has them. */
  warm(): Promise<void> {
    return Promise.all(GLYPH_FONTS.flatMap((font) => WARM_RANGES.map((range) => this.get(font, range)))).then(() => undefined);
  }
}

export const createGlyphsRouter = (glyphs: GlyphCache): Router => {
  const router = Router();
  router.get('/:font/:range.pbf', async (req, res, next) => {
    try {
      const data = await glyphs.get(req.params['font'] ?? '', req.params['range'] ?? '');
      if (!data) {
        res.status(404).json({ error: 'glyphs_not_available' });
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
      res.type('application/x-protobuf').send(data);
    } catch (error) {
      next(error);
    }
  });
  return router;
};
