import { dialog, expect, expectTapTargets, open, test, toast } from "./fixtures";

test.describe("farm economics", () => {
  test("purchases price the treatments, costs and a sale are added, and the field's result is shown per hectare", async ({ page, farm, isMobile }) => {
    const field = (await farm.api.post("/assets", { kind: "field", name: "North field", type: "arable", details: { usableAreaHa: 4 } })).id as string;
    const crop = (await farm.api.post("/crops", { fieldId: field, season: 2027, crop: "winter_wheat" })).id as string;
    const komplet = (await farm.api.post("/products", { name: "Komplet 560 SC", kind: "plant_protection", unit: "l" })).id as string;
    const saletra = (await farm.api.post("/products", { name: "Saletra 34%", kind: "fertilizer", unit: "kg" })).id as string;
    await farm.api.post("/treatments", { fieldId: field, cropId: crop, season: 2027, kind: "spraying", date: "2026-10-01", areaHa: 4, products: [{ productId: komplet, dose: 0.5 }] });
    await farm.api.post("/treatments", { fieldId: field, cropId: crop, season: 2027, kind: "fertilizing", date: "2026-09-20", areaHa: 4, products: [{ productId: saletra, dose: 150 }] });
    await farm.api.post("/yields", { fieldId: field, cropId: crop, season: 2027, date: null, areaHa: 4, quantity: 30, unit: "t" });
    await page.goto("/");

    await open(page, "Economics", isMobile);
    await page.goto("/economics?season=2027");
    const main = page.getByRole("main");
    await expect(main.getByText("The farm has not said yet whether it is VAT-registered.")).toBeVisible();

    // Nothing bought yet: both products are listed as missing, not counted as zero.
    const gaps = main.getByRole("listitem").filter({ hasText: "no purchase with a price" });
    await expect(gaps).toHaveCount(2);
    await gaps.filter({ hasText: "Komplet 560 SC" }).getByRole("button", { name: "Add purchase" }).click();
    const purchase = dialog(page, "New purchase");
    await expect(purchase.getByRole("combobox", { name: /^Product/ })).toHaveValue(komplet);
    await purchase.getByRole("textbox", { name: "Quantity" }).fill("10");
    await purchase.getByRole("textbox", { name: /^Line amount \(gross\)/ }).fill("1000");
    await expect(purchase.getByText("Net: PLN 925.93")).toBeVisible();
    await purchase.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Purchase added" })).toBeVisible();
    await expect(gaps).toHaveCount(1);

    // The farm is VAT-registered: net amounts count from now on.
    await main.getByRole("button", { name: "Choose" }).click();
    await dialog(page, "How to count VAT?").getByRole("button", { name: /^VAT-registered/ }).click();
    await expect(main.getByText("Net amounts count – VAT-registered")).toBeVisible();

    // Fertilizer bought by the tonne, used in kilograms.
    await main.getByRole("radio", { name: "Purchases" }).click();
    await page.getByRole("button", { name: "New purchase" }).click();
    const second = dialog(page, "New purchase");
    await second.getByRole("combobox", { name: "Seller" }).fill("Agro-Handel");
    await second.getByRole("combobox", { name: /^Product/ }).selectOption({ label: "Saletra 34%" });
    await second.getByRole("textbox", { name: "Quantity" }).fill("2");
    await second.getByRole("combobox", { name: /^Unit/ }).selectOption("t");
    await second.getByRole("textbox", { name: /^Line amount \(net\)/ }).fill("3800");
    await expect(second.getByText("= PLN 1,900.00/t")).toBeVisible();
    await second.getByRole("button", { name: "Save" }).click();
    await expect(main.getByText("Saletra 34% 2 t")).toBeVisible();

    // A contract service on the field, and a tax for the whole farm.
    await main.getByRole("radio", { name: "Costs" }).click();
    await page.getByRole("button", { name: "New cost" }).click();
    let cost = dialog(page, "New cost");
    await cost.getByRole("textbox", { name: "Description" }).fill("Contract harvesting");
    await cost.getByRole("radio", { name: "Field", exact: true }).click();
    await cost.getByRole("combobox", { name: /^Field/ }).selectOption({ label: "North field" });
    await expect(cost.getByRole("combobox", { name: /^Crop/ })).toHaveValue(crop);
    await cost.getByRole("textbox", { name: /^Amount \(net\)/ }).fill("1200");
    await cost.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Cost added" })).toBeVisible();
    await page.getByRole("button", { name: "New cost" }).click();
    cost = dialog(page, "New cost");
    await cost.getByRole("combobox", { name: /^Kind of cost/ }).selectOption("tax");
    await cost.getByRole("textbox", { name: /^Amount \(net\)/ }).fill("400");
    await cost.getByRole("combobox", { name: "VAT" }).selectOption("");
    await cost.getByRole("button", { name: "Save" }).click();
    await expect(main.getByText("Whole farm")).toBeVisible();

    // The wheat sold at a price per tonne.
    await main.getByRole("radio", { name: "Revenue" }).click();
    await page.getByRole("button", { name: "New revenue" }).click();
    const sale = dialog(page, "New revenue");
    await sale.getByRole("combobox", { name: /^Crop/ }).selectOption({ label: "Winter wheat" });
    await sale.getByRole("textbox", { name: "Quantity" }).fill("30");
    await sale.getByRole("radio", { name: "Price per t" }).click();
    await sale.getByRole("textbox", { name: /^Price per t \(net\)/ }).fill("900");
    await expect(sale.getByText("Total: PLN 27,000.00")).toBeVisible();
    await sale.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Revenue added" })).toBeVisible();

    // The result: 27 000 − (185.19 + 1 140 + 1 200) − 400 = 24 074.81, or 6 018.70 per hectare.
    await main.getByRole("radio", { name: "Result" }).click();
    await expect(main.getByText("What is missing")).toHaveCount(0);
    const row = main.getByRole("button", { name: /North field/ });
    await expect(row).toContainText("PLN 24,074.81");
    await expect(row).toContainText("PLN 6,018.70");
    await row.click();
    await expect(main.getByRole("row", { name: /Gross margin PLN 24,474.81/ })).toBeVisible();
    await expect(main.getByText("price from purchase: PLN 3,800.00 for 2 t")).toBeVisible();
    await expect(main.getByText("Komplet 560 SC 2 l = PLN 185.19")).toBeVisible();
    await main.getByRole("radio", { name: "Crops" }).click();
    await expect(main.getByRole("button", { name: /Winter wheat/ })).toContainText("PLN 24,074.81");

    // The treatment log shows what each treatment's products cost.
    await open(page, "Crops", isMobile);
    await page.goto("/crops?season=2027&view=treatments");
    await expect(page.getByText("Products cost: PLN 1,140.00")).toBeVisible();
  });

  test("a flat-rate farmer's sale defaults to 7% RR, and a subsidy to no VAT", async ({ page, farm, isMobile }) => {
    expect(farm.orgId).toBeTruthy();
    await page.goto("/");
    await open(page, "Economics", isMobile);
    await page.getByRole("main").getByRole("radio", { name: "Revenue" }).click();
    await page.getByRole("button", { name: "New revenue" }).click();
    const form = dialog(page, "New revenue");
    await expect(form.getByRole("combobox", { name: "VAT" })).toHaveValue("7rr");
    await form.getByRole("radio", { name: "Subsidy" }).click();
    await expect(form.getByRole("combobox", { name: "VAT" })).toHaveValue("");
    await form.getByRole("textbox", { name: /^Amount \(gross\)/ }).fill("2086");
    await expect(form.getByText(/^Net:/)).toHaveCount(0);
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Revenue added" })).toBeVisible();
    await expect(page.getByRole("main").getByText("PLN 2,086.00")).toBeVisible();
  });

  test("on a phone, the buttons of the report are big enough for a finger", async ({ page, farm, isMobile }) => {
    test.skip(!isMobile, "the desktop layout keeps its compact controls");
    const field = (await farm.api.post("/assets", { kind: "field", name: "Thumb field", type: "arable", details: { usableAreaHa: 2 } })).id as string;
    const p = (await farm.api.post("/products", { name: "Roundup", kind: "plant_protection", unit: "l" })).id as string;
    await farm.api.post("/treatments", { fieldId: field, season: 2027, kind: "spraying", date: "2026-10-01", areaHa: 2, products: [{ productId: p, dose: 3 }] });
    const unmeasured = (await farm.api.post("/assets", { kind: "field", name: "Unmeasured field", type: "arable" })).id as string;
    await farm.api.post("/treatments", { fieldId: unmeasured, season: 2027, kind: "tillage", date: "2026-09-01", areaHa: 1 });
    await page.goto("/economics?season=2027");
    const main = page.getByRole("main");
    // Nothing is bought, no crop is set and one field has no area: the report offers a way to fill each gap.
    await expectTapTargets(
      main.getByRole("button", { name: "Choose" }),
      main.getByRole("button", { name: "Whole farm details" }),
      main.getByRole("button", { name: "Add purchase" }),
      main.getByRole("link", { name: "Open field" }),
      main.getByRole("button", { name: "Set the crop" }).first(),
    );
    await expectTapTargets(main.getByRole("radio", { name: "Purchases" }), main.getByRole("radio", { name: "Crops" }));
    await main.getByRole("button", { name: /Thumb field/ }).click();
    await expectTapTargets(main.getByRole("button", { name: "no price – add a purchase" }));
    // The forms' switches as well.
    await main.getByRole("radio", { name: "Revenue" }).click();
    await page.getByRole("button", { name: "New revenue" }).click();
    const form = dialog(page, "New revenue");
    await expectTapTargets(form.getByRole("radio", { name: "Subsidy" }), form.getByRole("radio", { name: "Straw" }), form.getByRole("radio", { name: "Gross" }), form.getByRole("radio", { name: "Price per t" }));
  });

  test("a deleted field keeps its area and figures in the report, and says it is deleted", async ({ page, farm }) => {
    const sold = (await farm.api.post("/assets", { kind: "field", name: "Sold field", type: "arable", details: { usableAreaHa: 4.87 } })).id as string;
    const kept = (await farm.api.post("/assets", { kind: "field", name: "Kept field", type: "arable", details: { usableAreaHa: 1.31 } })).id as string;
    const old = (await farm.api.post("/assets", { kind: "field", name: "Unmeasured old field", type: "arable" })).id as string;
    const wheat = (await farm.api.post("/crops", { fieldId: sold, season: 2026, crop: "winter_wheat" })).id as string;
    await farm.api.post("/crops", { fieldId: kept, season: 2026, crop: "winter_wheat" });
    const entry = { date: "2025-10-15", season: 2026, vatRate: "zw", netAmount: 123000, grossAmount: 123000 };
    await farm.api.post("/costs", { ...entry, category: "rent", fieldId: sold, cropId: wheat });
    await farm.api.post("/costs", { ...entry, category: "tax" });
    await farm.api.post("/treatments", { fieldId: old, season: 2026, kind: "tillage", date: "2025-09-01", areaHa: 1 });
    for (const id of [sold, old]) await farm.api.delete(`/assets/${id}`);

    await page.goto("/economics?season=2026");
    const main = page.getByRole("main");
    const row = main.getByRole("button", { name: /^Sold field \(deleted\)/ });
    await expect(row).toContainText("4.87 ha");
    await expect(row).toContainText("-PLN 2,199.27");
    await expect(main.getByRole("button", { name: /^Kept field/ })).toContainText("-PLN 260.73");
    await row.click();
    await expect(main.getByText("This field was deleted. Its records stay in the reports, with the area it had when it was deleted.")).toBeVisible();
    await expect(main.getByText("Sold field (deleted): no area")).toHaveCount(0);

    // A deleted field that never had an area is still listed, but it cannot be opened or given a crop.
    const gaps = main.getByRole("listitem").filter({ hasText: "Unmeasured old field (deleted):" });
    await expect(gaps).toHaveCount(2);
    await expect(gaps.getByRole("link")).toHaveCount(0);
    await expect(gaps.getByRole("button")).toHaveCount(0);
  });

  test("an employee sees no money: no economics screen and no costs on treatments", async ({ farm }) => {
    const field = (await farm.api.post("/assets", { kind: "field", name: "South field", type: "arable", details: { usableAreaHa: 2 } })).id as string;
    const p = (await farm.api.post("/products", { name: "Roundup", kind: "plant_protection", unit: "l" })).id as string;
    await farm.api.post("/purchases", { date: "2026-03-01", lines: [{ productId: p, quantity: 20, unit: "l", netAmount: 60000, grossAmount: 64800 }] });
    await farm.api.post("/treatments", { fieldId: field, season: 2026, kind: "spraying", date: "2026-04-01", areaHa: 2, products: [{ productId: p, dose: 3 }] });
    const worker = await farm.addMember("employee");
    const { page } = await farm.signInAs(worker);
    await page.goto("/crops?season=2026&view=treatments");
    await expect(page.getByText("Roundup")).toBeVisible();
    await expect(page.getByText(/Products cost/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Economics" })).toHaveCount(0);
    await page.goto("/economics");
    await expect(page.getByText("For the owner and managers only")).toBeVisible();
  });
});
