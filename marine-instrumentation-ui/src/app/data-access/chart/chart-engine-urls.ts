// Chart engine resources named by their localhost URL; MapLibre's transformRequest binds them to the real host.

/** OpenStreetMap through the chart engine's tile cache: an area seen online is there offline. */
export const OSM_TILES = 'http://localhost:8088/proxy/xyz/osm/{z}/{x}/{y}.png';

/** Label and sounding glyphs, fetched once and kept by the chart engine so text draws offline. */
export const GLYPHS_URL = 'http://localhost:8088/glyphs/{fontstack}/{range}.pbf';
