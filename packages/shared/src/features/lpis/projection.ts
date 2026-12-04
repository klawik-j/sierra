/*
 * The Polish national grid PUWG 1992 (EPSG:2180): transverse Mercator on GRS80, central meridian 19°E, scale 0.9993,
 * false easting 500 000 m, false northing −5 300 000 m. Written out (Krüger's series to the sixth order of n, as in
 * Karney 2011, "Transverse Mercator with an accuracy of a few nanometers") instead of a projection library: it is the
 * only grid the ARiMR files use, and the series is good to well under a millimetre across Poland.
 *
 * In EPSG:2180 `x` is the northing and `y` the easting, the way Polish surveyors write them.
 */

const A_AXIS = 6378137;
const FLATTENING = 1 / 298.257222101;
const K0 = 0.9993;
const LON0 = (19 * Math.PI) / 180;
const FALSE_EASTING = 500000;
const FALSE_NORTHING = -5300000;

const n = FLATTENING / (2 - FLATTENING);
const e = Math.sqrt(FLATTENING * (2 - FLATTENING));
const n2 = n * n;
const n3 = n2 * n;
const n4 = n3 * n;
const n5 = n4 * n;
const n6 = n5 * n;
/** The rectifying radius times the scale: metres per radian of the rectifying latitude on the grid. */
const KA = (K0 * A_AXIS * (1 + n2 / 4 + n4 / 64 + n6 / 256)) / (1 + n);

const ALPHA = [
  n / 2 - (2 * n2) / 3 + (5 * n3) / 16 + (41 * n4) / 180 - (127 * n5) / 288 + (7891 * n6) / 37800,
  (13 * n2) / 48 - (3 * n3) / 5 + (557 * n4) / 1440 + (281 * n5) / 630 - (1983433 * n6) / 1935360,
  (61 * n3) / 240 - (103 * n4) / 140 + (15061 * n5) / 26880 + (167603 * n6) / 181440,
  (49561 * n4) / 161280 - (179 * n5) / 168 + (6601661 * n6) / 7257600,
  (34729 * n5) / 80640 - (3418889 * n6) / 1995840,
  (212378941 * n6) / 319334400,
];

const BETA = [
  n / 2 - (2 * n2) / 3 + (37 * n3) / 96 - n4 / 360 - (81 * n5) / 512 + (96199 * n6) / 604800,
  n2 / 48 + n3 / 15 - (437 * n4) / 1440 + (46 * n5) / 105 - (1118711 * n6) / 3870720,
  (17 * n3) / 480 - (37 * n4) / 840 - (209 * n5) / 4480 + (5569 * n6) / 90720,
  (4397 * n4) / 161280 - (11 * n5) / 504 - (830251 * n6) / 7257600,
  (4583 * n5) / 161280 - (108847 * n6) / 3991680,
  (20648693 * n6) / 638668800,
];

/** tan of the conformal latitude from tan of the geodetic latitude. */
function conformalTan(tau: number) {
  const sigma = Math.sinh(e * Math.atanh((e * tau) / Math.hypot(1, tau)));
  return tau * Math.hypot(1, sigma) - sigma * Math.hypot(1, tau);
}

/** WGS84 (GRS80 for this purpose) longitude and latitude in degrees to EPSG:2180 `{ x: northing, y: easting }` in metres. */
export function toPuwg1992(lon: number, lat: number): { x: number; y: number } {
  const phi = (lat * Math.PI) / 180;
  const lambda = (lon * Math.PI) / 180 - LON0;
  const tauP = conformalTan(Math.tan(phi));
  const xiP = Math.atan2(tauP, Math.cos(lambda));
  const etaP = Math.asinh(Math.sin(lambda) / Math.hypot(tauP, Math.cos(lambda)));
  let xi = xiP;
  let eta = etaP;
  for (let j = 1; j <= 6; j++) {
    xi += ALPHA[j - 1]! * Math.sin(2 * j * xiP) * Math.cosh(2 * j * etaP);
    eta += ALPHA[j - 1]! * Math.cos(2 * j * xiP) * Math.sinh(2 * j * etaP);
  }
  return { x: FALSE_NORTHING + KA * xi, y: FALSE_EASTING + KA * eta };
}

/** EPSG:2180 northing `x` and easting `y` in metres to WGS84 `[longitude, latitude]` in degrees. */
export function fromPuwg1992(x: number, y: number): [number, number] {
  const xi = (x - FALSE_NORTHING) / KA;
  const eta = (y - FALSE_EASTING) / KA;
  let xiP = xi;
  let etaP = eta;
  for (let j = 1; j <= 6; j++) {
    xiP -= BETA[j - 1]! * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    etaP -= BETA[j - 1]! * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const tauP = Math.sin(xiP) / Math.hypot(Math.sinh(etaP), Math.cos(xiP));
  const lambda = Math.atan2(Math.sinh(etaP), Math.cos(xiP));
  // Newton's method on the conformal latitude; two or three steps reach the last bit.
  let tau = tauP;
  for (let i = 0; i < 6; i++) {
    const t = conformalTan(tau);
    const step = ((tauP - t) / Math.hypot(1, t)) * ((1 + (1 - e * e) * tau * tau) / ((1 - e * e) * Math.hypot(1, tau)));
    tau += step;
    if (Math.abs(step) < 1e-14) break;
  }
  return [((lambda + LON0) * 180) / Math.PI, (Math.atan(tau) * 180) / Math.PI];
}
