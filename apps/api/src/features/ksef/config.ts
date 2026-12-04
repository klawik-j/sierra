/** Settings of the KSeF import, read from the environment when used (tests change them). */
export function ksefConfig() {
  const num = (name: string, fallback: number) => {
    const n = Number(process.env[name]);
    return process.env[name] !== undefined && process.env[name] !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    urls: {
      prod: (process.env.KSEF_URL || "https://api.ksef.mf.gov.pl/v2").replace(/\/$/, ""),
      test: (process.env.KSEF_TEST_URL || "https://api-test.ksef.mf.gov.pl/v2").replace(/\/$/, ""),
    },
    /** Farms (ids, comma-separated) that may connect to the ministry's TEST environment; `KSEF_ALLOW_TEST=true`: every farm. */
    testOrgs: (process.env.KSEF_TEST_ORGS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    allowTest: process.env.KSEF_ALLOW_TEST === "true",
    /** KSeF asks for at least 15 minutes between syncs of one farm. */
    minIntervalMs: num("KSEF_SYNC_MIN_MINUTES", 15) * 60_000,
    /** The automatic sync: every farm once a day (`KSEF_SYNC=off` turns it off). */
    autoSync: process.env.KSEF_SYNC !== "off",
    syncEveryMs: num("KSEF_SYNC_HOURS", 24) * 3_600_000,
    /** The first look for farms due, after the server starts. */
    syncDelayMs: num("KSEF_SYNC_DELAY_MS", 2 * 60_000),
    /** How often running KSeF operations (sign-in, export) are asked about, and for how long at most. */
    pollMs: num("KSEF_POLL_MS", 1000),
    authTimeoutMs: num("KSEF_AUTH_TIMEOUT_MS", 60_000),
    exportTimeoutMs: num("KSEF_EXPORT_TIMEOUT_MS", 10 * 60_000),
    /** The largest package downloaded in one go; a backfill is cut into months to stay under it. */
    maxPackageBytes: num("KSEF_MAX_PACKAGE_MB", 200) * 1024 * 1024,
    /** Exports one sync may start (KSeF allows 20 an hour per farm). */
    maxExports: num("KSEF_MAX_EXPORTS", 12),
  };
}

export const testAllowed = (orgId: string) => {
  const c = ksefConfig();
  return c.allowTest || c.testOrgs.includes(orgId);
};
