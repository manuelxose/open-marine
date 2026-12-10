import Database from 'better-sqlite3';

export interface MBTilesMetadata {
  name: string;
  type: string;
  version: string;
  description: string;
  format: 'png' | 'jpg' | 'webp' | 'pbf';
  bounds: string;
  minzoom: string;
  maxzoom: string;
  /** Other rows of the metadata table, such as `json` for vector layers. */
  [name: string]: string;
}

/**
 * MBTiles file generator for creating new MBTiles databases.
 * Unified from marine-chart-toolkit.
 */
export class MBTilesGenerator {
  private db: Database.Database;

  constructor(private outputPath: string) {
    this.db = new Database(outputPath);
  }

  init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS metadata (name text, value text);
      CREATE TABLE IF NOT EXISTS tiles (zoom_level integer, tile_column integer, tile_row integer, tile_data blob);
      CREATE UNIQUE INDEX IF NOT EXISTS metadata_name ON metadata (name);
      CREATE UNIQUE INDEX IF NOT EXISTS tile_index ON tiles (zoom_level, tile_column, tile_row);
    `);
  }

  setMetadata(metadata: MBTilesMetadata): void {
    const upsert = this.db.prepare('INSERT OR REPLACE INTO metadata (name, value) VALUES (?, ?)');
    for (const [name, value] of Object.entries(metadata)) {
      upsert.run(name, String(value));
    }
  }

  addTile(zoom: number, column: number, row: number, data: Buffer): void {
    const insert = this.db.prepare('INSERT OR REPLACE INTO tiles (zoom_level, tile_column, tile_row, tile_data) VALUES (?, ?, ?, ?)');
    insert.run(zoom, column, row, data);
  }

  /** One commit for all the writes inside: far faster, and nothing is kept if it throws. */
  transaction(write: () => void): void {
    this.db.transaction(write)();
  }

  hasTile(zoom: number, column: number, row: number): boolean {
    const found = this.db.prepare(
      'SELECT 1 AS present FROM tiles WHERE zoom_level = ? AND tile_column = ? AND tile_row = ? LIMIT 1',
    ).get(zoom, column, row) as { present: number } | undefined;
    return found?.present === 1;
  }

  countTiles(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM tiles').get() as { count: number };
    return row.count;
  }

  close(): void {
    this.db.close();
  }
}
