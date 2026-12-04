import type { Page } from "@playwright/test";
import { expect, expectTapTargets, open, test, toast, type Farm } from "./fixtures";

// Map tiles would come from GUGiK; they are refused, so the map draws only the outlines (see fields.spec.ts).
const offline = (page: Page) => page.route(/^https:\/\/([a-z0-9-]+\.)*(gugik\.gov\.pl|geoportal\.gov\.pl|openstreetmap\.org)\//, (route) => route.abort());

test.beforeEach(async ({ page }) => {
  await offline(page);
});

const FIXTURES = "packages/shared/test/lpis-fixtures";
const SEASON = 2026;

/** A rectangle `w` × `h` metres with its south-west corner near Gniezno, where the fixture's parcels lie. */
function rect(west: number, south: number, w: number, h: number) {
  const dx = w / 67_800;
  const dy = h / 111_260;
  return { type: "Polygon", coordinates: [[[west, south], [west + dx, south], [west + dx, south + dy], [west, south + dy], [west, south]]] };
}

/** The fixture's parcel A lies on "Przy drodze"; B and C lie on no field; the meadow is elsewhere. */
async function twoFields(farm: Farm) {
  const field = async (name: string, shape: object) => {
    const { id } = await farm.api.post<{ id: string }>("/assets", { kind: "field", name, type: "arable" });
    await farm.api.put(`/fields/${id}/boundary`, { boundary: shape });
    return id;
  };
  return { road: await field("Przy drodze", rect(17.6, 52.53, 300, 200)), meadow: await field("Łąka", rect(17.59, 52.52, 200, 200)) };
}

const parcelCard = (page: Page, designation: string) => page.locator("li").filter({ has: page.getByRole("radiogroup", { name: `What to do with parcel ${designation}` }) });

async function openImport(page: Page, isMobile: boolean) {
  await page.goto("/");
  await open(page, "Fields", isMobile);
  await page.getByRole("link", { name: "ARiMR application" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "ARiMR application" })).toBeVisible();
  await page.getByLabel("Application year").selectOption(String(SEASON));
}

test.describe("ARiMR application import", () => {
  test("a GML file: one parcel matched to its field, one made a new field, one left out; the record names the agricultural parcel", async ({ page, farm, isMobile }) => {
    const { road } = await twoFields(farm);
    await openImport(page, isMobile);
    await expect(page.getByText(`No application for ${SEASON}`)).toBeVisible();
    const choose = page.getByRole("button", { name: "Choose a .gml file" });
    if (isMobile) await expectTapTargets(choose);
    await page.locator('input[type="file"]').setInputFiles(`${FIXTURES}/ewniosekplus-uprawy.gml`);

    await expect(page.getByRole("heading", { level: 1, name: `Import preview – ${SEASON} application` })).toBeVisible();
    const a = parcelCard(page, "A");
    await expect(a).toContainText("pszenica zwyczajna ozima");
    await expect(a).toContainText("100% of the parcel lies on “Przy drodze” (91% of the field)");
    await expect(a.getByRole("radio", { name: "Link to field" })).toHaveAttribute("aria-checked", "true");
    await expect(a.getByLabel("Field")).toHaveValue(road);
    await expect(a.getByLabel("Crop in Sierra")).toHaveValue("winter_wheat");
    await expect(a.getByRole("switch", { name: "Set as the main crop of season 2026" })).toBeChecked();

    const b = parcelCard(page, "B");
    await expect(b.getByRole("radio", { name: "New field" })).toHaveAttribute("aria-checked", "true");
    await expect(b).toContainText("Lies on no field in Sierra");
    await b.getByLabel("New field's name").fill("Rzepak za drogą");

    const c = parcelCard(page, "C");
    if (isMobile) await expectTapTargets(c.getByRole("radio", { name: "Leave out" }), c.getByLabel("Crop in Sierra"));
    await c.getByRole("radio", { name: "Leave out" }).click();
    await expect(page.getByText("1 linked to a field · 1 new field · 1 left out · crops on 2 fields")).toBeVisible();
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(toast(page).filter({ hasText: `${SEASON} application imported` })).toBeVisible();

    // The season's application: by field, declared against Sierra's area.
    await expect(page.getByText(/Imported .* · Olga Owner · 2 agricultural parcels · Producer no\. 062345678/)).toBeVisible();
    await expect(page.getByText("Left out on import: C")).toBeVisible();
    const main = page.getByRole("main");
    await expect(main.getByRole("link", { name: "Przy drodze" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Rzepak za drogą" })).toBeVisible();
    await expect(main.getByText("declared 5.47 ha", { exact: false }).first()).toBeVisible();

    const crops = await farm.api.get<{ fieldName: string; crop: string }[]>(`/crops?season=${SEASON}`);
    expect(crops.map((x) => [x.fieldName, x.crop]).sort()).toEqual([
      ["Przy drodze", "winter_wheat"],
      ["Rzepak za drogą", "winter_rapeseed"],
    ]);

    // A spraying on the matched field: the record's location is the agricultural parcel.
    const product = (await farm.api.post("/products", { name: "Mustang Forte 195 SE", kind: "plant_protection", unit: "l", registrationNo: "R-47/2011" })).id;
    const cropId = (await farm.api.get<{ id: string }[]>(`/crops?season=${SEASON}&fieldId=${road}`))[0]!.id;
    await farm.api.post("/treatments", { fieldId: road, cropId, season: SEASON, kind: "spraying", date: `${SEASON}-04-20`, startTime: "06:30", areaHa: 5, bbch: 25, reason: "Chwasty", products: [{ productId: product, dose: 0.8 }] });
    await page.goto(`/records/protection?season=${SEASON}`);
    await expect(page.getByText(`agricultural parcels A (ARiMR application ${SEASON})`).locator("visible=true")).toBeVisible();
    await expect(page.getByText("The record is complete").first()).toBeVisible();

    // The field's page: the declared area next to Sierra's, with the difference.
    await page.goto(`/assets/${road}`);
    const card = page.getByLabel(`ARiMR application ${SEASON}`);
    await expect(card).toContainText("pszenica zwyczajna ozima");
    await expect(card).toContainText("5.47 ha");
    await expect(card).toContainText("+0.53");
  });

  test("a corrected application shows what changed and replaces the season's parcels; an employee only reads", async ({ page, farm, isMobile }) => {
    const { road } = await twoFields(farm);
    await openImport(page, isMobile);
    await page.locator('input[type="file"]').setInputFiles(`${FIXTURES}/ewniosekplus-uprawy.gml`);
    await parcelCard(page, "C").getByRole("radio", { name: "Leave out" }).click();
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(toast(page).filter({ hasText: `${SEASON} application imported` })).toBeVisible();

    await page.locator('input[type="file"]').setInputFiles(`${FIXTURES}/ewniosekplus-uprawy-korekta.gml`);
    await expect(page.getByText(/This year already has an application/)).toBeVisible();
    const a = parcelCard(page, "A");
    await expect(a).toContainText("Changed: area, outline");
    await expect(a).toContainText("Was: pszenica zwyczajna ozima, 5.47 ha");
    await expect(a.getByLabel("Field")).toHaveValue(road);
    await expect(parcelCard(page, "C").getByRole("radio", { name: "Leave out" })).toHaveAttribute("aria-checked", "true");
    await expect(parcelCard(page, "C")).toContainText("Left out before");
    await expect(parcelCard(page, "D")).toContainText("New");
    await expect(page.getByText("No longer in the application – they will be removed from Sierra")).toBeVisible();
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "ARiMR application" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "D – groch siewny" })).toBeVisible();
    const saved = await farm.api.get<{ designation: string; declaredAreaHa: number }[]>(`/lpis/parcels?season=${SEASON}`);
    expect(saved.map((p) => [p.designation, p.declaredAreaHa])).toEqual([
      ["A", 5.28],
      ["D", 1.2],
    ]);

    const worker = await farm.signInAs(await farm.addMember("employee"));
    await worker.page.route(/^https:\/\/([a-z0-9-]+\.)*(gugik\.gov\.pl|geoportal\.gov\.pl|openstreetmap\.org)\//, (route) => route.abort());
    await worker.page.goto(`/fields/arimr?season=${SEASON}`);
    await expect(worker.page.getByRole("main").getByRole("link", { name: "Przy drodze" })).toBeVisible();
    await expect(worker.page.getByRole("button", { name: "Load a corrected application" })).toHaveCount(0);
    await expect(worker.page.locator('input[type="file"]')).toHaveCount(0);
  });
});
