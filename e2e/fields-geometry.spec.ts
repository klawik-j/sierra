import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { dialog, expect, expectTapTargets, open, quickAdd, test, toast, type Farm } from "./fixtures";

// Map tiles would come from GUGiK; they are refused, so the map draws only the outlines (see fields.spec.ts).
const offline = (page: Page) => page.route(/^https:\/\/([a-z0-9-]+\.)*(gugik\.gov\.pl|geoportal\.gov\.pl|openstreetmap\.org)\//, (route) => route.abort());

test.beforeEach(async ({ page }) => {
  await offline(page);
});

/** A rectangle `w` × `h` metres with its south-west corner near Gniezno, where the Geoportal stand-in's parcels are. */
function rect(west: number, south: number, w: number, h: number) {
  const dx = w / 67_800;
  const dy = h / 111_260;
  return {
    type: "Polygon",
    coordinates: [
      [
        [west, south],
        [west + dx, south],
        [west + dx, south + dy],
        [west, south + dy],
        [west, south],
      ],
    ],
  };
}

async function drawnField(farm: Farm, name: string, shape: object | null) {
  const { id } = await farm.api.post<{ id: string }>("/assets", { kind: "field", name, type: "arable" });
  if (shape) await farm.api.put(`/fields/${id}/boundary`, { boundary: shape });
  return id as string;
}

/** The middle of the map and a way to tap a point given in pixels from it. */
async function mapOf(page: Page) {
  const map = page.locator(".land-map").first();
  await expect(map.locator(".leaflet-container")).toBeAttached();
  await page.waitForTimeout(300);
  const box = (await map.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return { tap: (dx: number, dy: number) => page.mouse.click(cx + dx, cy + dy), width: box.width, height: box.height };
}

async function drag(page: Page, handle: Locator, dx: number, dy: number) {
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
}

const haOf = async (locator: Locator) => Number((await locator.textContent())!.replace(/[^\d.]/g, ""));

test.describe("field geometry", () => {
  test("a field is drawn by hand on the map, then a corner is dragged and undone", async ({ page, farm, isMobile }) => {
    // A neighbour gives the map a place to open on.
    await drawnField(farm, "Neighbour", rect(17.62, 52.57, 300, 200));
    const id = await drawnField(farm, "Drawn field", null);
    await page.goto(`/assets/${id}`);
    await expect(page.getByText("This field has no parcels yet")).toBeVisible();
    await page.getByRole("main").getByRole("link", { name: "Draw boundary" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Draw boundary" })).toBeVisible();

    const map = await mapOf(page);
    const area = page.getByText("Area", { exact: true }).locator("xpath=following-sibling::p[1]");
    await expect(page.getByText("Tap the map at the field's corners")).toBeVisible();
    for (const [dx, dy] of [
      [-70, -60],
      [70, -60],
      [70, 60],
      [-70, 60],
    ]) {
      await map.tap(dx, dy);
    }
    await expect(page.getByText("once the outline is closed")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    await page.locator(".land-map-corner.is-first").click();
    await expect(page.getByText("Drag a point to move it.")).toBeVisible();
    const drawn = await haOf(area);
    expect(drawn).toBeGreaterThan(0.1);

    await drag(page, page.locator(".land-map-corner").nth(2), 40, 40);
    await expect.poll(() => haOf(area)).toBeGreaterThan(drawn);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => haOf(area)).toBe(drawn);
    if (isMobile) await expectTapTargets(page.getByRole("button", { name: "Undo" }), page.locator(".land-map-corner").first(), page.getByRole("button", { name: "Save" }));

    await page.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Field boundary saved" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Drawn field" })).toBeVisible();
    await expect(page.getByText("from the boundary drawn by hand")).toBeVisible();
    const land = await farm.api.get(`/fields/${id}`);
    expect(land).toMatchObject({ boundarySource: "manual", areaBasis: "boundary", parcelCount: 0 });
    expect(Math.abs(land.areaHa - drawn)).toBeLessThan(0.001);
  });

  test("a parcel's outline is adjusted by hand and brought back", async ({ page, farm }) => {
    const id = await drawnField(farm, "Parcel field", null);
    await farm.api.post(`/fields/${id}/parcels`, { teryt: "300303_2.0006.64" });
    await page.goto(`/assets/${id}`);
    await expect(page.getByText("sum of parcels")).toBeVisible();
    await page.getByRole("main").getByRole("link", { name: "Edit boundary" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Edit boundary" })).toBeVisible();
    await expect(page.locator(".land-map-corner").first()).toBeVisible();
    const before = await haOf(page.getByText("Area", { exact: true }).locator("xpath=following-sibling::p[1]"));
    // Pull the outline in where the field ends short of the parcel's edge.
    const corners = page.locator(".land-map-corner");
    await drag(page, corners.nth(0), 25, 25);
    await expect.poll(() => haOf(page.getByText("Area", { exact: true }).locator("xpath=following-sibling::p[1]"))).toBeLessThan(before);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("from the boundary drawn by hand")).toBeVisible();
    expect((await farm.api.get(`/fields/${id}`)).areaHa).toBeLessThan(4.87);

    await page.getByRole("button", { name: "Back to the parcels' outline" }).click();
    await dialog(page).getByRole("button", { name: "Restore" }).click();
    await expect(page.getByText("sum of parcels")).toBeVisible();
    expect(await farm.api.get(`/fields/${id}`)).toMatchObject({ boundarySource: "parcels", areaHa: 4.87 });
  });

  test("a buffer strip is drawn and the treatment form offers the treated area without it", async ({ page, farm }) => {
    const id = await drawnField(farm, "Field by the ditch", rect(17.62, 52.57, 300, 200));
    await page.goto(`/assets/${id}`);
    await page.getByRole("main").getByRole("link", { name: "Add excluded area" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Add excluded area" })).toBeVisible();
    await page.getByLabel("Name").fill("Ditch 20 m");
    await expect(page.getByRole("radio", { name: "Strip along a line" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("textbox", { name: "Strip width on each side of the line (m)" })).toHaveValue("20");
    const map = await mapOf(page);
    // Along the western part of the field, from beyond its north edge to beyond its south edge.
    await map.tap(-map.width * 0.1, -map.height * 0.45);
    await map.tap(-map.width * 0.1, map.height * 0.45);
    await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();
    // Dragging an end of the line moves the strip; the screen re-renders the live figures meanwhile.
    const excluded = page.getByText("Excluded from the field", { exact: true }).locator("xpath=following-sibling::p[1]");
    const before = await haOf(excluded);
    await drag(page, page.locator(".land-map-corner").nth(1), 40, 0);
    await expect.poll(() => haOf(excluded)).not.toBe(before);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Excluded area saved" })).toBeVisible();

    const land = await farm.api.get(`/fields/${id}`);
    expect(land.excludedAreaHa).toBeGreaterThan(0.2);
    expect(land.treatableAreaHa).toBeCloseTo(land.areaHa - land.excludedAreaHa, 4);
    const main = page.getByRole("main");
    await expect(main.getByText("Ditch 20 m")).toBeVisible();
    await expect(main.getByText("Treated area", { exact: true })).toBeVisible();

    await quickAdd(page, "Treatment");
    const form = dialog(page, "Record a treatment");
    await form.getByRole("radio", { name: "Spraying" }).click();
    await form.getByRole("combobox", { name: /^Field/ }).selectOption({ label: "Field by the ditch" });
    await expect(form.getByLabel("Treated area (ha)")).toHaveValue(String(land.treatableAreaHa));
    await expect(form.getByText(/Treated area without the excluded areas/)).toBeVisible();
    // Tillage goes over the whole field.
    await form.getByRole("radio", { name: "Tillage" }).click();
    await expect(form.getByLabel("Treated area (ha)")).toHaveValue(String(land.areaHa));
  });

  test("a field is split along a drawn line and the pieces are merged back", async ({ page, farm, isMobile }) => {
    const id = await drawnField(farm, "Big field", rect(17.62, 52.57, 400, 200));
    const whole = (await farm.api.get(`/fields/${id}`)).areaHa;
    await page.goto(`/assets/${id}`);
    await page.getByRole("main").getByRole("link", { name: "Split" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Split field" })).toBeVisible();
    const map = await mapOf(page);
    await map.tap(0, -map.height * 0.45);
    await map.tap(0, map.height * 0.45);
    await expect(page.getByRole("heading", { name: "2 parts" })).toBeVisible();
    await page.getByLabel("Name of part B").fill("Big field east");
    if (isMobile) await expectTapTargets(page.getByRole("radio", { name: "This field" }).first().locator(".."));
    await page.getByRole("button", { name: "Split field" }).click();
    await expect(toast(page).filter({ hasText: "Field split into 2 parts" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Big field" })).toBeVisible();

    const fields = await farm.api.get<{ assetId: string; areaHa: number }[]>("/fields");
    expect(fields).toHaveLength(2);
    expect(fields.reduce((s, f) => s + f.areaHa, 0)).toBeCloseTo(whole, 2);

    await page.getByRole("main").getByRole("link", { name: "Merge with a neighbour" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Merge fields" })).toBeVisible();
    await page.getByRole("checkbox", { name: /Big field east/ }).check();
    await expect(page.getByText("After merging")).toBeVisible();
    await page.getByRole("button", { name: "Merge fields" }).click();
    await dialog(page, "Merge the fields?").getByRole("button", { name: "Merge fields" }).click();
    await expect(toast(page).filter({ hasText: "Fields merged" })).toBeVisible();
    const after = await farm.api.get<{ assetId: string; areaHa: number }[]>("/fields");
    expect(after.map((f) => f.assetId)).toEqual([id]);
    expect(after[0]!.areaHa).toBeCloseTo(whole, 3);
  });

  test("field shapes are exported as Shapefile, KML and GeoJSON", async ({ page, farm, isMobile }) => {
    const id = await drawnField(farm, "Export field", rect(17.62, 52.57, 300, 200));
    await drawnField(farm, "No outline", null);
    await farm.api.post("/crops", { fieldId: id, season: new Date().getMonth() >= 7 ? new Date().getFullYear() + 1 : new Date().getFullYear(), crop: "winter_wheat" });
    await page.goto("/");
    await open(page, "Fields", isMobile);
    await page.getByRole("button", { name: "Export" }).first().click();
    const form = dialog(page, "Export field boundaries");
    await expect(form.getByText("no boundary")).toBeVisible();
    await expect(form.getByText("Fields: 1 of 1")).toBeVisible();

    const files: Record<string, Buffer> = {};
    for (const format of ["Shapefile", "KML", "GeoJSON"]) {
      if (!(await dialog(page, "Export field boundaries").isVisible())) await page.getByRole("button", { name: "Export" }).first().click();
      await form.getByRole("radio", { name: format, exact: true }).click();
      const download = page.waitForEvent("download");
      await form.getByRole("button", { name: "Download (1)" }).click();
      const file = await download;
      files[file.suggestedFilename().split(".").pop()!] = readFileSync((await file.path())!);
    }
    const geo = JSON.parse(files.geojson!.toString("utf8"));
    expect(geo.features).toHaveLength(1);
    expect(geo.features[0].properties).toMatchObject({ name: "Export field", crop: "Winter wheat", crop_code: "winter_wheat" });
    expect(geo.features[0].geometry.type).toBe("Polygon");
    expect(files.kml!.toString("utf8")).toContain("<name>Export field</name>");
    // The ZIP's entries, read from their local headers (stored, not compressed).
    const zip = files.zip!;
    const names: string[] = [];
    for (let at = 0; zip.readUInt32LE(at) === 0x04034b50; ) {
      const nameLength = zip.readUInt16LE(at + 26);
      names.push(zip.toString("utf8", at + 30, at + 30 + nameLength));
      at += 30 + nameLength + zip.readUInt16LE(at + 28) + zip.readUInt32LE(at + 18);
    }
    expect(names.map((n) => n.split(".").pop())).toEqual(["shp", "shx", "dbf", "prj", "cpg"]);
  });
});
