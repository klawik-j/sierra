import { dialog, expect, newEmail, PASSWORD, test } from "./fixtures";

test.describe("team", () => {
  test("an account created by the owner can sign in and belongs to the farm", async ({ page, farm, visitor }) => {
    const email = newEmail("piotr");
    await page.goto("/team");
    await page.getByRole("button", { name: "Create account" }).click();
    const form = dialog(page, "Create account");
    await form.getByLabel("Full name").fill("Piotr Nowak");
    await form.getByLabel("E-mail").fill(email);
    await form.getByLabel("Temporary password").fill(PASSWORD);
    await form.getByLabel("Role").selectOption({ label: "Admin" });
    await form.getByRole("button", { name: "Create account" }).click();
    await expect(form).toBeHidden();

    const row = page.getByRole("main").getByRole("listitem").filter({ hasText: "Piotr Nowak" });
    await expect(row).toContainText("Admin");
    await expect(row).toContainText(email);

    const theirs = await visitor();
    await theirs.goto("/login");
    await theirs.getByLabel("E-mail").fill(email);
    await theirs.getByLabel("Password").fill(PASSWORD);
    await theirs.getByRole("button", { name: "Sign in" }).click();
    await expect(theirs.getByRole("heading", { level: 1, name: /, Piotr$/ })).toBeVisible();
    await expect(theirs.getByText(farm.name).filter({ visible: true }).first()).toBeVisible();
  });

  test("an invitation link lets a new person join once, with the invited role", async ({ page, farm, visitor }) => {
    await page.goto("/team");
    await page.getByRole("button", { name: "Invite by link" }).click();
    const invite = dialog(page, "Invite by link");
    await invite.getByRole("button", { name: "Create link" }).click();
    const link = await invite.getByLabel("Invitation link").inputValue();
    expect(link).toMatch(/\/invite\/[\w-]+$/);
    await invite.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("heading", { name: "Pending invitations" })).toBeVisible();

    const theirs = await visitor();
    await theirs.goto(link);
    await expect(theirs.getByRole("heading", { level: 1, name: `Join ${farm.name}` })).toBeVisible();
    await expect(theirs.getByText("Your role: Employee.")).toBeVisible();
    await theirs.getByLabel("Full name").fill("Marek Hand");
    await theirs.getByLabel("E-mail").fill(newEmail("marek"));
    await theirs.getByLabel("Password").fill(PASSWORD);
    await theirs.getByRole("button", { name: "Join" }).click();
    await expect(theirs.getByRole("heading", { level: 1, name: /, Marek$/ })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: "Marek Hand" })).toContainText("Employee");
    await expect(page.getByRole("heading", { name: "Pending invitations" })).toHaveCount(0);

    // The link is spent.
    const stranger = await visitor();
    await stranger.goto(link);
    await expect(stranger.getByText("This invitation has expired or was already used. Ask for a new link.")).toBeVisible();
  });

  test("a role is changed, and a person whose access is removed is locked out at once", async ({ page, farm }) => {
    const worker = await farm.addMember("employee");
    const wanda = await farm.signInAs(worker);
    await wanda.page.goto("/tickets");
    await expect(wanda.page.getByRole("heading", { level: 1, name: "Tickets" })).toBeVisible();

    await page.goto("/team");
    const row = page.getByRole("main").getByRole("listitem").filter({ hasText: "Wanda Worker" });
    await row.getByRole("button", { name: "Manage" }).click();
    await dialog(page, "Wanda Worker").getByLabel("Role").selectOption({ label: "Admin" });
    await dialog(page, "Wanda Worker").getByRole("button", { name: "Save" }).click();
    await expect(row).toContainText("Admin");
    expect((await farm.api.get("/bootstrap")).members.find((m: { userId: string }) => m.userId === worker.id).role).toBe("admin");

    await row.getByRole("button", { name: "Manage" }).click();
    await dialog(page, "Wanda Worker").getByRole("button", { name: "Remove access" }).click();
    await dialog(page, "Remove access?").getByRole("button", { name: "Remove access" }).click();
    await expect(row).toContainText("No access");

    await wanda.page.reload();
    await expect(wanda.page.getByRole("heading", { level: 1, name: "No farm" })).toBeVisible();
  });

  test("employees have no way to manage the team, the machine park or the farm", async ({ page, farm }) => {
    const worker = await farm.addMember("employee");
    const wanda = await farm.signInAs(worker);

    // The owner sees the controls...
    await page.goto("/team");
    await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();

    // ...the employee does not.
    await wanda.page.goto("/team");
    await expect(wanda.page.getByRole("heading", { level: 1, name: "Team" })).toBeVisible();
    await expect(wanda.page.getByRole("button", { name: "Create account" })).toHaveCount(0);
    await expect(wanda.page.getByRole("button", { name: "Invite by link" })).toHaveCount(0);
    await expect(wanda.page.getByRole("button", { name: "Manage" })).toHaveCount(0);

    await wanda.page.getByRole("button", { name: "New", exact: true }).click();
    const menu = dialog(wanda.page);
    await expect(menu.getByRole("button", { name: /^Ticket/ })).toBeVisible();
    await expect(menu.getByRole("button", { name: /^Machine/ })).toHaveCount(0);
    await expect(menu.getByRole("button", { name: /^Building/ })).toHaveCount(0);
    await expect(menu.getByRole("button", { name: /^Contact/ })).toHaveCount(0);
    await wanda.page.keyboard.press("Escape");

    await wanda.page.goto("/settings");
    await expect(wanda.page.getByRole("heading", { name: "Profile" })).toBeVisible();
    await expect(wanda.page.getByRole("heading", { name: "Farm", exact: true })).toHaveCount(0);
    await expect(wanda.page.getByRole("heading", { name: "Ticket categories" })).toHaveCount(0);
  });

  test("with restricted visibility an employee only sees tickets they reported or are assigned to", async ({ page, farm }) => {
    const worker = await farm.addMember("employee");
    await farm.api.post("/tickets", { title: "Payroll problem" });
    await farm.api.post("/tickets", { title: "Feed the cows", assigneeIds: [worker.id] });
    const wanda = await farm.signInAs(worker);
    await wanda.page.goto("/tickets");
    await expect(wanda.page.getByRole("link", { name: /Payroll problem/ })).toBeVisible();

    await page.goto("/settings");
    await page.getByRole("switch", { name: /^Employees see all tickets/ }).uncheck({ force: true });
    await page.locator("form").filter({ has: page.getByLabel("Ticket number prefix") }).getByRole("button", { name: "Save" }).click();
    await expect.poll(async () => (await farm.api.get("/bootstrap")).org.settings.employeesSeeAllTickets).toBe(false);

    await wanda.page.reload();
    await expect(wanda.page.getByRole("link", { name: /Feed the cows/ })).toBeVisible();
    await expect(wanda.page.getByRole("link", { name: /Payroll problem/ })).toHaveCount(0);
    await expect(wanda.page.getByText("1 ticket", { exact: true })).toBeVisible();
  });
});
