/** A date is offered when at least this share of the field was seen clearly. */
export const SATELLITE_USABLE_CLEAR = 0.5;
/** Below this share the date is marked as partly cloudy. */
export const SATELLITE_MOSTLY_CLEAR = 0.9;
/** Fewer pixels than this inside the outline and an index map tells nothing. */
export const SATELLITE_MIN_PIXELS = 4;
/** Below this many pixels a field is drawn with a warning: its edge pixels mix with the road or the neighbour's crop. */
export const SATELLITE_FEW_PIXELS = 20;
/** Earth Search item ids: satellite, UTM tile, date, sequence. */
export const SCENE_ID_PATTERN = /^S2[A-D]_\d{1,2}[C-X][A-Z]{2}_\d{8}_\d+_L2A$/;

/**
 * Days searched for a season (harvest year): from 1 August of the year before, when stubble is worked and rapeseed sown,
 * to 31 October of the harvest year, when maize and beet come off. Neighbouring seasons share August to October.
 */
export function satelliteWindow(season: number) {
  return { from: `${season - 1}-08-01`, to: `${season}-10-31` };
}
