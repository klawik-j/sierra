/**
 * Preload for a command that runs as a child process: `node --import tsx --import ./test/clock.ts <script>`.
 * The process's clock starts at CLOCK_STARTS_AT, read as local time (set TZ as well), and keeps running from there.
 * Tests of the app itself move the clock with `mock.timers` instead; that cannot reach into another process.
 */
const RealDate = Date;
const startsAt = RealDate.parse(process.env.CLOCK_STARTS_AT ?? "");
if (Number.isNaN(startsAt)) throw new Error("CLOCK_STARTS_AT must be a local date and time, e.g. 2027-03-01T00:30:00");
const offset = startsAt - RealDate.now();

globalThis.Date = class extends RealDate {
  constructor(...args: unknown[]) {
    super(...((args.length ? args : [RealDate.now() + offset]) as [number]));
  }
  static override now() {
    return RealDate.now() + offset;
  }
} as DateConstructor;
