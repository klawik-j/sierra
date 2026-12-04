import { readFile } from "node:fs/promises";
import { day, dialog, expect, expectTapTargets, open, quickAdd, test, toast, type Farm } from "./fixtures";

/** A field of 4 ha with a herbicide bought (10 l for PLN 1,000), used (2 l) and planned (12 l), and a fertilizer used but never bought (600 kg). */
async function farmWithStock(farm: Farm) {
  const field = (await farm.api.post("/assets", { kind: "field", name: "North field", type: "arable", details: { usableAreaHa: 4 } })).id as string;
  const komplet = (await farm.api.post("/products", { name: "Komplet 560 SC", kind: "plant_protection", unit: "l" })).id as string;
  const saletra = (await farm.api.post("/products", { name: "Saletra 34%", kind: "fertilizer", unit: "kg" })).id as string;
  await farm.api.post("/purchases", { date: day(-30), counterparty: "Agro-Sklep", lines: [{ productId: komplet, quantity: 10, unit: "l", netAmount: 92593, vatRate: "8", grossAmount: 100000 }] });
  const treatment = (productId: string, dose: number, date: string, status = "done") => farm.api.post("/treatments", { fieldId: field, season: 2041, kind: "spraying", status, date, areaHa: 4, products: [{ productId, dose }] });
  await treatment(komplet, 0.5, day(-10));
  await treatment(komplet, 3, day(5), "planned");
  await treatment(saletra, 150, day(-5));
  return { field, komplet, saletra };
}

test.describe("stock levels", () => {
  test("stock from purchases and treatments; a negative stock fixed with a purchase in one tap; a count with its correction", async ({ page, farm, isMobile }) => {
    await farmWithStock(farm);
    await page.goto("/");
    await open(page, "Stock", isMobile);
    const main = page.getByRole("main");

    // What needs attention comes first, most urgent first, with its fix.
    const flagged = main.getByRole("list", { name: "Needs attention" }).getByRole("listitem").filter({ has: page.getByRole("link") });
    await expect(flagged).toHaveCount(2);
    const attention = flagged.first();
    await expect(attention.getByRole("link")).toHaveText("Saletra 34%");
    await expect(attention).toContainText("600 kg more used than bought.");
    await expect(main.getByText("Planned treatments are 4 l short (need 12 l, have 8 l).")).toBeVisible();
    await expect(main.getByText("PLN 800.00", { exact: true }).first()).toBeVisible();
    if (isMobile) await expectTapTargets(attention.getByRole("button", { name: "Add purchase" }), main.getByRole("list", { name: "Stock" }).getByRole("link", { name: /^Komplet 560 SC/ }));

    await attention.getByRole("button", { name: "Add purchase" }).click();
    const purchase = dialog(page, "New purchase");
    await expect(purchase.getByRole("combobox", { name: /^Product/ })).toHaveValue(/.+/);
    await purchase.getByRole("textbox", { name: "Quantity" }).fill("1");
    await purchase.getByRole("combobox", { name: /^Unit/ }).selectOption("t");
    await purchase.getByRole("textbox", { name: /^Line amount \(gross\)/ }).fill("2000");
    await purchase.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Purchase added" })).toBeVisible();
    await expect(main.getByText("600 kg more used than bought.")).toHaveCount(0);

    // The list: big numbers, badges; on a desktop a table sorted by any column.
    if (isMobile) {
      const list = main.getByRole("list", { name: "Stock" });
      await expect(list.getByRole("link", { name: /^Saletra 34%/ })).toContainText("400 kg");
      await expect(list.getByRole("link", { name: /^Komplet 560 SC/ })).toContainText("Short for plans");
    } else {
      const table = main.getByRole("table");
      await expect(table.getByRole("row", { name: /Saletra 34%/ })).toContainText("400 kg");
      await table.getByRole("button", { name: "Stock" }).click();
      await expect(table.getByRole("row").nth(1)).toContainText("Komplet 560 SC");
      await table.getByRole("button", { name: "Stock" }).click();
      await expect(table.getByRole("row").nth(1)).toContainText("Saletra 34%");
      const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click()]);
      const csv = (await readFile(await file.path(), "utf8")).replace("\ufeff", "");
      expect(csv.split("\r\n")[0]).toBe('"Product","Kind","Unit","Stock","Bought","Used","Corrections","Planned","After plans","Minimum","Value (PLN)","Quantity without a price","Last movement","Warnings"');
      expect(csv).toContain('"Komplet 560 SC","Plant protection product","l",8,10,2,0,12,-4,,800,0,');
    }

    // The product's page: on hand, planned use, the value's parts and the history; a count corrects the records.
    await main.getByRole("link", { name: /^Komplet 560 SC/ }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Komplet 560 SC" })).toBeVisible();
    await expect(main.getByText("On hand", { exact: true })).toBeVisible();
    await expect(main.getByText("Planned use", { exact: true })).toBeVisible();
    await main.getByRole("button", { name: "Stock count", exact: true }).click();
    const count = dialog(page, /^Record stock/);
    await count.getByRole("textbox", { name: "Quantity" }).fill("7.5");
    await expect(count.getByText("Records say: 8 l")).toBeVisible();
    await expect(count.getByText("Correction: −0.5 l")).toBeVisible();
    await count.getByRole("textbox", { name: "Notes" }).fill("Spilled canister");
    await count.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Stock recorded" })).toBeVisible();
    const history = main.getByRole("list", { name: "History" });
    await expect(history.getByRole("listitem").first()).toContainText("counted 7.5 l · Spilled canister");
    await expect(history.getByRole("listitem").first()).toContainText("−0.5 l");
    await expect(main.getByText("PLN 750.00", { exact: true }).first()).toBeVisible();

    // A minimum makes it low.
    await main.getByRole("button", { name: "Minimum", exact: true }).click();
    await dialog(page, /^Minimum stock/).getByRole("textbox", { name: /^Minimum/ }).fill("10");
    await dialog(page, /^Minimum stock/).getByRole("button", { name: "Save" }).click();
    await expect(main.getByText("Below the minimum: 7.5 l in stock, minimum 10 l.")).toBeVisible();

    // The count is corrected from the history, then deleted: the records' 8 l are back.
    await history.getByRole("button", { name: /Stock count/ }).click();
    const edit = dialog(page, /^Correct entry/);
    await edit.getByRole("button", { name: "Delete" }).click();
    await dialog(page, "Delete the entry?").getByRole("button", { name: "Delete" }).click();
    await expect(toast(page).filter({ hasText: "Entry deleted" })).toBeVisible();
    await expect(history.getByText("Stock count")).toHaveCount(0);
  });

  test("the treatment form's product picker says what is in stock", async ({ page, farm }) => {
    await farmWithStock(farm);
    await page.goto("/");
    await quickAdd(page, "Treatment");
    const form = dialog(page, "Record a treatment");
    await form.getByRole("button", { name: "Pick a product…" }).click();
    const picker = dialog(page, "Add a product");
    await expect(picker.getByRole("radio", { name: /^Komplet 560 SC/ })).toContainText("in stock: 8 l");
    await expect(picker.getByRole("radio", { name: /^Saletra 34%/ })).toContainText("in stock: −600 kg");
    await picker.getByRole("radio", { name: /^Komplet 560 SC/ }).click();
    await expect(form.getByText("in stock: 8 l")).toBeVisible();
  });

  test("an employee sees quantities and warnings, but no value, prices or fixes", async ({ farm }) => {
    const { komplet } = await farmWithStock(farm);
    const worker = await farm.signInAs(await farm.addMember("employee"));
    await worker.page.goto("/stock");
    const main = worker.page.getByRole("main");
    await expect(main.getByText("600 kg more used than bought.")).toBeVisible();
    await expect(main.getByText("Value", { exact: true })).toHaveCount(0);
    await expect(main.getByText(/PLN/)).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Add purchase" })).toHaveCount(0);
    await expect(main.getByText("Prices and value are for the owner and admins.", { exact: false })).toBeVisible();
    await worker.page.goto(`/products/${komplet}`);
    await expect(main.getByText("Agro-Sklep")).toHaveCount(0);
    await expect(main.getByRole("list", { name: "History" })).toContainText("Purchase");
    await expect(main.getByRole("button", { name: "Stock count", exact: true })).toHaveCount(0);
  });
});
