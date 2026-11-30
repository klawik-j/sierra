import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { BrowserContext, Page } from "@playwright/test";

/**
 * Coverage of the web app while the browser tests run (Chromium only), switched on by E2E_COVERAGE=<folder>.
 * What each page ran is saved in the format Node uses for NODE_V8_COVERAGE, pointing at the built files on disk;
 * scripts/coverage.mjs combines it with the coverage of the server and of the unit tests.
 */
const dir = process.env.E2E_COVERAGE;
const webDist = path.resolve(import.meta.dirname, "../apps/web/dist");
const APP_SCRIPT = /^https?:\/\/[^/]+(\/assets\/[^/?]+\.js)$/;

interface ScriptCoverage {
  scriptId: string;
  url: string;
  functions: unknown[];
}

function save(scripts: ScriptCoverage[]) {
  const result = scripts.flatMap((script) => {
    const file = path.join(webDist, APP_SCRIPT.exec(script.url)?.[1] ?? "\0");
    return existsSync(file) ? [{ ...script, url: pathToFileURL(file).href }] : [];
  });
  if (result.length) writeFileSync(path.join(dir!, `browser-${randomUUID()}.json`), JSON.stringify({ result }));
}

/** Starts recording on a page; resolves to a function that saves what ran since it was last called. */
async function record(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.startPreciseCoverage", { callCount: false, detailed: true });
  return async () => {
    if (page.isClosed()) return;
    const { result } = await cdp.send("Profiler.takePreciseCoverage");
    save(result);
  };
}

/** Starts collecting for every page of the context; the returned function saves what is still pending. */
export async function collectCoverage(context: BrowserContext): Promise<() => Promise<void>> {
  if (!dir) return async () => undefined;
  mkdirSync(dir, { recursive: true });
  const takes: (() => Promise<void>)[] = [];

  const watch = (page: Page) => {
    const recording = record(page);
    const take = () => recording.then((save) => save()).catch(() => undefined);
    takes.push(take);
    // The browser forgets what a document ran once the page loads another one, so save it before the tests
    // navigate. (A load the app starts by itself, like the one after signing out, is not caught: that code is
    // then reported as not run, never the other way round.)
    const goto = page.goto.bind(page);
    page.goto = async (...args) => {
      await take();
      return goto(...args);
    };
    const reload = page.reload.bind(page);
    page.reload = async (...args) => {
      await take();
      return reload(...args);
    };
  };
  context.pages().forEach(watch);
  context.on("page", watch);

  return async () => {
    for (const take of takes) await take();
  };
}
