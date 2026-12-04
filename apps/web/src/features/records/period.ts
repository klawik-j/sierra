import { calendarYear, isCalendarDay, workSeason } from "@sierra/shared";

/** What a record covers: days from and to (inclusive), or a season (harvest year). */
export interface RecordPeriod {
  /** "year:2026", "season:2027" or "custom". */
  key: string;
  from: string | null;
  to: string | null;
  season: number | null;
}

const year = (y: number): RecordPeriod => ({ key: `year:${y}`, ...calendarYear(y), season: null });
const season = (s: number): RecordPeriod => ({ key: `season:${s}`, from: null, to: null, season: s });

/** The periods offered: this calendar year and the two before it, the season being worked towards and the two before it. */
export function periodChoices(today: string): RecordPeriod[] {
  const y = Number(today.slice(0, 4));
  const s = workSeason(today);
  return [year(y), year(y - 1), year(y - 2), season(s), season(s - 1), season(s - 2)];
}

/**
 * The period in the address (`?year=2026`, `?season=2027`, `?from=…&to=…`); by default this calendar year, the unit
 * the law counts records in (paper records are converted by 31 January of the next year).
 */
export function periodFromParams(params: URLSearchParams, today: string): RecordPeriod {
  const y = Number(params.get("year"));
  if (Number.isInteger(y) && y >= 1990 && y <= 2100) return year(y);
  const s = Number(params.get("season"));
  if (Number.isInteger(s) && s >= 1990 && s <= 2100) return season(s);
  const from = params.get("from");
  const to = params.get("to");
  if (isCalendarDay(from) && isCalendarDay(to) && from <= to) return { key: "custom", from, to, season: null };
  return year(Number(today.slice(0, 4)));
}

/** The address parameters of a period. */
export function periodParams(p: RecordPeriod): Record<string, string> {
  if (p.season !== null) return { season: String(p.season) };
  if (p.key.startsWith("year:")) return { year: p.key.slice(5) };
  return { from: p.from!, to: p.to! };
}
