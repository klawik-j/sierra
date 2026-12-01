import type { Page } from "@playwright/test";
import { day, dialog, expect, open, photo, quickAdd, test } from "./fixtures";

const ticketLink = (page: Page, title: string) => page.getByRole("main").getByRole("link", { name: new RegExp(title) });

test.describe("tickets", () => {
  test("a ticket is created with an assignee, a machine and a due date, and shows up in the list", async ({ page, farm, isMobile }) => {
    const worker = await farm.addMember("employee");
    await farm.api.post("/assets", { kind: "machine", name: "John Deere 6155R", type: "tractor" });
    await page.goto("/");

    await quickAdd(page, "Ticket");
    const form = dialog(page, "New ticket");
    await form.getByRole("textbox", { name: /^Title/ }).fill("Replace drive belt");
    await form.getByRole("textbox", { name: /^Description/ }).fill("The main belt is worn");
    await form.getByRole("radio", { name: "High" }).click();
    await form.getByRole("button", { name: "Person" }).click();
    await dialog(page, "Assignees").getByRole("checkbox", { name: /Wanda Worker/ }).click();
    await dialog(page, "Assignees").getByRole("button", { name: "Done" }).click();
    await form.getByRole("button", { name: "Machine, building or field" }).click();
    await dialog(page, "Machines, buildings and fields").getByRole("checkbox", { name: /John Deere 6155R/ }).click();
    await dialog(page, "Machines, buildings and fields").getByRole("button", { name: "Done" }).click();
    await form.getByRole("button", { name: "Today" }).click();
    await form.getByRole("button", { name: "Create ticket" }).click();

    // The new ticket opens straight away, numbered with the farm's prefix.
    const drawer = dialog(page, /^TES-1 Replace drive belt/);
    await expect(drawer.getByRole("heading", { name: "Replace drive belt" })).toBeVisible();
    await expect(drawer.getByText("The main belt is worn")).toBeVisible();
    await expect(drawer.getByRole("combobox", { name: "Status" })).toHaveValue("todo");
    await expect(drawer.getByRole("link", { name: "John Deere 6155R" })).toBeVisible();
    await expect(drawer.getByText(worker.name).first()).toBeVisible();
    await drawer.getByRole("button", { name: "Back" }).click();
    await expect(drawer).toBeHidden();

    await open(page, "Tickets", isMobile);
    await expect(page.getByText("1 ticket", { exact: true })).toBeVisible();
    const row = ticketLink(page, "Replace drive belt");
    await expect(row).toContainText("TES-1");
    await expect(row).toContainText("High");
    await expect(row).toContainText("Today");

    const saved = await farm.api.get("/tickets");
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ title: "Replace drive belt", priority: "high", status: "todo", dueDate: day(0), assigneeIds: [worker.id] });
  });

  test("a ticket without a title is not created", async ({ page, farm }) => {
    await page.goto("/");
    await quickAdd(page, "Ticket");
    const form = dialog(page, "New ticket");
    await form.getByRole("button", { name: "Create ticket" }).click();

    await expect(form).toBeVisible();
    await expect(form.getByRole("alert")).toBeVisible();
    expect(await farm.api.get("/tickets")).toHaveLength(0);
  });

  test.describe("on the night the clocks change", () => {
    test.use({ timezoneId: "Europe/Warsaw" });

    // In Poland Sunday 28 March 2027 has 23 hours and Sunday 31 October 2027 has 25.
    for (const [night, now, tomorrow, inAWeek] of [
      ["go forward", "2027-03-27T23:30:00+01:00", "2027-03-28", "2027-04-03"],
      ["go back", "2027-10-31T00:30:00+02:00", "2027-11-01", "2027-11-07"],
    ]) {
      test(`the due-date shortcuts still mean the next day and the same day next week when the clocks ${night}`, async ({ page, farm }) => {
        await page.clock.setFixedTime(new Date(now));
        await page.goto("/");
        await quickAdd(page, "Ticket");
        const form = dialog(page, "New ticket");
        const dueDate = form.getByRole("group", { name: "Due date" }).locator("input");

        await form.getByRole("button", { name: "In a week" }).click();
        await expect(dueDate).toHaveValue(inAWeek);
        await form.getByRole("button", { name: "Tomorrow" }).click();
        await expect(dueDate).toHaveValue(tomorrow);

        await form.getByRole("textbox", { name: /^Title/ }).fill("Order seed");
        await form.getByRole("button", { name: "Create ticket" }).click();
        await expect(dialog(page, /^TES-1 Order seed/)).toBeVisible();
        expect((await farm.api.get("/tickets"))[0]).toMatchObject({ title: "Order seed", dueDate: tomorrow });
      });
    }
  });

  test("work on a ticket: status, checklist, comment and time are saved and visible to the rest of the farm", async ({ page, farm }) => {
    const { id } = await farm.api.post("/tickets", { title: "Fix the gate", checklist: ["Buy hinges"] });
    await page.goto(`/tickets?t=${id}`);
    const drawer = dialog(page, /Fix the gate/);

    await drawer.getByRole("combobox", { name: "Status" }).selectOption({ label: "In progress" });
    await expect(drawer.getByRole("combobox", { name: "Status" })).toHaveValue("in_progress");

    await drawer.getByText("Buy hinges", { exact: true }).click();
    await expect(drawer.getByRole("checkbox", { name: "Buy hinges" })).toBeChecked();
    await drawer.getByPlaceholder("Add an item…").fill("Paint it");
    await drawer.getByRole("button", { name: "Add", exact: true }).click();
    await expect(drawer.getByRole("checkbox", { name: "Paint it" })).not.toBeChecked();
    await expect(drawer.getByText("1/2", { exact: true })).toBeVisible();

    await drawer.getByRole("textbox", { name: "Comment" }).fill("Hinges are on the workbench");
    await drawer.getByRole("button", { name: "Send" }).click();
    await expect(drawer.getByText("Hinges are on the workbench")).toBeVisible();
    await expect(drawer.getByRole("textbox", { name: "Comment" })).toHaveValue("");

    await drawer.getByRole("button", { name: "Log time" }).click();
    await drawer.getByPlaceholder("Hours, e.g. 1.5").fill("1,5");
    await drawer.getByRole("textbox", { name: "What was done (optional)" }).fill("Took the old hinges off");
    await drawer.getByRole("button", { name: "Save" }).click();
    await expect(drawer.getByText("1 h 30 min", { exact: true }).first()).toBeVisible();
    await expect(drawer.getByText("Took the old hinges off")).toBeVisible();

    const saved = await farm.api.get(`/tickets/${id}`);
    expect(saved).toMatchObject({ status: "in_progress", spentMinutes: 90, checklistTotal: 2, checklistDone: 1, commentCount: 1 });
    expect(saved.comments[0].body).toBe("Hinges are on the workbench");

    // Finishing it takes it off the open list; it stays under "All".
    await drawer.getByRole("combobox", { name: "Status" }).selectOption({ label: "Done" });
    await drawer.getByRole("button", { name: "Back" }).click();
    await page.goto("/tickets");
    await expect(page.getByText("No tickets").or(page.getByText("0 tickets")).first()).toBeVisible();
    await expect(ticketLink(page, "Fix the gate")).toBeHidden();
    await page.getByRole("radiogroup", { name: "Scope" }).getByRole("radio", { name: "All" }).click();
    await expect(ticketLink(page, "Fix the gate")).toContainText("Done");
  });

  test("before and after photos are attached to a ticket and can be opened full screen and re-tagged", async ({ page, farm }) => {
    const { id } = await farm.api.post("/tickets", { title: "Leaking trough" });
    await page.goto(`/tickets?t=${id}`);
    const drawer = dialog(page, /Leaking trough/);

    const chooser = page.waitForEvent("filechooser");
    await drawer.getByRole("button", { name: "Before photo" }).first().click();
    await (await chooser).setFiles(photo("trough-before.png"));
    const thumb = drawer.getByRole("button", { name: "trough-before.png" });
    await expect(thumb.locator("img")).toHaveJSProperty("complete", true);
    expect(await thumb.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

    const files = (await farm.api.get(`/tickets/${id}`)).files;
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ name: "trough-before.png", tag: "before", isImage: true });

    await thumb.click();
    const viewer = page.getByRole("dialog", { name: "Photo viewer" });
    await expect(viewer.getByRole("img", { name: "trough-before.png" })).toBeVisible();
    await viewer.getByRole("radio", { name: "After" }).click();
    await expect(viewer.getByRole("radio", { name: "After" })).toBeChecked();
    expect((await farm.api.get(`/tickets/${id}`)).files[0].tag).toBe("after");
    await viewer.getByRole("button", { name: "Close" }).click();
    await expect(viewer).toBeHidden();
  });

  test("a photo can be deleted from the full-screen viewer", async ({ page, farm }) => {
    const { id } = await farm.api.post("/tickets", { title: "Leaking trough" });
    await page.goto(`/tickets?t=${id}`);
    const drawer = dialog(page, /Leaking trough/);
    const chooser = page.waitForEvent("filechooser");
    await drawer.getByRole("button", { name: "Before photo" }).first().click();
    await (await chooser).setFiles(photo("trough-before.png"));

    await drawer.getByRole("button", { name: "trough-before.png" }).click();
    await page.getByRole("dialog", { name: "Photo viewer" }).getByRole("button", { name: "Delete" }).click();
    await page.getByRole("dialog", { name: "Delete this photo?" }).getByRole("button", { name: "Delete" }).click();

    await expect(drawer.getByRole("button", { name: "trough-before.png" })).toBeHidden();
    expect((await farm.api.get(`/tickets/${id}`)).files).toHaveLength(0);
  });

  test("the confirmation above the photo viewer takes the keyboard: Escape cancels only it, Enter deletes", async ({ page, farm }) => {
    const { id } = await farm.api.post("/tickets", { title: "Leaking trough" });
    await page.goto(`/tickets?t=${id}`);
    const drawer = dialog(page, /Leaking trough/);
    for (const name of ["first.png", "second.png"]) {
      const chooser = page.waitForEvent("filechooser");
      await drawer.getByRole("button", { name: "Before photo" }).first().click();
      await (await chooser).setFiles(photo(name));
      await expect(drawer.getByRole("button", { name })).toBeVisible();
    }
    await drawer.getByRole("button", { name: "first.png" }).click();
    const viewer = page.getByRole("dialog", { name: "Photo viewer" });
    const confirmation = page.getByRole("dialog", { name: "Delete this photo?" });
    await expect(viewer.getByText("1 / 2")).toBeVisible();

    await viewer.getByRole("button", { name: "Delete" }).focus();
    await page.keyboard.press("Enter");
    await expect(confirmation.getByRole("button", { name: "Delete" })).toBeFocused();

    // While it is open the keys belong to the confirmation, not to the viewer behind it.
    await page.keyboard.press("ArrowRight");
    await expect(viewer.getByText("1 / 2")).toBeVisible();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Tab");
      expect(await confirmation.evaluate((el) => el.contains(document.activeElement)), `focus after Tab ${i + 1}`).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(confirmation).toBeHidden();
    await expect(viewer.getByRole("img", { name: "first.png" })).toBeVisible();
    await expect(viewer.getByRole("button", { name: "Delete" })).toBeFocused();
    expect((await farm.api.get(`/tickets/${id}`)).files).toHaveLength(2);

    await page.keyboard.press("Enter");
    await expect(confirmation.getByRole("button", { name: "Delete" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(confirmation).toBeHidden();
    await expect(viewer.getByRole("img", { name: "second.png" })).toBeVisible();
    await expect(viewer.getByText("1 / 1")).toBeVisible();
    expect((await farm.api.get(`/tickets/${id}`)).files.map((f: { name: string }) => f.name)).toEqual(["second.png"]);

    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
    await expect(drawer.getByRole("button", { name: "second.png" })).toBeVisible();
  });

  test("a file that is not a photo or PDF is refused with an explanation", async ({ page, farm }) => {
    const { id } = await farm.api.post("/tickets", { title: "Leaking trough" });
    await page.goto(`/tickets?t=${id}`);
    const drawer = dialog(page, /Leaking trough/);

    const chooser = page.waitForEvent("filechooser");
    await drawer.getByRole("button", { name: "Before photo" }).first().click();
    await (await chooser).setFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("this is not an image") });

    await expect(page.getByRole("alert").filter({ hasText: "Only photos and PDF files can be added." })).toBeVisible();
    expect((await farm.api.get(`/tickets/${id}`)).files).toHaveLength(0);
  });

  test("the list can be narrowed by scope and by search, and shown as a board", async ({ page, farm }) => {
    const worker = await farm.addMember("employee");
    await farm.api.post("/tickets", { title: "Mine to do", assigneeIds: [farm.owner.id] });
    await farm.api.post("/tickets", { title: "Someone else's job", assigneeIds: [worker.id], priority: "urgent" });
    const done = await farm.api.post("/tickets", { title: "Already finished" });
    await farm.api.patch(`/tickets/${done.id}`, { status: "done" });
    await page.goto("/tickets");

    await expect(ticketLink(page, "Mine to do")).toBeVisible();
    await expect(ticketLink(page, "Someone else's job")).toBeVisible();
    await expect(ticketLink(page, "Already finished")).toBeHidden();

    const scope = page.getByRole("radiogroup", { name: "Scope" });
    await scope.getByRole("radio", { name: "Mine" }).click();
    await expect(ticketLink(page, "Mine to do")).toBeVisible();
    await expect(ticketLink(page, "Someone else's job")).toBeHidden();

    await scope.getByRole("radio", { name: "All" }).click();
    await expect(ticketLink(page, "Already finished")).toBeVisible();

    await page.getByRole("textbox", { name: "Search" }).fill("someone");
    await expect(ticketLink(page, "Someone else's job")).toBeVisible();
    await expect(ticketLink(page, "Mine to do")).toBeHidden();
    await page.getByRole("textbox", { name: "Search" }).fill("");

    // Board view: one column per status.
    await page.getByRole("radiogroup", { name: "View" }).getByRole("radio").nth(1).click();
    await expect(page.getByRole("heading", { name: "To do" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Done" })).toBeVisible();
    await expect(ticketLink(page, "Already finished")).toBeVisible();
  });

  test("a ticket can be edited and deleted by the person who reported it", async ({ page, farm }) => {
    const { id } = await farm.api.post("/tickets", { title: "Mow the orchrd" });
    await page.goto(`/tickets?t=${id}`);
    const drawer = dialog(page, /Mow the orchrd/);

    await drawer.getByRole("button", { name: "Edit" }).click();
    const form = dialog(page, "Edit TES-1");
    await form.getByRole("textbox", { name: /^Title/ }).fill("Mow the orchard");
    await form.getByRole("radio", { name: "Urgent" }).click();
    await form.getByRole("button", { name: "Save" }).click();
    await expect(dialog(page, /Mow the orchard/).getByRole("heading", { name: "Mow the orchard" })).toBeVisible();
    expect(await farm.api.get(`/tickets/${id}`)).toMatchObject({ title: "Mow the orchard", priority: "urgent" });

    await dialog(page, /Mow the orchard/).getByRole("button", { name: "Delete" }).click();
    await dialog(page).getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await farm.api.get("/tickets")).toHaveLength(0);
  });
});
