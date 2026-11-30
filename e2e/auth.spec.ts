import { expect, newEmail, open, PASSWORD, test } from "./fixtures";

test.describe("accounts", () => {
  test("a new person sets up a farm and lands on its dashboard", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
    await page.getByRole("link", { name: "Set up a farm" }).click();

    await page.getByLabel("Full name").fill("Nina Newcomer");
    await page.getByLabel("Farm name").fill("Hilltop Farm");
    await page.getByLabel("E-mail").fill(newEmail("nina"));
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page.getByRole("heading", { level: 1, name: /, Nina$/ })).toBeVisible();
    await expect(page.getByText("Hilltop Farm").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("You have no open tickets")).toBeVisible();
  });

  test("signing up with an e-mail that already has an account is refused with an explanation", async ({ page, farm, context }) => {
    await context.clearCookies();
    await page.goto("/register");
    await page.getByLabel("Full name").fill("Nina Newcomer");
    await page.getByLabel("Farm name").fill("Hilltop Farm");
    await page.getByLabel("E-mail").fill(farm.owner.email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page.getByRole("alert")).toHaveText("An account with this e-mail already exists. Sign in instead.");
    await expect(page).toHaveURL(/\/register$/);
  });

  test("signing out ends the session; signing in again returns to the page that was asked for", async ({ page, farm, isMobile }) => {
    await page.goto("/");
    await open(page, "Settings", isMobile);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

    // A protected page sends a signed-out visitor to the sign-in form and remembers where they were going.
    await page.goto("/contacts");
    await expect(page).toHaveURL(/\/login\?next=%2Fcontacts$/);

    await page.getByLabel("E-mail").fill(farm.owner.email);
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("Wrong e-mail or password.");

    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Contacts" })).toBeVisible();
    await expect(page).toHaveURL(/\/contacts$/);
  });

  test("the sign-in page can be switched to Polish and back", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

    await page.getByRole("button", { name: "Language / Język" }).click();
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Language / Język" })).toHaveText("English");
    await expect(page.locator("html")).toHaveAttribute("lang", "pl");

    await page.reload();
    await expect(page.getByRole("button", { name: "Language / Język" })).toHaveText("English");
    await page.getByRole("button", { name: "Language / Język" }).click();
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  });
});

test.describe("moving around", () => {
  test("every screen opens from the navigation", async ({ page, farm, isMobile }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: /, Olga$/ })).toBeVisible();
    for (const screen of ["Tickets", "Work time", "Machines", "Buildings", "Notes", "Contacts", "Team", "Notifications", "Settings"] as const) {
      await open(page, screen, isMobile);
    }
    await open(page, "Dashboard", isMobile);
    await expect(page.getByRole("heading", { level: 1, name: /, Olga$/ })).toBeVisible();
    await expect(page.getByText(farm.name).filter({ visible: true }).first()).toBeVisible();
  });

  test("an unknown address goes back to the dashboard", async ({ page, farm }) => {
    await page.goto("/no-such-page");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1, name: /, Olga$/ })).toBeVisible();
    expect(farm.orgId).toBeTruthy();
  });
});
