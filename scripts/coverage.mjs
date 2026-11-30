#!/usr/bin/env node
// Line coverage of the whole project from every test layer, with a minimum that fails the run.
//
//   node scripts/coverage.mjs          unit tests + browser tests (needs Chromium, see README)
//   node scripts/coverage.mjs --unit   unit tests only
//
// A line counts as covered when any layer ran it. Two tools read the raw V8 data, each where it is accurate:
//   c8        for the unit tests, which run TypeScript directly through tsx
//   monocart  for the browser tests, which run the built bundles (web app in Chromium, API in Node)
// Every line of every source file is counted, the way c8 does: blank and comment lines follow the code around them,
// and a file that no test loaded is entirely uncovered.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CoverageReport } from "monocart-coverage-reports";

/** Minimum line coverage in percent. Raise these when coverage grows; never lower them to make a change pass. */
const MINIMUM = { all: 90, backend: 97 };

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "coverage");
const unitOnly = process.argv.includes("--unit");

function run(command, args, env = {}) {
  const res = spawnSync(command, args, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

rmSync(out, { recursive: true, force: true });

// ---- Unit tests: which lines of each source file did not run ----

run("npm", ["test"], { NODE_V8_COVERAGE: path.join(out, "v8-unit") });
run(path.join(root, "node_modules/.bin/c8"), [
  "report",
  ...["--temp-directory", "coverage/v8-unit", "--reports-dir", "coverage/unit", "--reporter", "json"],
  ...["--all", "--exclude-after-remap", "--include", "apps/*/src/**", "--include", "packages/*/src/**", "--exclude", "**/*.d.ts"],
]);

/** Source file (relative to the repository) -> { total lines, lines no unit test ran }. */
const files = new Map();
for (const [file, data] of Object.entries(JSON.parse(readFileSync(path.join(out, "unit/coverage-final.json"), "utf8")))) {
  const notRun = new Set();
  for (const [id, location] of Object.entries(data.statementMap)) if (!data.s[id]) notRun.add(location.start.line);
  files.set(path.relative(root, file), { total: Object.keys(data.statementMap).length, unit: notRun, browser: null });
}

// ---- Browser tests: the same for the built bundles, mapped back to the sources ----

/** Lines of one source file the bundle did not run, given monocart's per-line data (code lines only). */
function notRunLines(lines, total) {
  const state = (n) => (n in lines ? lines[n] !== 0 : null);
  const notRun = new Set();
  for (let n = 1; n <= total; n++) {
    let ran = state(n);
    if (ran === null) {
      // Not code: uncovered when the code on both sides is, like c8 counts it.
      let before = n;
      let after = n;
      while (before >= 1 && state(before) === null) before--;
      while (after <= total && state(after) === null) after++;
      ran = !(before >= 1 && after <= total && !state(before) && !state(after));
    }
    if (!ran) notRun.add(n);
  }
  return notRun;
}

async function bundleCoverage(name, dist, sourceRoots) {
  const mcr = new CoverageReport({ name, outputDir: path.join(out, name), reports: ["json-summary"], logging: "error", sourceFilter: (p) => !p.includes("node_modules") });
  const prefix = pathToFileURL(dist).href;
  for (const file of readdirSync(path.join(out, "v8-e2e"))) {
    const { result } = JSON.parse(readFileSync(path.join(out, "v8-e2e", file), "utf8"));
    const entries = result.filter((e) => e.url.startsWith(prefix) && e.url.endsWith(".js"));
    if (entries.length) await mcr.add(entries.map((e) => ({ ...e, source: readFileSync(fileURLToPath(e.url), "utf8") })));
  }
  const report = await mcr.generate();
  for (const file of report?.files ?? []) {
    // The source map names files relative to the bundle; find the one source file it means.
    const matches = sourceRoots.map((dir) => path.join(dir, file.sourcePath)).filter((p) => files.has(p));
    if (matches.length > 1) throw new Error(`${file.sourcePath} in the ${name} bundle could be any of: ${matches.join(", ")}`);
    if (!matches.length) continue;
    const entry = files.get(matches[0]);
    const notRun = notRunLines(file.data.lines, entry.total);
    entry.browser = entry.browser ? new Set([...entry.browser].filter((n) => notRun.has(n))) : notRun;
  }
}

if (!unitOnly) {
  run("npm", ["run", "build", "-w", "@sierra/web", "--", "--sourcemap"]);
  run("npm", ["run", "build", "-w", "@sierra/api"]);
  run(path.join(root, "node_modules/.bin/playwright"), ["test"], { E2E_COVERAGE: path.join(out, "v8-e2e") });
  if (!existsSync(path.join(out, "v8-e2e"))) throw new Error("The browser tests recorded no coverage");
  await bundleCoverage("e2e-api", path.join(root, "apps/api/dist"), ["apps/api", ""]);
  await bundleCoverage("e2e-web", path.join(root, "apps/web/dist/assets"), ["apps/web", "packages/shared", ""]);
}

// ---- Summary ----

/** The texts: core/i18n/pl.ts and en.ts, and each feature's own pl.ts and en.ts. */
const isDictionary = (f) => /^apps\/web\/src\/(core\/i18n|features\/[^/]+)\/(pl|en)\.ts$/.test(f);
const AREAS = [
  ["API", (f) => f.startsWith("apps/api/")],
  ["Shared rules and schemas", (f) => f.startsWith("packages/shared/")],
  ["Web app", (f) => f.startsWith("apps/web/") && !isDictionary(f)],
  ["Web translations", isDictionary],
];
const sum = (match) => {
  const s = { total: 0, unit: 0, all: 0 };
  for (const [file, f] of files) {
    if (!match(file)) continue;
    s.total += f.total;
    s.unit += f.total - f.unit.size;
    s.all += f.total - (f.browser ? [...f.unit].filter((n) => f.browser.has(n)).length : f.unit.size);
  }
  return s;
};
const pct = (covered, total) => (total ? Math.floor((1000 * covered) / total) / 10 : 100);
const rows = [...AREAS.map(([name, match]) => [name, sum(match)]), ["Whole project", sum(() => true)]];
const backend = sum((f) => f.startsWith("apps/api/") || f.startsWith("packages/shared/"));

const header = unitOnly ? ["Area", "Lines", "Unit tests"] : ["Area", "Lines", "Unit tests", "Unit + browser tests"];
const table = rows.map(([name, s]) => [name, String(s.total), `${pct(s.unit, s.total)}%`, ...(unitOnly ? [] : [`${pct(s.all, s.total)}%`])]);
const width = header.map((h, i) => Math.max(h.length, ...table.map((r) => r[i].length)));
console.log(`\nLine coverage\n${[header, ...table].map((r) => r.map((c, i) => (i ? c.padStart(width[i]) : c.padEnd(width[i]))).join("   ")).join("\n")}\n`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const md = [header, header.map((_, i) => (i ? "--:" : "---")), ...table].map((r) => `| ${r.join(" | ")} |`).join("\n");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Line coverage\n\n${md}\n`);
}

const whole = rows.at(-1)[1];
const checks = [
  ["API and shared code", pct(unitOnly ? backend.unit : backend.all, backend.total), MINIMUM.backend],
  ...(unitOnly ? [] : [["whole project", pct(whole.all, whole.total), MINIMUM.all]]),
];
const failed = checks.filter(([, actual, minimum]) => actual < minimum);
for (const [what, actual, minimum] of failed) console.error(`Coverage of ${what} is ${actual}%, below the minimum of ${minimum}%.`);
process.exit(failed.length ? 1 : 0);
