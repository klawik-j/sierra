import { HttpError } from "../../core/errors.js";

/**
 * Runs at most `active` tasks at a time; up to `queued` more wait their turn, beyond that the caller is told to come back.
 * The server is small: reading images holds memory and the network while it runs.
 */
export function limiter(active: number, queued: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (running >= active) {
      if (waiting.length >= queued) throw new HttpError(503, "satellite_busy", "Too many satellite images are being read; try again in a moment");
      // The task that finishes hands its place straight to this one.
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else running++;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

/** Concurrent requests for the same key share one run. */
export function shared<T>() {
  const inFlight = new Map<string, Promise<T>>();
  return (key: string, task: () => Promise<T>) => {
    let p = inFlight.get(key);
    if (!p) {
      p = task().finally(() => inFlight.delete(key));
      inFlight.set(key, p);
    }
    return p;
  };
}

/** Images that could not be read: after two failures in a row they are left alone for a while. */
export const failures = new Map<string, { count: number; at: number }>();
const FAILURE_PAUSE_MS = 15 * 60_000;
export const failedRecently = (key: string) => {
  const f = failures.get(key);
  return !!f && f.count >= 2 && Date.now() - f.at < FAILURE_PAUSE_MS;
};
/** For tests. */
export const clearFailures = () => failures.clear();
