import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { day, dialog, expect, nextMonday, open, quickAdd, test } from "./fixtures";

/** Downloads the payroll sheet of the period on screen and splits it into rows of cells. */
async function exportSheet(page: Page, button: string, separator: string) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: button }).click()]);
  const text = await readFile(await download.path(), "utf8");
  expect(text.startsWith("\ufeff"), "starts with a byte order mark, so spreadsheets read the Polish letters").toBe(true);
  expect(text.endsWith("\r\n")).toBe(true);
  const rows = text.slice(1).trimEnd().split("\r\n").map((line) => line.split(separator));
  return { name: download.suggestedFilename(), rows, row: (first: string) => rows.find((r) => r[0] === `"${first}"`) };
}

/** An entry of the "Who is away" list. */
const away = (page: Page, who: string, kind: "Vacation" | "Sick leave") => page.getByRole("main").getByRole("listitem").filter({ hasText: who }).filter({ hasText: kind });

test.describe("work time", () => {
  test("today's hours are logged from the New menu, shown on the dashboard and corrected later", async ({ page, farm, isMobile }) => {
    await page.goto("/");
    await quickAdd(page, "Working hours");
    const form = dialog(page, "My day");
    await expect(form.getByRole("radio", { name: "Work" })).toBeChecked();
    await expect(form.locator('input[type="date"]')).toHaveValue(day(0));
    await form.getByRole("button", { name: "6 h", exact: true }).click();
    await form.getByRole("textbox", { name: /^Note/ }).fill("Fencing the lower field");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Hours saved" })).toBeVisible();

    const today = page.getByRole("main").locator("div", { has: page.getByText("Today", { exact: true }) }).last();
    await expect(today.getByText("6 h", { exact: true })).toBeVisible();
    let saved = await farm.api.get(`/worktime?from=${day(0)}&to=${day(0)}`);
    expect(saved.days).toHaveLength(1);
    expect(saved.days[0]).toMatchObject({ userId: farm.owner.id, date: day(0), kind: "work", minutes: 360, note: "Fencing the lower field" });

    // Correct it: seven and a half hours, typed the Polish way.
    await page.getByRole("main").getByRole("button", { name: "Change" }).click();
    await dialog(page, "My day").getByPlaceholder("8", { exact: true }).fill("7,5");
    await dialog(page, "My day").getByRole("button", { name: "Save" }).click();
    await expect(today.getByText("7.5 h", { exact: true })).toBeVisible();
    saved = await farm.api.get(`/worktime?from=${day(0)}&to=${day(0)}`);
    expect(saved.days).toHaveLength(1);
    expect(saved.days[0].minutes).toBe(450);

    // The team table shows the same number for today.
    await open(page, "Work time", isMobile);
    await expect(page.getByRole("button", { name: /^Olga Owner, .+: 7 h 30 min$/ })).toHaveText("7.5");
  });

  test("time on a ticket is added from the day's dialog, listed with the day, and leads to the ticket", async ({ page, farm }) => {
    const ticket = await farm.api.post("/tickets", { title: "Mend the gate", assigneeIds: [farm.owner.id] });
    await page.goto("/");
    await quickAdd(page, "Working hours");
    const form = dialog(page, "My day");
    await expect(form.getByText("No time logged on any ticket yet.")).toBeVisible();

    await form.getByRole("button", { name: "Add time on a ticket" }).click();
    await dialog(page, "Add time on a ticket").getByRole("radio", { name: /Mend the gate/ }).click();
    await form.getByRole("textbox", { name: "Hours", exact: true }).fill("1,5");
    await form.getByRole("button", { name: "Add", exact: true }).click();

    const logged = form.getByRole("button", { name: /Mend the gate/ });
    await expect(logged).toContainText("1 h 30 min");
    await expect(form.getByText("No time logged on any ticket yet.")).toBeHidden();
    const saved = await farm.api.get(`/worktime?from=${day(0)}&to=${day(0)}`);
    expect(saved.ticketTime).toHaveLength(1);
    expect(saved.ticketTime[0]).toMatchObject({ userId: farm.owner.id, date: day(0), ticketId: ticket.id, minutes: 90 });
    // Ticket time does not count as the day's hours.
    expect(saved.days).toHaveLength(0);

    await logged.click();
    await expect(dialog(page, /Mend the gate/).getByRole("heading", { name: "Mend the gate" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "My day" })).toBeHidden();
  });

  test("a vacation is booked as a range that skips the weekend and the team sees who is away", async ({ page, farm }) => {
    const worker = await farm.addMember("employee");
    const colleague = await farm.addMember("employee", "Marek Mate");
    const monday = nextMonday(7);
    const from = day(monday);
    const to = day(monday + 8); // Monday to the Tuesday of the following week

    const wanda = await farm.signInAs(worker);
    await wanda.page.goto("/worktime");
    await wanda.page.getByRole("button", { name: "Report leave" }).click();
    const form = dialog(wanda.page, "My day");
    await expect(form.getByRole("radio", { name: "Vacation" })).toBeChecked();
    await form.getByLabel("From").fill(from);
    await form.getByLabel("To").fill(to);
    await expect(form.getByText(/· 7 days$/)).toBeVisible();
    await form.getByRole("textbox", { name: /^Note/ }).fill("Family trip");
    await form.getByRole("button", { name: /^Save/ }).click();
    await expect(wanda.page.getByRole("status").filter({ hasText: "Vacation saved" })).toBeVisible();
    await expect(away(wanda.page, "You", "Vacation")).toContainText("7 days");

    const saved = await farm.api.get(`/worktime?from=${from}&to=${to}&userId=${worker.id}`);
    expect(saved.days.map((d: { date: string }) => d.date)).toEqual([0, 1, 2, 3, 4, 7, 8].map((n) => day(monday + n)));
    expect(saved.days.every((d: { kind: string; minutes: number; note: string }) => d.kind === "vacation" && d.minutes === 0 && d.note === "Family trip")).toBe(true);

    // The owner is told and sees it; a colleague sees the dates as well.
    await page.goto("/notifications");
    await expect(page.getByRole("main").getByRole("button", { name: /Wanda Worker/ }).first()).toContainText("vacation");
    await page.goto("/worktime");
    await expect(away(page, "Wanda Worker", "Vacation")).toContainText("7 days");

    const marek = await farm.signInAs(colleague);
    await marek.page.goto("/worktime");
    await expect(away(marek.page, "Wanda Worker", "Vacation")).toContainText("7 days");
    await expect(marek.page.getByText("Family trip")).toBeHidden();
  });

  test("sick leave is visible to the person and the managers, never to colleagues", async ({ page, farm }) => {
    const worker = await farm.addMember("employee");
    const colleague = await farm.addMember("employee", "Marek Mate");
    const monday = nextMonday(7);
    const wanda = await farm.signInAs(worker);
    await wanda.api.post("/absences", { userId: worker.id, kind: "sick", from: day(monday), to: day(monday + 1) });

    await wanda.page.goto("/worktime");
    await expect(away(wanda.page, "You", "Sick leave")).toContainText("2 days");
    await page.goto("/worktime");
    await expect(away(page, "Wanda Worker", "Sick leave")).toContainText("2 days");

    const marek = await farm.signInAs(colleague);
    await marek.page.goto("/worktime");
    await expect(marek.page.getByRole("heading", { name: "Who is away" })).toBeVisible();
    await expect(marek.page.getByText("Nobody has leave planned in the coming weeks.")).toBeVisible();
    await expect(away(marek.page, "Wanda Worker", "Sick leave")).toHaveCount(0);
  });

  test("employees see only their own hours; managers see the whole team", async ({ page, farm }) => {
    const worker = await farm.addMember("employee");
    await farm.api.put(`/worktime/${farm.owner.id}/${day(0)}`, { minutes: 480 });
    const wanda = await farm.signInAs(worker);
    await wanda.api.put(`/worktime/${worker.id}/${day(0)}`, { minutes: 300 });

    await page.goto("/worktime");
    await expect(page.getByRole("radiogroup", { name: "View" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Olga Owner, .+: 8 h$/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Wanda Worker, .+: 5 h$/ })).toBeVisible();

    await wanda.page.goto("/worktime");
    await expect(wanda.page.getByText("Record your working hours, vacations and sick leave.")).toBeVisible();
    await expect(wanda.page.getByRole("radiogroup", { name: "View" })).toHaveCount(0);
    await expect(wanda.page.getByRole("main").getByText("5 h", { exact: true }).first()).toBeVisible();
    await expect(wanda.page.getByText("Olga Owner")).toHaveCount(0);
    await expect(wanda.page.getByRole("main").getByText("8 h", { exact: true })).toHaveCount(0);
  });

  test("the payroll sheet has each person's hours and leave for the period, in the format of the chosen language", async ({ page, farm }) => {
    const worker = await farm.addMember("employee");
    const today = day(0);
    await farm.api.put(`/worktime/${farm.owner.id}/${today}`, { minutes: 450 });
    await farm.api.put(`/worktime/${worker.id}/${today}`, { kind: "sick" });

    // English: commas between cells, a decimal point.
    await page.goto("/worktime");
    await expect(page.getByRole("button", { name: /^Olga Owner, .+: 7 h 30 min$/ })).toBeVisible();
    let sheet = await exportSheet(page, "Export to spreadsheet", ",");
    expect(sheet.name).toMatch(/^work-time-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/);
    let header = sheet.rows[0]!;
    expect(header[0]).toBe('"Person"');
    expect(header.slice(-3)).toEqual(['"Total (hours)"', '"Vacation (days)"', '"Sick leave (days)"']);
    expect(header).toHaveLength(7 + 4);
    let column = header.indexOf(`"${today}"`);
    expect(column, "this week's sheet has a column for today").toBeGreaterThan(0);
    expect(sheet.rows).toHaveLength(4);
    expect([sheet.row("Olga Owner")![column], ...sheet.row("Olga Owner")!.slice(-3)]).toEqual(["7.5", "7.5", "0", "0"]);
    expect([sheet.row("Wanda Worker")![column], ...sheet.row("Wanda Worker")!.slice(-3)]).toEqual(['"S"', "0", "0", "1"]);
    expect([sheet.row("Total")![column], ...sheet.row("Total")!.slice(-3)]).toEqual(["7.5", "7.5", "0", "1"]);
    // Every other day of the week is empty for both people.
    expect(sheet.row("Olga Owner")!.filter((cell) => cell === "")).toHaveLength(6);

    // Polish: semicolons, a decimal comma, Polish headings and leave code.
    await farm.api.patch("/api/me", { name: farm.owner.name, locale: "pl" });
    await page.reload();
    sheet = await exportSheet(page, "Eksport do arkusza", ";");
    expect(sheet.name).toMatch(/^czas-pracy-.+\.csv$/);
    header = sheet.rows[0]!;
    expect([header[0], ...header.slice(-3)]).toEqual(['"Osoba"', '"Razem (godz.)"', '"Urlop (dni)"', '"Choroba (dni)"']);
    column = header.indexOf(`"${today}"`);
    expect([sheet.row("Olga Owner")![column], ...sheet.row("Olga Owner")!.slice(-3)]).toEqual(["7,5", "7,5", "0", "0"]);
    expect([sheet.row("Wanda Worker")![column], ...sheet.row("Wanda Worker")!.slice(-3)]).toEqual(['"Ch"', "0", "0", "1"]);
    expect([sheet.row("Razem")![column], ...sheet.row("Razem")!.slice(-3)]).toEqual(["7,5", "7,5", "0", "1"]);
  });

  test("a manager moves between day, week and month and corrects someone else's day from the table", async ({ page, farm }) => {
    const worker = await farm.addMember("employee");
    const wanda = await farm.signInAs(worker);
    await wanda.api.put(`/worktime/${worker.id}/${day(0)}`, { minutes: 480 });
    await page.goto("/worktime");
    const period = page.getByRole("radiogroup", { name: "Period" });
    const cell = page.getByRole("button", { name: /^Wanda Worker, .+: 8 h$/ });
    await expect(cell).toBeVisible();

    await period.getByRole("radio", { name: "Month" }).click();
    await expect(period.getByRole("radio", { name: "Month" })).toBeChecked();
    await expect(cell).toBeVisible();
    await page.getByRole("button", { name: "Previous period" }).click();
    await expect(cell).toHaveCount(0);
    await page.getByRole("button", { name: "Next period" }).click();
    await expect(cell).toBeVisible();
    // The day view is a list of people, not a table.
    await period.getByRole("radio", { name: "Day" }).click();
    await expect(page.getByRole("button", { name: "Wanda Worker 8 h", exact: true })).toBeVisible();

    // Correct the employee's day; they can see who did it.
    await period.getByRole("radio", { name: "Week" }).click();
    await cell.click();
    const form = dialog(page);
    await expect(form.locator('input[type="date"]')).toHaveValue(day(0));
    await form.getByRole("button", { name: "6 h", exact: true }).click();
    await form.getByRole("textbox", { name: /^Note/ }).fill("Left early");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: /^Wanda Worker, .+: 6 h$/ })).toBeVisible();
    const [saved] = (await wanda.api.get(`/worktime?from=${day(0)}&to=${day(0)}`)).days;
    expect(saved).toMatchObject({ userId: worker.id, minutes: 360, note: "Left early", updatedBy: farm.owner.id });
  });
});
