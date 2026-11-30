import { day, dialog, expect, test } from "./fixtures";

test.describe("the built app", () => {
  test("the server reports its health and serves the web app with the right caching", async ({ request }) => {
    const health = await request.get("/api/health");
    expect(health.status()).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true, storage: "fs" });

    const index = await request.get("/");
    expect(index.headers()["content-type"]).toContain("text/html");
    expect(index.headers()["cache-control"]).toBe("no-cache");
    const html = await index.text();
    expect(html).toContain('<div id="root">');

    // Any address that is not a file is the single-page app (the browser router takes over)...
    const deep = await request.get("/tickets?scope=mine");
    expect(deep.status()).toBe(200);
    expect(await deep.text()).toBe(html);

    // ...hashed bundles may be cached forever, the rest is revalidated.
    const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
    expect(script).toBeTruthy();
    const bundle = await request.get(script!);
    expect(bundle.status()).toBe(200);
    expect(bundle.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
    const manifest = await request.get("/manifest.webmanifest");
    expect(manifest.status()).toBe(200);
    expect(manifest.headers()["cache-control"]).toBe("no-cache");
    expect((await manifest.json()).name).toBeTruthy();

    // Unknown API addresses never fall back to the web app.
    const unknown = await request.get("/api/no-such-thing");
    expect(unknown.status()).toBe(401);
    expect(await unknown.json()).toMatchObject({ error: "unauthorized" });
  });

  test("the session cookie is not readable by scripts", async ({ page, farm, context }) => {
    await page.goto("/");
    const cookie = (await context.cookies()).find((c) => c.name === "sierra_session");
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });
    expect(await page.evaluate(() => document.cookie)).not.toContain("sierra_session");
    expect(farm.orgId).toBeTruthy();
  });

  test("when the first request fails the app says so and recovers on retry", async ({ page, farm }) => {
    let fail = true;
    await page.route("**/api/me", (route) => (fail ? route.abort() : route.continue()));
    await page.goto("/");
    await expect(page.getByRole("alert")).toContainText("Could not load your data.");

    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /, Olga$/ })).toBeVisible();
    expect(farm.orgId).toBeTruthy();
  });
});

test.describe("dashboard, search and notifications", () => {
  test("the dashboard counts my tickets and overdue ones and lists what is assigned to me", async ({ page, farm }) => {
    const worker = await farm.addMember("employee");
    await farm.api.post("/tickets", { title: "Mine and late", assigneeIds: [farm.owner.id], dueDate: day(-3) });
    await farm.api.post("/tickets", { title: "Mine for later", assigneeIds: [farm.owner.id], dueDate: day(10) });
    await farm.api.post("/tickets", { title: "Not mine", assigneeIds: [worker.id], priority: "urgent" });
    await page.goto("/");

    const main = page.getByRole("main");
    await expect(main.getByRole("link", { name: "2 My tickets" })).toBeVisible();
    await expect(main.getByRole("link", { name: "1 Overdue" })).toBeVisible();
    await expect(main.getByRole("link", { name: "1 Urgent and high" })).toBeVisible();
    await expect(main.getByRole("link", { name: "3 All open" })).toBeVisible();
    await expect(main.getByRole("link", { name: /Mine and late/ }).first()).toContainText("3 days overdue");
    await expect(main.getByRole("link", { name: /Mine for later/ }).first()).toBeVisible();

    // The counter leads to the matching filtered list.
    await main.getByRole("link", { name: "1 Overdue" }).click();
    await expect(page).toHaveURL(/\/tickets\?due=overdue$/);
    await expect(page.getByRole("heading", { level: 1, name: "Tickets" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: /Mine and late/ })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: /Mine for later/ })).toHaveCount(0);
  });

  test("search finds tickets, machines and contacts and opens the chosen one", async ({ page, farm }) => {
    const machine = await farm.api.post("/assets", { kind: "machine", name: "John Deere 6155R", type: "tractor" });
    await farm.api.post("/tickets", { title: "Deere needs new tyres" });
    await farm.api.post("/contacts", { name: "Deere Dealer Poznań", category: "dealer" });
    await page.goto("/");

    await page.getByRole("button", { name: /^Search/ }).filter({ visible: true }).click();
    const palette = dialog(page, "Search");
    await palette.getByRole("textbox", { name: "Search" }).fill("deere");
    await expect(palette.getByRole("button", { name: /Deere needs new tyres/ })).toBeVisible();
    await expect(palette.getByRole("button", { name: /Deere Dealer Poznań/ })).toBeVisible();

    await palette.getByRole("button", { name: /John Deere 6155R/ }).click();
    await expect(page).toHaveURL(new RegExp(`/assets/${machine.id}$`));
    await expect(page.getByRole("heading", { level: 1, name: "John Deere 6155R" })).toBeVisible();
  });

  test("being assigned a ticket raises a notification that opens the ticket and can be marked as read", async ({ page, farm }) => {
    const worker = await farm.addMember("employee");
    await farm.api.post("/tickets", { title: "Feed the cows", assigneeIds: [worker.id] });
    const wanda = await farm.signInAs(worker);

    await wanda.page.goto("/");
    await expect(wanda.page.getByRole("link", { name: "Notifications (1)" }).filter({ visible: true })).toBeVisible();
    await wanda.page.goto("/notifications");
    const item = wanda.page.getByRole("main").getByRole("button", { name: /assigned you a ticket/ });
    await expect(item).toContainText("Feed the cows");
    await expect(item).toHaveAccessibleName(/Unread$/);

    await item.click();
    await expect(dialog(wanda.page, /Feed the cows/)).toBeVisible();
    await dialog(wanda.page, /Feed the cows/).getByRole("button", { name: "Back" }).click();

    await wanda.page.goto("/notifications");
    await expect(wanda.page.getByRole("link", { name: "Notifications", exact: true }).filter({ visible: true })).toBeVisible();
    await expect(wanda.page.getByRole("main").getByRole("button", { name: /assigned you a ticket/ })).not.toHaveAccessibleName(/Unread$/);
    expect((await wanda.api.get("/notifications")).every((n: { readAt: string | null }) => n.readAt)).toBe(true);

    // The owner did it themselves, so they are not notified.
    await page.goto("/notifications");
    await expect(page.getByText("No notifications")).toBeVisible();
  });
});
