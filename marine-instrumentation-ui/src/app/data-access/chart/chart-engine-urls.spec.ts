import { publicTileUrl } from './chart-engine-urls';

describe('publicTileUrl', () => {
  it('finds the public server of a relayed tile, and only of those that have one', () => {
    expect(publicTileUrl('http://boat.local:8088/proxy/xyz/osm/12/1949/1512.png')).toBe('https://tile.openstreetmap.org/12/1949/1512.png');
    expect(publicTileUrl('http://localhost:8088/proxy/xyz/openseamap/12/1949/1512.png')).toBe('https://tiles.openseamap.org/seamark/12/1949/1512.png');
    expect(publicTileUrl('http://localhost:8088/proxy/xyz/ihm-enc-wmts/12/1949/1512.png')).toBeNull();
    expect(publicTileUrl('http://localhost:8088/glyphs/Open Sans Regular/0-255.pbf')).toBeNull();
  });
});
