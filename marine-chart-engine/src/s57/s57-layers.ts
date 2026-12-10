/**
 * S-57 object class → code and vector tile layer. Classes sharing a layer are told apart by `objectClass`.
 * The second code is the Inland ENC version of the class (European and US rivers).
 */
const CLASSES: Array<[objectClass: string, layer: string, code: number, inlandCode?: number]> = [
  ['DEPARE', 'depth_areas', 42, 17003],
  ['DRGARE', 'depth_areas', 46],
  // Unsurveyed: without DRVAL1 it is drawn as the shallowest band, never as deep water.
  ['UNSARE', 'depth_areas', 154],
  ['DEPCNT', 'depth_contours', 43],
  ['SOUNDG', 'soundings', 129],
  ['BOYLAT', 'buoys', 17, 17029],
  ['BOYCAR', 'buoys', 14],
  ['BOYSAW', 'buoys', 18],
  ['BOYSPP', 'buoys', 19],
  ['BOYISD', 'buoys', 16],
  ['BOYINB', 'buoys', 15],
  ['BOYWTW', 'buoys', 17061],
  ['BCNLAT', 'beacons', 7, 17028],
  ['BCNCAR', 'beacons', 5],
  ['BCNISD', 'beacons', 6],
  ['BCNSAW', 'beacons', 8],
  ['BCNSPP', 'beacons', 9],
  ['BCNWTW', 'beacons', 17060],
  ['DAYMAR', 'daymarks', 39],
  ['TOPMAR', 'daymarks', 144, 17009],
  ['FOGSIG', 'signals', 58],
  ['RADSTA', 'signals', 102],
  ['WRECKS', 'hazards', 159],
  ['OBSTRN', 'hazards', 86],
  ['UWTROC', 'hazards', 153, 17033],
  ['ACHARE', 'anchorages', 4, 17001],
  ['RESARE', 'restricted_areas', 112, 17005],
  ['DMPGRD', 'special_areas', 48],
  ['FAIRWY', 'fairways', 51],
  ['NAVLNE', 'nav_lines', 85],
  ['RECTRC', 'nav_lines', 109],
  ['WTWAXS', 'nav_lines', 17051],
  ['CBLSUB', 'cables_pipes', 22],
  ['CBLOHD', 'cables_pipes', 21, 17012],
  ['PIPSOL', 'cables_pipes', 94],
  ['MORFAC', 'moorings', 84],
  ['BRIDGE', 'structures', 11, 17011],
  ['CAUSWY', 'structures', 26],
  ['PONTON', 'structures', 95, 17021],
  ['LOKBSN', 'structures', 79, 17016],
  ['SBDARE', 'seabed', 121],
  ['TSSLPT', 'traffic_separation', 148],
  ['TSSBND', 'traffic_separation', 146],
  ['TSSCRS', 'traffic_separation', 147],
  ['TSSRON', 'traffic_separation', 149],
  ['LIGHTS', 'lights', 75],
  ['LNDARE', 'land', 71],
  ['COALNE', 'shoreline', 30],
  ['SLCONS', 'shoreline', 122, 17032],
  ['CANBNK', 'shoreline', 24, 17002],
  ['RIVBNK', 'shoreline', 115, 17006],
  ['M_COVR', 'coverage', 302],
  ['M_QUAL', 'data_quality', 308],
];

export const S57_LAYERS = [...new Set(CLASSES.map(([, layer]) => layer))];

/** S-57 class code → what the tiles call it. */
export const S57_CLASS_BY_CODE: ReadonlyMap<number, { objectClass: string; layer: string }> = new Map(
  CLASSES.flatMap(([objectClass, layer, ...codes]) =>
    codes.flatMap((code): Array<[number, { objectClass: string; layer: string }]> =>
      code === undefined ? [] : [[code, { objectClass, layer }]])),
);
