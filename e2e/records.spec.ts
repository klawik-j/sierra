import { readFile } from "node:fs/promises";
import type { Download, Page } from "@playwright/test";
import { day, dialog, expect, expectTapTargets, open, test, toast, type Farm } from "./fixtures";

/** The harvest year work done today belongs to (from August on, next year's). */
const workSeason = (date = day()) => Number(date.slice(0, 4)) + (Number(date.slice(5, 7)) >= 8 ? 1 : 0);

async function download(page: Page, name: string | RegExp): Promise<{ file: Download; bytes: Buffer }> {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).click()]);
  return { file, bytes: await readFile(await file.path()) };
}

/** A PDF's title from its document information, as jsPDF writes it: UTF-16 in a literal string. */
function pdfTitle(bytes: Buffer) {
  const raw = /\/Title \(((?:\\.|[^\\)])*)\)/s.exec(bytes.toString("latin1"))![1]!.replace(/\\(.)/gs, "$1");
  const utf16 = Buffer.from(raw, "latin1").subarray(2);
  return utf16.swap16().toString("utf16le");
}

/** A field on a parcel of Goślinowo, with winter wheat this season and two plant protection products. */
async function wheatField(farm: Farm, name: string) {
  const fieldId = (await farm.api.post("/assets", { kind: "field", name, type: "arable" })).id as string;
  await farm.api.post(`/fields/${fieldId}/parcels`, { teryt: "300303_2.0006.64" });
  const season = workSeason();
  const cropId = (await farm.api.post("/crops", { fieldId, season, crop: "winter_wheat" })).id as string;
  const herbicide = (await farm.api.post("/products", { name: "Mustang Forte 195 SE", kind: "plant_protection", unit: "l", registrationNo: "R-47/2011" })).id as string;
  const fungicide = (await farm.api.post("/products", { name: "Tebu Test 250 EW", kind: "plant_protection", unit: "l" })).id as string;
  return { fieldId, cropId, season, herbicide, fungicide };
}

test.describe("records", () => {
  test("the plant protection record: plans left out, what is missing shown and fixed, then PDF, XLSX, CSV and JSON", async ({ page, farm, isMobile }) => {
    const { fieldId, cropId, season, herbicide, fungicide } = await wheatField(farm, "Za lasem");
    const base = { fieldId, cropId, season, kind: "spraying", date: day(), areaHa: 4 };
    await farm.api.post("/treatments", { ...base, startTime: "06:30", bbch: 25, reason: "Chwasty dwuliścienne", waterLPerHa: 200, products: [{ productId: herbicide, dose: 0.8 }] });
    await farm.api.post("/treatments", { ...base, startTime: "07:00", products: [{ productId: fungicide, dose: 1 }] });
    await farm.api.post("/treatments", { ...base, status: "planned", products: [{ productId: herbicide, dose: 0.8 }] });

    await page.goto("/");
    await open(page, "Records", isMobile);
    await expect(page.getByRole("main").getByRole("status").filter({ hasText: "to complete" })).toContainText("1 line to complete");
    await page.getByRole("link", { name: "Check and download" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Plant protection record" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "to complete" })).toHaveText("1 line to complete");
    await expect(page.getByText("Lines: 2 · treatments: 2 · fields: 1")).toBeVisible();
    const missing = page.getByRole("list", { name: "What is missing" });
    for (const gap of ["No authorisation no.", "No BBCH", "No reason"]) await expect(missing).toContainText(gap);

    // The treatment form opens on the incomplete line; what it lacks is filled in there.
    const fix = page.getByRole("button", { name: "Complete the treatment" }).locator("visible=true");
    if (isMobile) await expectTapTargets(fix, page.getByRole("button", { name: "Download PDF" }));
    await fix.click();
    const form = dialog(page, "Edit treatment");
    await form.getByLabel("BBCH stage").fill("31");
    await form.getByLabel("Reason for the treatment").fill("Septorioza");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Treatment recorded" })).toBeVisible();
    await expect(missing).not.toContainText("No BBCH");
    await expect(missing).toContainText("No authorisation no.");
    await expect(page.getByRole("link", { name: "Add the authorisation no." }).locator("visible=true")).toHaveAttribute("href", `/products/${fungicide}`);

    const csv = await download(page, "Download CSV");
    expect(csv.file.suggestedFilename()).toBe(`Ewidencja-zabiegow-SOR-${farm.name.replaceAll(" ", "-")}-${day().slice(0, 4)}.csv`);
    const lines = csv.bytes.toString("utf8").replace(/^\ufeff/, "").trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('"Data zabiegu";"Godzina rozpoczęcia";"Pole";"Działki rolne (wniosek ARiMR)";"Działki ewidencyjne (identyfikatory)";"Uprawa";"Kod EPPO uprawy";"Faza rozwojowa (BBCH)";"Środek ochrony roślin";"Numer zezwolenia"');
    expect(lines[1]).toBe(`1;"${day()}";"06:30";"Za lasem";;"300303_2.0006.64";"Pszenica ozima";"TRZAW";25;"Mustang Forte 195 SE";"R-47/2011";0,8;"l/ha";4;3,2;200;"Chwasty dwuliścienne";"Olga Owner";`);
    expect(lines[2]).toContain(';31;"Tebu Test 250 EW";;1;"l/ha";4;4;;"Septorioza";"Olga Owner";"brak numeru zezwolenia"');

    const xlsx = await download(page, "Download XLSX");
    expect(xlsx.bytes.subarray(0, 2).toString()).toBe("PK");
    const xml = xlsx.bytes.toString("utf8");
    expect(xml).toContain("Mustang Forte 195 SE");
    expect(xml).toContain("Septorioza");
    expect(xml).toContain('<sheet name="Ewidencja"');

    const json = JSON.parse((await download(page, "Download JSON")).bytes.toString("utf8"));
    expect(json.format).toBe("sierra.plant-protection-record/1");
    expect(json.records.map((r: { product: { name: string }; crop: { eppoCode: string }; bbch: number }) => [r.product.name, r.crop.eppoCode, r.bbch])).toEqual([
      ["Mustang Forte 195 SE", "TRZAW", 25],
      ["Tebu Test 250 EW", "TRZAW", 31],
    ]);

    const pdf = await download(page, "Download PDF");
    expect(pdf.file.suggestedFilename()).toMatch(/\.pdf$/);
    expect(pdf.bytes.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdfTitle(pdf.bytes)).toBe(`Ewidencja zabiegów środkami ochrony roślin – ${farm.name} – 01.01.${day().slice(0, 4)} – 31.12.${day().slice(0, 4)}`);
    expect(pdf.bytes.toString("latin1")).toContain("/BaseFont /Figtree");
  });

  test("an employee reads the record too; a season with nothing done says so", async ({ farm }) => {
    const worker = await farm.addMember("employee");
    const { page } = await farm.signInAs(worker);
    await page.goto(`/records/protection?season=2001`);
    await expect(page.getByRole("heading", { level: 1, name: "Plant protection record" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "No lines" })).toHaveText("No lines in this period");
    await expect(page.getByRole("button", { name: "Download PDF" })).toBeEnabled();
  });

  test("a field card from the field's page, and the season's treatment list filtered and exported", async ({ page, farm, isMobile }) => {
    const { fieldId, cropId, season, herbicide } = await wheatField(farm, "Karta testowa");
    await farm.api.post("/treatments", { fieldId, cropId, season, kind: "spraying", date: day(), startTime: "08:00", areaHa: 4.87, bbch: 30, reason: "Chwasty", products: [{ productId: herbicide, dose: 1 }] });
    const fertilizer = (await farm.api.post("/products", { name: "Saletra", kind: "fertilizer", unit: "kg" })).id as string;
    await farm.api.post("/treatments", { fieldId, cropId, season, kind: "fertilizing", date: day(), areaHa: 4.87, products: [{ productId: fertilizer, dose: 150 }] });
    await farm.api.post("/yields", { fieldId, cropId, season, date: day(), areaHa: 4.87, quantity: 40, unit: "t" });

    await page.goto(`/assets/${fieldId}`);
    await page.getByRole("link", { name: "Field card" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Field card: Karta testowa" })).toBeVisible();
    const main = page.getByRole("main");
    await expect(main.getByText("300303_2.0006.64")).toBeVisible();
    await expect(main.getByText("Mustang Forte 195 SE: 1 l/ha (4.87 l)")).toBeVisible();
    await expect(main.getByText("Saletra: 150 kg/ha (730.5 kg)")).toBeVisible();
    await expect(main.getByText("8.21 t/ha", { exact: false })).toBeVisible();
    const pdf = await download(page, "Download PDF");
    expect(pdf.file.suggestedFilename()).toBe(`Field-card-Karta-testowa-${season}.pdf`);
    expect(pdfTitle(pdf.bytes)).toBe(`Field card – Karta testowa – Harvest ${season}`);

    await open(page, "Records", isMobile);
    await page.getByRole("link", { name: "Open the list" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Treatment list" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "treatments" })).toHaveText("2 treatments · 9.74 ha");
    await page.getByRole("combobox", { name: "Kind", exact: true }).selectOption({ label: "Fertilizing" });
    await expect(page.getByRole("status").filter({ hasText: "treatment" })).toHaveText("1 treatment · 4.87 ha");
    if (isMobile) await expectTapTargets(page.getByRole("button", { name: "Download CSV" }));
    const csv = (await download(page, "Download CSV")).bytes.toString("utf8").replace(/^\ufeff/, "").trim().split("\r\n");
    expect(csv).toHaveLength(2);
    expect(csv[0]).toMatch(/^"Date","Start time","Status","Kind","Field","Crop"/);
    expect(csv[1]).toContain(`"Done","Fertilizing","Karta testowa","Winter wheat",${season},4.87,"Saletra","Fertilizer",150,"kg/ha",730.5`);
    const xlsx = (await download(page, "Download XLSX")).bytes.toString("utf8");
    expect(xlsx).toContain("Saletra");
    expect(xlsx).not.toContain("Mustang");
  });
});
