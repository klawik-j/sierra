import { readFile } from "node:fs/promises";
import type { Download, Page } from "@playwright/test";
import { day, dialog, expect, expectTapTargets, open, test, toast, type Farm } from "./fixtures";

/** Map tiles and parcel lines come from GUGiK; the tests do not need them. */
const offline = (page: Page) => page.route(/^https:\/\/([a-z0-9-]+\.)*(gugik\.gov\.pl|geoportal\.gov\.pl|openstreetmap\.org)\//, (route) => route.abort());

/** The harvest year field work on today's date is for: from August on, next year's. */
const season = () => (Number(day().slice(5, 7)) < 8 ? Number(day().slice(0, 4)) : Number(day().slice(0, 4)) + 1);

async function download(page: Page, name: string | RegExp): Promise<{ file: Download; bytes: Buffer }> {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name, exact: true }).click()]);
  return { file, bytes: await readFile(await file.path()) };
}

/** Three arable fields, two on parcels (so they are on the map); last season all wheat or beet, rapeseed two seasons ago on North. */
async function farmWithHistory(farm: Farm) {
  const S = season();
  const field = async (name: string, teryt: string | null, usableAreaHa: number) => {
    const id = (await farm.api.post("/assets", { kind: "field", name, type: "arable", details: { usableAreaHa } })).id as string;
    if (teryt) await farm.api.post(`/fields/${id}/parcels`, { teryt });
    return id;
  };
  const north = await field("North 64", "300303_2.0006.64", 4);
  const south = await field("South 69", "300303_2.0006.69", 6);
  const strip = await field("Strip by the road", null, 2);
  const crop = (fieldId: string, s: number, code: string) => farm.api.post("/crops", { fieldId, season: s, crop: code });
  await crop(north, S - 2, "winter_rapeseed");
  await crop(north, S - 1, "winter_wheat");
  await crop(south, S - 1, "winter_wheat");
  await crop(strip, S - 1, "sugar_beet");
  return { north, south, strip, S };
}

test.describe("crop rotation", () => {
  test("a season is filled from last season's crop, a hint explains a short break, the plan meets the harvest, the season is copied forward, mapped and exported", async ({ page, farm, isMobile }) => {
    await offline(page);
    const { south, S } = await farmWithHistory(farm);
    await page.goto("/");
    await open(page, "Crop rotation", isMobile);
    const main = page.getByRole("main");
    await expect(main.getByRole("radio", { name: String(S), exact: true })).toHaveAttribute("aria-checked", "true");

    // Fill: winter rapeseed on every field that had wheat last season, picked in one tap.
    await page.getByRole("button", { name: "Fill", exact: true }).first().click();
    const fill = dialog(page, "One crop on many fields");
    await fill.getByRole("combobox", { name: "Crop", exact: true }).selectOption({ label: "Winter rapeseed" });
    const afterWheat = fill.getByRole("button", { name: /After: Winter wheat · 2/ });
    if (isMobile) await expectTapTargets(afterWheat, fill.getByRole("checkbox", { name: /South 69/ }));
    await afterWheat.click();
    await expect(fill.getByRole("checkbox", { name: /North 64/ })).toHaveAttribute("aria-checked", "true");
    await expect(fill.getByRole("checkbox", { name: /Strip by the road/ })).toHaveAttribute("aria-checked", "false");
    await fill.getByRole("button", { name: "Set on 2 fields" }).click();
    await expect(toast(page).filter({ hasText: "Crop set on 2 fields" })).toBeVisible();

    // North had rapeseed two seasons ago: the hint says why that is too soon, and that it is only a hint.
    await expect(main.getByText("1 hint")).toBeVisible();
    if (isMobile) {
      const cell = main.getByRole("group", { name: "North 64" }).getByRole("button", { name: `Harvest ${S} · Winter rapeseed · 1 hint` });
      await expectTapTargets(cell);
      await cell.click();
    } else {
      await main.getByRole("button", { name: `Hints: North 64, harvest ${S} (1)` }).click();
    }
    const sheet = dialog(page, `North 64 · Harvest ${S}`);
    await expect(sheet.getByText("Winter rapeseed too soon on the same field")).toBeVisible();
    await expect(sheet.getByText(`This crop grew here in season ${S - 2}`)).toBeVisible();
    await expect(sheet.getByText(/not a decision of ARiMR/)).toBeVisible();

    // The planned yield, set once for every field with the crop.
    await sheet.getByRole("button", { name: /Winter rapeseed/ }).click();
    const form = dialog(page, "Edit crop");
    await form.getByRole("textbox", { name: "Planned yield (t/ha)" }).fill("4");
    await expect(form.getByText("16 t in total on 4.00 ha")).toBeVisible();
    await form.getByText(/The same yield for every field with Winter rapeseed/).click();
    await expect(form.getByRole("switch", { name: /The same yield for every field with Winter rapeseed/ })).toBeChecked();
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Plan saved for every field with this crop" })).toBeVisible();

    // A harvest on South: 3.8 t/ha against 4 planned.
    const southRapeseed = (await farm.api.get(`/crops?season=${S}&fieldId=${south}`))[0];
    await farm.api.post("/yields", { fieldId: south, cropId: southRapeseed.id, season: S, date: day(), areaHa: 6, quantity: 22.8, unit: "t" });
    await page.reload();
    await main.getByRole("radio", { name: "Yields" }).click();
    const byCrop = main.getByRole("region", { name: "Plan and harvest by crop" }).getByRole("group", { name: "Winter rapeseed" });
    await expect(byCrop.getByText("4 t/ha", { exact: true })).toBeVisible();
    await expect(byCrop.getByText("40 t", { exact: true })).toBeVisible();
    await expect(byCrop.getByText("3.8 t/ha", { exact: true })).toBeVisible();
    await expect(byCrop.getByText("95%", { exact: true })).toBeVisible();

    // The map of the season: both fields on parcels in the rapeseed colour, with a legend.
    await main.getByRole("radio", { name: "Map" }).click();
    await expect(main.getByRole("heading", { name: `Crops – harvest ${S}` })).toBeVisible();
    await expect(main.locator('path.leaflet-interactive[fill="#ffe600"]')).toHaveCount(2);
    await expect(main.getByText("1 field without a boundary is not on the map")).toBeVisible();

    // Copy the season forward: the two rapeseed fields go to next season.
    await main.getByRole("radio", { name: "Table" }).click();
    await page.getByRole("button", { name: "Copy season" }).click();
    const copy = dialog(page, "Copy crops to another season");
    await expect(copy.getByRole("combobox", { name: "To season" })).toHaveValue(String(S + 1));
    await copy.getByRole("button", { name: "Copy 2 fields" }).click();
    await expect(toast(page).filter({ hasText: `2 fields copied to harvest ${S + 1}` })).toBeVisible();
    await expect(main.getByRole("radio", { name: String(S + 1), exact: true })).toHaveAttribute("aria-checked", "true");
    const next = await farm.api.get(`/crops?season=${S + 1}`);
    expect(next.map((c: { crop: string; plannedYield: number }) => [c.crop, c.plannedYield])).toEqual([
      ["winter_rapeseed", 4],
      ["winter_rapeseed", 4],
    ]);

    // Export: the grid as XLSX (with the crop list) and CSV.
    const xlsx = await download(page, "XLSX");
    expect(xlsx.file.suggestedFilename()).toMatch(/^Crop-rotation-Test-Farm-.*\.xlsx$/);
    const text = xlsx.bytes.toString("utf8");
    expect(text).toContain("North 64");
    expect(text).toContain("Crops and yields");
    const csv = (await download(page, "CSV")).bytes.toString("utf8").replace(/^\ufeff/, "").trim().split("\r\n");
    expect(csv[0]).toContain(`"Field","Type","Field area (ha)"`);
    expect(csv.find((l) => l.startsWith('"South 69"'))).toContain(`"Winter wheat","Winter rapeseed","Winter rapeseed"`);

    // The fields map is coloured by the same season.
    await open(page, "Fields", isMobile);
    if (isMobile) await main.getByRole("radio", { name: "Map" }).click();
    await main.getByRole("combobox", { name: "Colour fields by crop" }).selectOption({ label: `Crops – harvest ${S + 1}` });
    await expect(main.locator('path.leaflet-interactive[fill="#ffe600"]')).toHaveCount(2);
    await expect(main.getByRole("link", { name: "Open crop rotation" })).toBeVisible();
  });

  test("an employee sees the rotation and its hints but changes nothing", async ({ farm, isMobile }) => {
    const { S } = await farmWithHistory(farm);
    const worker = await farm.addMember("employee");
    const { page } = await farm.signInAs(worker);
    await offline(page);
    await page.goto("/rotation");
    const main = page.getByRole("main");
    await expect(page.getByRole("heading", { level: 1, name: "Crop rotation" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Fill", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Copy season" })).toHaveCount(0);
    await main.getByRole("radio", { name: String(S - 1), exact: true }).click();
    if (isMobile) {
      await main.getByRole("group", { name: "Strip by the road" }).getByRole("button", { name: `Harvest ${S - 1} · Sugar beet` }).click();
      const sheet = dialog(page, `Strip by the road · Harvest ${S - 1}`);
      await expect(sheet.getByText("Sugar beet")).toBeVisible();
      await expect(sheet.getByRole("button", { name: /Add a crop|Set the crop/ })).toHaveCount(0);
    } else {
      await expect(main.getByRole("row", { name: /Strip by the road/ }).getByText("Sugar beet")).toBeVisible();
      await expect(main.getByRole("button", { name: /Set the crop|Add a crop/ })).toHaveCount(0);
    }
  });
});
