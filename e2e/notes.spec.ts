import { dialog, expect, quickAdd, test } from "./fixtures";

test.describe("notes", () => {
  test("a quick note is private until it is shared; shared notes reach the rest of the farm", async ({ page, farm }) => {
    const worker = await farm.addMember("employee");
    await page.goto("/notes");
    await page.getByRole("textbox", { name: "New note" }).fill("Order seed potatoes before March");
    await page.getByRole("button", { name: "Save note" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Note saved" })).toBeVisible();
    const card = page.getByRole("article").filter({ hasText: "Order seed potatoes before March" });
    await expect(card).toContainText("Private");

    const wanda = await farm.signInAs(worker);
    await wanda.page.goto("/notes");
    await expect(wanda.page.getByRole("heading", { level: 1, name: "Notes" })).toBeVisible();
    await expect(wanda.page.getByText("Order seed potatoes before March")).toHaveCount(0);

    // Open it, give it a title and share it.
    await card.getByRole("button", { name: /Order seed potatoes/ }).click();
    const form = dialog(page, "Note");
    await form.getByLabel("Title (optional)").fill("Spring shopping");
    await form.getByRole("switch", { name: /^Visible to the whole farm/ }).check({ force: true });
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toBeHidden();
    await expect(page.getByRole("article").filter({ hasText: "Spring shopping" })).toContainText("Shared");

    await wanda.page.reload();
    await expect(wanda.page.getByRole("article").filter({ hasText: "Spring shopping" })).toContainText("Order seed potatoes before March");
    expect(await farm.api.get("/notes")).toMatchObject([{ title: "Spring shopping", body: "Order seed potatoes before March", shared: true }]);
  });

  test("a note is turned into a ticket whose title is the note's first line", async ({ page, farm }) => {
    await page.goto("/");
    await quickAdd(page, "Note");
    const form = dialog(page, "New note");
    await form.getByRole("textbox", { name: /^Note/ }).fill("Ursus knocks at high revs\nFront left, check the wheel bearing");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toBeHidden();

    await page.goto("/notes");
    await page.getByRole("button", { name: /Ursus knocks at high revs/ }).click();
    await dialog(page, "Note").getByRole("button", { name: "Turn into a ticket" }).click();

    const drawer = dialog(page, /Ursus knocks at high revs/);
    await expect(drawer.getByRole("heading", { name: "Ursus knocks at high revs" })).toBeVisible();
    await expect(drawer.getByText("Front left, check the wheel bearing")).toBeVisible();

    const tickets = await farm.api.get("/tickets");
    expect(tickets).toMatchObject([{ title: "Ursus knocks at high revs", status: "todo" }]);
    expect((await farm.api.get("/notes"))[0].ticketId).toBe(tickets[0].id);
  });

  test("a note can be deleted by its author", async ({ page, farm }) => {
    await farm.api.post("/notes", { body: "Scrap this thought" });
    await page.goto("/notes");
    await page.getByRole("button", { name: /Scrap this thought/ }).click();
    await dialog(page, "Note").getByRole("button", { name: "Delete" }).click();
    await dialog(page).getByRole("button", { name: "Delete" }).click();

    await expect(page.getByText("Scrap this thought")).toHaveCount(0);
    expect(await farm.api.get("/notes")).toHaveLength(0);
  });
});
