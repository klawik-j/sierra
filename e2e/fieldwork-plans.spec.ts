import type { Locator, Page } from "@playwright/test";
import { day, dialog, expect, expectTapTargets, test, toast } from "./fixtures";

/** Map tiles and parcel lines come from GUGiK; the tests do not need them. */
const offline = (page: Page) => page.route(/^https:\/\/([a-z0-9-]+\.)*(gugik\.gov\.pl|geoportal\.gov\.pl|openstreetmap\.org)\//, (route) => route.abort());

/** The harvest year field work on today's date is for: from August on, next year's. */
const season = () => (Number(day().slice(5, 7)) < 8 ? Number(day().slice(0, 4)) : Number(day().slice(0, 4)) + 1);

async function pickProduct(page: Page, form: Locator, label: string | RegExp) {
  await form.getByRole("button", { name: "Pick a product…" }).click();
  await dialog(page, "Add a product").getByRole("radio", { name: label }).click();
}

test.describe("one treatment on several fields, planned treatments, copies", () => {
  test("a spraying is recorded on fields picked by crop and on the map; the log shows one entry that opens to its fields", async ({ page, farm, isMobile }) => {
    await offline(page);
    const field = async (name: string, teryt: string | null, usableAreaHa: number | null) => {
      const id = (await farm.api.post("/assets", { kind: "field", name, type: "arable", details: { usableAreaHa } })).id as string;
      if (teryt) await farm.api.post(`/fields/${id}/parcels`, { teryt });
      return id;
    };
    const north = await field("North 64", "300303_2.0006.64", 4);
    const south = await field("South 69", "300303_2.0006.69", 6);
    const meadow = await field("Meadow strip", null, 2);
    for (const id of [north, meadow]) await farm.api.post("/crops", { fieldId: id, season: season(), crop: "winter_wheat" });
    await farm.api.post("/products", { name: "Tebu 250 EW", kind: "plant_protection", unit: "l" });
    await page.goto("/crops?view=treatments");
    await expect(page.getByText("No treatments this season")).toBeVisible();

    // From the empty log, the picker opens first: all the wheat in one tap, the third field on the map.
    await page.getByRole("main").getByRole("button", { name: "Record a treatment" }).last().click();
    const picker = dialog(page, "Pick the fields");
    const wheat = picker.getByRole("button", { name: /Winter wheat · 2/ });
    if (isMobile) await expectTapTargets(wheat, picker.getByRole("checkbox", { name: /South 69/ }));
    await wheat.click();
    await expect(picker.getByRole("checkbox", { name: /North 64/ })).toHaveAttribute("aria-checked", "true");
    await expect(picker.getByRole("checkbox", { name: /Meadow strip/ })).toHaveAttribute("aria-checked", "true");
    // Labels are redrawn on every tap; the one on the map now is the last.
    await picker.locator(".land-map-label.leaflet-interactive", { hasText: "South 69" }).last().click();
    await expect(picker.getByRole("checkbox", { name: /South 69/ })).toHaveAttribute("aria-checked", "true");
    await expect(picker.getByText("3 fields · 12.00 ha")).toBeVisible();
    await picker.getByRole("button", { name: "Done", exact: true }).click();

    const form = dialog(page, "Record a treatment");
    const row = (name: string) => form.getByRole("listitem", { name });
    await expect(form.getByText("3 fields · 12.00 ha")).toBeVisible();
    await expect(row("North 64").getByRole("combobox", { name: /^Crop/ })).toContainText("Winter wheat");
    // The field without a crop is pointed out, and saving is still possible.
    await expect(form.getByText(/1 field has no crop: South 69/)).toBeVisible();
    await expect(row("South 69").getByText(/The field has no crop for harvest/)).toBeVisible();
    await row("Meadow strip").getByRole("textbox", { name: "Area (ha)" }).fill("1,5");
    await pickProduct(page, form, "Tebu 250 EW (l)");
    await form.getByLabel("Tebu 250 EW: Dose per ha").fill("0,5");
    await expect(row("North 64").getByText("Tebu 250 EW: 2 l")).toBeVisible();
    await expect(row("Meadow strip").getByText("Tebu 250 EW: 0.75 l")).toBeVisible();
    await form.getByLabel("Spray volume (l/ha)").fill("200");
    const load = form.getByText("To load").locator("..");
    await expect(load).toContainText("11.50 ha");
    await expect(load).toContainText("5.75 l");
    await expect(load).toContainText("2,300 l");
    await form.getByLabel("Reason for the treatment").fill("Septoria");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Treatment recorded" })).toBeVisible();

    const entry = page.getByRole("main").getByRole("listitem").filter({ hasText: "Spraying – 3 fields, 11.50 ha" });
    await expect(entry.getByText("0.5 l/ha · 5.75 l")).toBeVisible();
    await entry.getByRole("button", { name: "Fields (3)" }).click();
    await expect(entry.getByText("Meadow strip")).toBeVisible();
    await expect(entry.getByText("No crop · 6.00 ha")).toBeVisible();
    const saved = await farm.api.get(`/treatments?season=${season()}`);
    expect(saved).toHaveLength(3);
    expect(new Set(saved.map((x: { groupId: string }) => x.groupId)).size).toBe(1);
    expect(saved.find((x: { fieldId: string }) => x.fieldId === meadow)).toMatchObject({ areaHa: 1.5, status: "done", products: [{ dose: 0.5, quantity: 0.75 }] });

    // The group is edited together: one field less.
    await entry.getByRole("button", { name: "Spraying – 3 fields, 11.50 ha" }).click();
    const edit = dialog(page, "Edit treatment on 3 fields");
    await edit.getByRole("button", { name: "Remove field: South 69" }).click();
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("main").getByText("Spraying – 2 fields, 5.50 ha")).toBeVisible();
    expect(await farm.api.get(`/treatments?fieldId=${south}`)).toHaveLength(0);
  });

  test("a manager plans a spraying, hands it to a worker as a ticket, and the worker marks it done when the ticket is", async ({ page, farm, isMobile }) => {
    await offline(page);
    const worker = await farm.addMember("employee");
    const ids: string[] = [];
    for (const [name, area] of [
      ["Upper field", 4],
      ["Lower field", 6],
    ] as const) {
      const id = (await farm.api.post("/assets", { kind: "field", name, type: "arable", details: { usableAreaHa: area } })).id as string;
      await farm.api.post("/crops", { fieldId: id, season: season(), crop: "winter_wheat" });
      ids.push(id);
    }
    await farm.api.post("/products", { name: "Tebu 250 EW", kind: "plant_protection", unit: "l" });

    await page.goto("/crops?view=treatments");
    await page.getByRole("main").getByRole("button", { name: "Plan a treatment" }).first().click();
    await dialog(page, "Pick the fields").getByRole("button", { name: /Winter wheat · 2/ }).click();
    await dialog(page, "Pick the fields").getByRole("button", { name: "Done", exact: true }).click();
    const form = dialog(page, "Record a treatment");
    await expect(form.getByRole("radio", { name: "Planned" })).toHaveAttribute("aria-checked", "true");
    await expect(form.getByRole("combobox", { name: "Who will do it" })).toHaveValue("");
    await form.getByLabel("Date").fill(day(7));
    await pickProduct(page, form, "Tebu 250 EW (l)");
    await form.getByLabel("Tebu 250 EW: Dose per ha").fill("1");
    await form.getByLabel("Reason for the treatment").fill("Septoria");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Treatment planned" })).toBeVisible();

    const planned = page.getByRole("region", { name: "Planned" });
    const entry = planned.getByRole("listitem").filter({ hasText: "Spraying – 2 fields, 10.00 ha" });
    await expect(entry.getByText("Planned", { exact: true })).toBeVisible();
    if (isMobile) await expectTapTargets(entry.getByRole("button", { name: "Mark as done" }), entry.getByRole("button", { name: "Hand out as a ticket" }), entry.getByRole("button", { name: "Copy treatment" }), entry.getByRole("button", { name: "Fields (2)" }));

    // The ticket is filled in from the plan.
    await entry.getByRole("button", { name: "Hand out as a ticket" }).click();
    const ticketForm = dialog(page, "New ticket");
    await expect(ticketForm.getByRole("textbox", { name: /^Title/ })).toHaveValue("Spraying: Lower field, Upper field");
    await expect(ticketForm.getByRole("textbox", { name: /^Description/ })).toHaveValue(/Tebu 250 EW: 1 l\/ha, total 10 l/);
    await expect(ticketForm.getByText("Upper field – 4.00 ha (Winter wheat): Tebu 250 EW 4 l")).toBeVisible();
    await ticketForm.getByRole("button", { name: "Person" }).click();
    await dialog(page, "Assignees").getByRole("checkbox", { name: /Wanda Worker/ }).click();
    await dialog(page, "Assignees").getByRole("button", { name: "Done" }).click();
    await ticketForm.getByRole("button", { name: "Create ticket" }).click();
    const drawer = dialog(page, /^TES-1 Spraying/);
    await expect(drawer.getByText("Spraying – 2 fields, 10.00 ha")).toBeVisible();
    const ticket = (await farm.api.get("/tickets"))[0];
    expect(ticket.assetIds.sort()).toEqual([...ids].sort());
    await page.keyboard.press("Escape");
    await expect(entry.getByRole("button", { name: "Hand out as a ticket" })).toHaveCount(0);
    await expect(entry.getByRole("button", { name: "TES-1" })).toBeVisible();

    // The dashboard counts it.
    await page.goto("/");
    await expect(page.getByRole("main").getByRole("heading", { name: /Planned treatments/ })).toBeVisible();

    // The worker finishes the ticket, then the plan, with the day and their name filled in.
    const { page: phone } = await farm.signInAs(worker);
    await offline(phone);
    await phone.goto(`/tickets?t=${ticket.id}`);
    const workerDrawer = phone.getByRole("dialog");
    await workerDrawer.getByRole("button", { name: "Start" }).click();
    await workerDrawer.getByRole("button", { name: "Mark done" }).click();
    await expect(workerDrawer.getByText("The ticket is done. Mark the planned treatment done")).toBeVisible();
    await workerDrawer.getByRole("button", { name: "Mark as done" }).first().click();
    const done = dialog(phone, "Done: Spraying");
    await expect(done.getByLabel("Date")).toHaveValue(day());
    await expect(done.getByRole("combobox", { name: "Done by" })).toHaveValue(worker.id);
    await done.getByRole("textbox", { name: "Area: Lower field" }).fill("5");
    await done.getByLabel("BBCH stage").fill("32");
    await done.getByLabel("Start time").fill("06:30");
    await expect(done.getByText("To load").locator("..")).toContainText("9 l");
    await done.getByRole("button", { name: "Save as done" }).click();
    await expect(toast(phone).filter({ hasText: "Marked as done" })).toBeVisible();
    await expect(workerDrawer.getByText("Spraying – 2 fields, 9.00 ha")).toBeVisible();
    await expect(workerDrawer.getByText("Planned", { exact: true })).toHaveCount(0);

    const after = await farm.api.get(`/treatments?ticketId=${ticket.id}`);
    expect(after.map((x: { status: string; performedBy: string; bbch: number }) => [x.status, x.performedBy, x.bbch])).toEqual([
      ["done", worker.id, 32],
      ["done", worker.id, 32],
    ]);
  });

  test("a treatment is copied to next season as a plan, and to another field as work done today", async ({ page, farm }) => {
    await offline(page);
    const first = (await farm.api.post("/assets", { kind: "field", name: "Copied field", type: "arable", details: { usableAreaHa: 3 } })).id as string;
    const other = (await farm.api.post("/assets", { kind: "field", name: "Other field", type: "arable", details: { usableAreaHa: 2 } })).id as string;
    const product = (await farm.api.post("/products", { name: "Saletra 34", kind: "fertilizer", unit: "kg" })).id as string;
    await farm.api.post("/treatments", { fieldId: first, season: season(), kind: "fertilizing", date: day(-2), areaHa: 3, notes: "First nitrogen", products: [{ productId: product, dose: 150 }] });
    const [y, m, d] = day(-2).split("-");
    const nextYear = `${Number(y) + 1}-${m}-${m === "02" && d === "29" ? "28" : d}`;

    await page.goto(`/assets/${first}`);
    await page.getByRole("main").getByRole("button", { name: "Copy treatment" }).click();
    await dialog(page, "Copy the treatment").getByRole("button", { name: /Repeat next season/ }).click();
    const form = dialog(page, "Record a treatment");
    await expect(form.getByRole("radio", { name: "Planned" })).toHaveAttribute("aria-checked", "true");
    await expect(form.getByLabel("Date")).toHaveValue(nextYear);
    await expect(form.getByRole("combobox", { name: /^Field/ })).toHaveValue(first);
    await expect(form.getByRole("radio", { name: "Fertilizing" })).toHaveAttribute("aria-checked", "true");
    await expect(form.getByLabel("Saletra 34: Dose per ha")).toHaveValue("150");
    await expect(form.getByLabel("Notes")).toHaveValue("First nitrogen");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Treatment planned" })).toBeVisible();
    const copies = (await farm.api.get(`/treatments?fieldId=${first}`)).filter((x: { date: string }) => x.date === nextYear);
    expect(copies).toMatchObject([{ status: "planned", performedBy: null, products: [{ dose: 150, quantity: 450 }] }]);

    // The same work on another field, today.
    // Seasons are listed newest first, so the plan's season comes before the original's.
    await page.getByRole("main").getByRole("button", { name: "Copy treatment" }).last().click();
    await dialog(page, "Copy the treatment").getByRole("button", { name: /On other fields/ }).click();
    const picker = dialog(page, "Pick the fields");
    await picker.getByRole("checkbox", { name: /Other field/ }).click();
    await picker.getByRole("button", { name: "Done", exact: true }).click();
    await expect(form.getByRole("radio", { name: "Done" })).toHaveAttribute("aria-checked", "true");
    await expect(form.getByRole("combobox", { name: /^Field/ })).toHaveValue(other);
    await expect(form.getByLabel("Saletra 34: Total")).toHaveValue("300");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Treatment recorded" })).toBeVisible();
    expect(await farm.api.get(`/treatments?fieldId=${other}`)).toMatchObject([{ status: "done", date: day(), products: [{ dose: 150, quantity: 300 }] }]);
  });
});
