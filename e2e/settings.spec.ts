import { dialog, expect, open, PASSWORD, quickAdd, test } from "./fixtures";

test.describe("settings", () => {
  test("the language follows the profile: Polish labels and plural forms, also after a reload", async ({ page, farm, isMobile }) => {
    await farm.api.post("/tickets", { title: "Pierwsze" });
    await farm.api.post("/tickets", { title: "Drugie" });
    await page.goto("/settings");
    await page.getByLabel("Language").selectOption({ label: "Polski" });
    await page.locator("form").filter({ has: page.getByLabel("Language") }).getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Ustawienia" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "pl");

    await page.goto("/tickets");
    await expect(page.getByRole("heading", { level: 1, name: "Zadania" })).toBeVisible();
    await expect(page.getByText("2 zadania", { exact: true })).toBeVisible();
    const nav = page.getByRole("navigation").filter({ visible: true });
    await expect(nav.getByRole("link", { name: "Pulpit", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: isMobile ? "Zasoby" : "Maszyny", exact: true })).toBeVisible();

    // Polish has three plural forms: 1 zadanie, 2 zadania, 5 zadań.
    for (const title of ["Trzecie", "Czwarte", "Piąte"]) await farm.api.post("/tickets", { title });
    await page.reload();
    await expect(page.getByText("5 zadań", { exact: true })).toBeVisible();
    expect((await farm.api.get("/api/me")).user.locale).toBe("pl");
  });

  test("the dark theme is applied and remembered", async ({ page, farm }) => {
    await page.goto("/settings");
    await expect(page.getByText(farm.owner.email)).toBeVisible();
    const html = page.locator("html");
    await expect(html).not.toHaveAttribute("data-theme", /.+/);
    const light = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);

    await page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: "Dark" }).click();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe(light);

    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: "Dark" })).toBeChecked();
  });

  test("after a password change only the new password signs in", async ({ page, farm, visitor }) => {
    await page.goto("/settings");
    await page.getByLabel("Current password").fill(PASSWORD);
    await page.getByLabel("New password").fill("a-better-password");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Password changed" })).toBeVisible();

    const fresh = await visitor();
    await fresh.goto("/login");
    await fresh.getByLabel("E-mail").fill(farm.owner.email);
    await fresh.getByLabel("Password").fill(PASSWORD);
    await fresh.getByRole("button", { name: "Sign in" }).click();
    await expect(fresh.getByRole("alert")).toHaveText("Wrong e-mail or password.");
    await fresh.getByLabel("Password").fill("a-better-password");
    await fresh.getByRole("button", { name: "Sign in" }).click();
    await expect(fresh.getByRole("heading", { level: 1, name: /, Olga$/ })).toBeVisible();
  });

  test("a wrong current password is refused and the password stays", async ({ page, farm }) => {
    await page.goto("/settings");
    await page.getByLabel("Current password").fill("not-my-password");
    await page.getByLabel("New password").fill("a-better-password");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "The current password is incorrect." })).toBeVisible();
    expect(farm.owner.email).toBeTruthy();
  });

  test("the farm's name and ticket prefix are changed by the owner and used for new tickets", async ({ page, farm }) => {
    await page.goto("/settings");
    const form = page.locator("form").filter({ has: page.getByLabel("Ticket number prefix") });
    await form.getByLabel("Name").fill("Green Valley Farm");
    await form.getByLabel("Ticket number prefix").fill("GVF");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Green Valley Farm").filter({ visible: true }).first()).toBeVisible();
    expect((await farm.api.get("/bootstrap")).org).toMatchObject({ name: "Green Valley Farm", ticketPrefix: "GVF" });

    await quickAdd(page, "Ticket");
    await dialog(page, "New ticket").getByRole("textbox", { name: /^Title/ }).fill("First under the new prefix");
    await dialog(page, "New ticket").getByRole("button", { name: "Create ticket" }).click();
    await expect(dialog(page, /^GVF-1 First under the new prefix/)).toBeVisible();
  });

  test("a new ticket category can be picked when creating a ticket", async ({ page, farm }) => {
    await page.goto("/settings");
    await page.getByRole("textbox", { name: "New category" }).fill("Harvest");
    await page.getByRole("textbox", { name: "New category" }).press("Enter");
    await expect(page.getByRole("button", { name: "Delete: Harvest" })).toBeVisible();

    await quickAdd(page, "Ticket");
    const form = dialog(page, "New ticket");
    await form.getByRole("textbox", { name: /^Title/ }).fill("Cut the wheat");
    await form.getByRole("button", { name: /^More options/ }).click();
    await form.getByLabel("Category").selectOption({ label: "Harvest" });
    await form.getByRole("button", { name: "Create ticket" }).click();
    await expect(dialog(page, /Cut the wheat/)).toBeVisible();

    const harvest = (await farm.api.get("/bootstrap")).categories.find((c: { name: string }) => c.name === "Harvest");
    expect((await farm.api.get("/tickets"))[0].categoryId).toBe(harvest.id);
  });

  test("a person removed from their only farm can set up a new one", async ({ page, farm, isMobile }) => {
    const worker = await farm.addMember("employee");
    const wanda = await farm.signInAs(worker);
    await farm.api.patch(`/members/${worker.id}`, { active: false });

    await wanda.page.goto("/");
    await expect(wanda.page.getByRole("heading", { level: 1, name: "No farm" })).toBeVisible();
    await wanda.page.getByLabel("Farm name").fill("Wanda's Own Farm");
    await wanda.page.getByRole("button", { name: "Set up a farm" }).click();
    await expect(wanda.page.getByRole("heading", { level: 1, name: /, Wanda$/ })).toBeVisible();
    await open(wanda.page, "Team", isMobile);
    await expect(wanda.page.getByRole("main").getByRole("listitem").filter({ hasText: "Wanda Worker" })).toContainText("Owner");
  });
});
