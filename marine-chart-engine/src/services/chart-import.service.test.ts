import { test } from 'node:test';
import assert from 'node:assert/strict';
import { S57_LAYER_MAP, encTileMetadata, normalizeEncProperties, parseOgrinfoLayers, readDsidInfo } from './chart-import.service.js';

test('S57_LAYER_MAP imports the classes chart symbology needs', () => {
  for (const objectClass of [
    'BCNLAT', 'BCNCAR', 'BCNISD', 'BCNSAW', 'BCNSPP', 'BOYISD', 'RESARE', 'CBLSUB', 'CBLOHD', 'PIPSOL',
    'FAIRWY', 'NAVLNE', 'RECTRC', 'MORFAC', 'BRIDGE', 'CAUSWY', 'DMPGRD', 'SBDARE', 'DAYMAR', 'TOPMAR',
    'FOGSIG', 'RADSTA',
  ]) {
    assert.ok(S57_LAYER_MAP[objectClass], `${objectClass} is mapped`);
  }
  assert.equal(S57_LAYER_MAP['BCNLAT'], 'beacons');
  assert.equal(S57_LAYER_MAP['BOYISD'], 'buoys');
});

test('normalizeEncProperties keeps symbology attributes as tile-friendly values', () => {
  const properties = normalizeEncProperties(
    { colour: ['3', '1', '3'], boyshp: '2', catlam: '1', scamin: '22000', catspm: ['9', '19'], objnam: 'Ría 3' },
    { type: 'Point', coordinates: [-8.8, 42.2] },
  );
  assert.equal(properties['colour'], '3,1,3');
  assert.equal(properties['boyshp'], 2);
  assert.equal(properties['catlam'], 1);
  assert.equal(properties['scamin'], 22000);
  assert.equal(properties['catspm'], '9,19', 'a list stays a list');
  assert.equal(properties['objnam'], 'Ría 3', 'names are not numbers');
});

test('readDsidInfo reads edition, update, dates and compilation scale', () => {
  const info = readDsidInfo({
    features: [{ properties: { DSID_EDTN: '7', DSID_UPDN: '2', DSID_ISDT: '20260105', DSID_UADT: '20250601', DSPM_CSCL: 22000 } }],
  });
  assert.deepEqual(info, { edition: 7, update: 2, issueDate: '20260105', updateDate: '20250601', compilationScale: 22000 });
  assert.deepEqual(readDsidInfo({ features: [] }), {});
});

test('parseOgrinfoLayers lists the object classes a cell contains', () => {
  const layers = parseOgrinfoLayers('1: DSID (None)\n2: ADMARE (Polygon)\n3: ACHBRT\n5: BCNLAT (Point)\n');
  assert.deepEqual([...layers], ['DSID', 'ADMARE', 'ACHBRT', 'BCNLAT']);
  assert.equal(layers.has('BOYCAR'), false);
});

test('encTileMetadata gives the UI the compilation scale and the contour values', () => {
  const features = [
    { layer: 'depth_contours', properties: { valdco: 10 } },
    { layer: 'depth_contours', properties: { valdco: 1.8 } },
    { layer: 'depth_contours', properties: { valdco: 10 } },
    { layer: 'depth_contours', properties: {} },
    { layer: 'soundings', properties: { valdco: 99 } },
  ];
  assert.deepEqual(encTileMetadata({ compilationScale: 12000 }, features), {
    enc_compilation_scale: '12000',
    enc_depth_contours: '1.8,10',
  });
  assert.deepEqual(encTileMetadata({}, []), {});
});
