import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { Locale } from "@sierra/shared";
import { useFmt } from "../src/core/format";
import { LocaleProvider, useLocale, type TFn } from "../src/core/i18n";

/** Language-independent `t`: the key, followed by its variables when there are any — `invalid.min{"n":8}`. */
export const fakeT: TFn = (key, vars) => (vars ? `${key}${JSON.stringify(vars)}` : key);

export interface BrowserEnv {
  /** Value of `localStorage["sierra.locale"]`; null when nothing is stored. */
  stored?: string | null;
  /** `navigator.language`. */
  language?: string;
}

/** Runs `fn` with minimal `localStorage` and `navigator` stand-ins on `globalThis`, then puts back whatever was there. */
export function withBrowser<T>(env: BrowserEnv, fn: () => T): T {
  const stubs = {
    localStorage: { getItem: (key: string) => (key === "sierra.locale" ? (env.stored ?? null) : null) },
    navigator: { language: env.language ?? "pl-PL" },
  };
  const names = Object.keys(stubs) as (keyof typeof stubs)[];
  const originals = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  for (const name of names) Object.defineProperty(globalThis, name, { value: stubs[name], configurable: true, writable: true });
  try {
    return fn();
  } finally {
    names.forEach((name, i) => {
      const original = originals[i];
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
}

/** Renders a probe inside `LocaleProvider` and returns what `hook` gave it. */
export function renderHook<T>(hook: () => T, env: BrowserEnv): T {
  let value: { current: T } | undefined;
  const Probe = () => {
    value = { current: hook() };
    return null;
  };
  withBrowser(env, () => renderToString(createElement(LocaleProvider, null, createElement(Probe))));
  if (!value) throw new Error("the probe was not rendered");
  return value.current;
}

/** The real `t` and `useFmt()` formatters of a language. */
export const localeOf = (locale: Locale) => renderHook(() => ({ ...useLocale(), fmt: useFmt() }), { stored: locale });
