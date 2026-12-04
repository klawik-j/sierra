import { randomUUID } from "node:crypto";
import { test as base, expect, type APIRequestContext, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { collectCoverage } from "./coverage";

export { expect };

export const PASSWORD = "password1";
/** The API refuses mutating requests without this header (CSRF protection). */
const HEADERS = { "x-requested-with": "e2e" };
const TIME_ZONE = "Europe/Warsaw";

/** Calendar day in the farm's time zone, `offset` days from today, as `YYYY-MM-DD`. */
export function day(offset = 0) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE }).format(new Date());
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

/** The next Monday that is at least `minDaysAhead` days away, so a range has a known shape. */
export function nextMonday(minDaysAhead = 1) {
  for (let offset = minDaysAhead; ; offset++) {
    if (new Date(`${day(offset)}T00:00:00Z`).getUTCDay() === 1) return offset;
  }
}

/** A small valid PNG (48×36, green), enough for the server to make previews from. */
export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAADAAAAAkCAIAAABAJy5dAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAM0lEQVRYw+3OQQkAAAgEsMvl21p2t4bCYAGWmj4lQkJCQkJCQkJCQkJCQkJCQkJCQp9CCy23npsSI/VcAAAAAElFTkSuQmCC",
  "base64",
);
export const photo = (name = "photo.png") => ({ name, mimeType: "image/png", buffer: PNG });

/** Calls the farm's API directly. Used to prepare data a test needs but is not about. */
export class Api {
  constructor(
    private readonly request: APIRequestContext,
    readonly orgId = "",
  ) {}

  private url(path: string) {
    return path.startsWith("/api/") ? path : `/api/o/${this.orgId}${path}`;
  }

  private async send<T>(method: "get" | "post" | "put" | "patch" | "delete", path: string, data?: unknown): Promise<T> {
    const res = await this.request[method](this.url(path), { headers: HEADERS, data });
    if (!res.ok()) throw new Error(`${method.toUpperCase()} ${this.url(path)} -> ${res.status()} ${await res.text()}`);
    return (await res.json()) as T;
  }

  get = <T = any>(path: string) => this.send<T>("get", path);
  post = <T = any>(path: string, data: unknown = {}) => this.send<T>("post", path, data);
  put = <T = any>(path: string, data: unknown = {}) => this.send<T>("put", path, data);
  patch = <T = any>(path: string, data: unknown = {}) => this.send<T>("patch", path, data);
  delete = <T = any>(path: string) => this.send<T>("delete", path);
}

export interface Person {
  id: string;
  name: string;
  email: string;
  role: "owner" | "admin" | "employee";
}

export interface Session {
  context: BrowserContext;
  page: Page;
  api: Api;
}

/** A farm of its own for every test: tests never see each other's data and can run in parallel. */
export interface Farm {
  name: string;
  orgId: string;
  owner: Person;
  /** API access as the owner (shares the session of the test's `page`). */
  api: Api;
  /** Creates an account in the farm. */
  addMember(role: "admin" | "employee", name?: string): Promise<Person>;
  /** Opens a second browser signed in as that person. */
  signInAs(person: Person): Promise<Session>;
}

const unique = () => randomUUID().slice(0, 8);
export const newEmail = (label = "user") => `${label}-${unique()}@example.com`;

export const test = base.extend<{ farm: Farm; coverage: void; visitor: () => Promise<Page> }>({
  // Every browser context a test opens reports which code it ran (only when coverage is being collected).
  coverage: [
    async ({ context }, use) => {
      const stop = await collectCoverage(context);
      await use();
      await stop();
    },
    { auto: true },
  ],

  // A separate browser that is not signed in: someone opening a link, or signing in on another device.
  visitor: async ({ browser }, use) => {
    const stops: (() => Promise<void>)[] = [];
    await use(async () => {
      const context = await browser.newContext();
      const stop = await collectCoverage(context);
      stops.push(async () => {
        await stop();
        await context.close();
      });
      return context.newPage();
    });
    for (const stop of stops) await stop();
  },

  farm: async ({ page, browser }, use) => {
    const name = `Test Farm ${unique()}`;
    const owner: Person = { id: "", name: "Olga Owner", email: newEmail("owner"), role: "owner" };
    const anonymous = new Api(page.request);
    await anonymous.post("/api/auth/register", { email: owner.email, password: PASSWORD, name: owner.name, orgName: name, locale: "en" });
    const me = await anonymous.get("/api/me");
    owner.id = me.user.id;
    const orgId: string = me.memberships[0].orgId;
    const api = new Api(page.request, orgId);
    const stops: (() => Promise<void>)[] = [];

    await use({
      name,
      orgId,
      owner,
      api,
      async addMember(role, personName = role === "admin" ? "Adam Admin" : "Wanda Worker") {
        const email = newEmail(role);
        const { userId } = await api.post("/members", { email, name: personName, password: PASSWORD, role });
        return { id: userId, name: personName, email, role };
      },
      async signInAs(person) {
        const context = await browser.newContext();
        const stop = await collectCoverage(context);
        stops.push(async () => {
          await stop();
          await context.close();
        });
        await new Api(context.request).post("/api/auth/login", { email: person.email, password: PASSWORD });
        return { context, page: await context.newPage(), api: new Api(context.request, orgId) };
      },
    });

    for (const stop of stops) await stop();
  },
});

// ---- Moving around: the phone has a bottom bar and a "More" screen, the desktop a sidebar ----

type Screen = "Dashboard" | "Tickets" | "Work time" | "Machines" | "Buildings" | "Fields" | "Crops" | "Crop rotation" | "Products" | "Stock" | "Records" | "Economics" | "Notes" | "Contacts" | "Team" | "Notifications" | "Settings";

/** Screens whose heading says more than their name in the navigation. */
const headings: Partial<Record<Screen, string>> = { Crops: "Crops and treatments", Records: "Records and reports" };

const mainNav = (page: Page) => page.getByRole("navigation", { name: "Main navigation" });

/** Goes to a screen the way a person would, and waits for its heading. */
export async function open(page: Page, screen: Screen, isMobile: boolean) {
  if (!isMobile) {
    if (screen === "Settings") await page.getByRole("complementary").getByRole("link", { name: /Settings$/ }).click();
    else if (screen === "Notifications") await page.getByRole("complementary").getByRole("link", { name: /^Notifications/ }).click();
    else await mainNav(page).getByRole("link", { name: screen, exact: true }).click();
  } else if (screen === "Dashboard" || screen === "Tickets" || screen === "Notes") {
    await mainNav(page).getByRole("link", { name: screen, exact: true }).click();
  } else if (screen === "Machines") {
    await mainNav(page).getByRole("link", { name: "Assets", exact: true }).click();
  } else if (screen === "Notifications") {
    await page.getByRole("banner").getByRole("link", { name: /^Notifications/ }).click();
  } else {
    await mainNav(page).getByRole("link", { name: "More", exact: true }).click();
    await page.getByRole("main").getByRole("link", { name: new RegExp(`^${screen}`) }).click();
  }
  if (screen !== "Dashboard") await expect(page.getByRole("heading", { level: 1, name: headings[screen] ?? screen, exact: true })).toBeVisible();
}

/** Opens the "New" menu (the + button on a phone, the sidebar button on a desktop) and picks an entry. */
export async function quickAdd(page: Page, entry: "Ticket" | "Treatment" | "Working hours" | "Vacation or sick leave" | "Note" | "Machine" | "Building" | "Field" | "Contact") {
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: new RegExp(`^${entry}`) }).click();
}

/** The topmost open dialog. */
export const dialog = (page: Page, name?: string | RegExp) => (name ? page.getByRole("dialog", { name }) : page.getByRole("dialog").last());

/** The brief confirmation or error message shown after an action. */
export const toast = (page: Page) => page.getByRole("status").or(page.getByRole("alert"));

/** A finger needs 44 px in both directions (AGENTS.md, rule 7). Half a pixel is forgiven: boxes are measured in fractions. */
export async function expectTapTargets(...targets: Locator[]) {
  for (const target of targets) {
    await expect(target).toBeVisible();
    const box = (await target.boundingBox())!;
    expect(Math.min(box.width, box.height), `${target}: ${box.width} × ${box.height} px`).toBeGreaterThanOrEqual(43.5);
  }
}
