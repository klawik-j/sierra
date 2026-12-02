import type { Locator, Page } from "@playwright/test";
import { day, dialog, expect, expectTapTargets, open, quickAdd, test, toast } from "./fixtures";

/** Opens the product picker of a treatment form and takes the product with this label. */
async function pickProduct(page: Page, form: Locator, label: string | RegExp) {
  await form.getByRole("button", { name: "Pick a product…" }).click();
  await dialog(page, "Add a product").getByRole("radio", { name: label }).click();
}

test.describe("crops, products, treatments and yields", () => {
  test("a crop is set for the season, a spraying with two products is recorded, a yield follows, and the field shows its history", async ({ page, farm, isMobile }) => {
    const field = (await farm.api.post("/assets", { kind: "field", name: "North field", type: "arable", details: { usableAreaHa: 4 } })).id as string;
    await farm.api.post("/assets", { kind: "machine", name: "Zetor", type: "tractor" });
    await page.goto("/");

    // The product list: kept by the owner.
    await open(page, "Products", isMobile);
    await expect(page.getByText("The product list is empty")).toBeVisible();
    await page.getByRole("main").getByRole("button", { name: "New product" }).first().click();
    const product = dialog(page, "New product");
    await product.getByRole("textbox", { name: "Name", exact: true }).fill("Komplet 560 SC");
    await expect(product.getByRole("combobox", { name: /^Kind/ })).toHaveValue("plant_protection");
    await expect(product.getByRole("combobox", { name: /^Unit/ })).toHaveValue("l");
    await product.getByLabel("Authorisation number").fill("R-34/2011");
    await product.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Product added" })).toBeVisible();
    await expect(page.getByText("Plant protection product · litres (l) · R-34/2011")).toBeVisible();

    // The season's crop, from the farm-wide view.
    await open(page, "Crops", isMobile);
    const card = page.getByRole("main").getByRole("listitem").filter({ hasText: "North field" });
    await expect(card.getByText("No crop set")).toBeVisible();
    await card.getByRole("button", { name: "Set the crop" }).click();
    const crop = dialog(page, "Set the crop");
    await crop.getByRole("combobox", { name: /^Crop/ }).selectOption({ label: "Winter wheat" });
    await crop.getByLabel("Variety").fill("RGT Kilimanjaro");
    await crop.getByRole("button", { name: "Save" }).click();
    await expect(card.getByRole("button", { name: /Winter wheat/ })).toBeVisible();

    // The treatment: field, crop and area come from the card; two products, one added on the spot.
    await card.getByRole("button", { name: "Record a treatment" }).click();
    const form = dialog(page, "Record a treatment");
    await expect(form.getByRole("radio", { name: "Spraying" })).toHaveAttribute("aria-checked", "true");
    await expect(form.getByRole("combobox", { name: /^Field/ })).toHaveValue(field);
    await expect(form.getByRole("combobox", { name: /^Crop/ })).toContainText("Winter wheat");
    await expect(form.getByLabel("Treated area (ha)")).toHaveValue("4");
    await form.getByLabel("Treated area (ha)").fill("3,5");
    await pickProduct(page, form, "Komplet 560 SC (l)");
    await expect(dialog(page, "Add a product")).toHaveCount(0);
    await form.getByLabel("Komplet 560 SC: Dose per ha").fill("0,5");
    await expect(form.getByLabel("Komplet 560 SC: Total")).toHaveValue("1.75");
    await form.getByRole("button", { name: "New product" }).click();
    const extra = dialog(page, "New product");
    await extra.getByRole("textbox", { name: "Name", exact: true }).fill("Atpolan 80 EC");
    await extra.getByRole("combobox", { name: /^Kind/ }).selectOption("other");
    await extra.getByRole("combobox", { name: /^Unit/ }).selectOption("ml");
    await extra.getByRole("button", { name: "Save" }).click();
    await expect(form.getByLabel("Atpolan 80 EC: Total")).toBeVisible();
    await form.getByLabel("Atpolan 80 EC: Total").fill("350");
    await expect(form.getByLabel("Atpolan 80 EC: Dose per ha")).toHaveValue("100");
    await form.getByLabel("Reason for the treatment").fill("Broadleaf weeds");
    await form.getByLabel("BBCH stage").fill("13");
    await form.getByRole("button", { name: "Zetor" }).click();
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Treatment recorded" })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);

    // The field's own page tells its story by season.
    await card.getByRole("link", { name: "North field" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "North field" })).toBeVisible();
    const history = page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("heading", { name: /^Harvest \d{4}$/ }) }).first();
    await expect(history.getByRole("button", { name: /Winter wheat · RGT Kilimanjaro/ })).toBeVisible();
    await expect(history.getByText("Komplet 560 SC")).toBeVisible();
    await expect(history.getByText("0.5 l/ha · 1.75 l")).toBeVisible();
    await expect(history.getByText("100 ml/ha · 350 ml")).toBeVisible();
    await expect(history.getByText(/Broadleaf weeds · Done by Olga Owner/)).toBeVisible();

    // A yield, entered per hectare.
    await page.getByRole("main").getByRole("button", { name: "Record a yield" }).click();
    const harvest = dialog(page, "Record a yield");
    await expect(harvest.getByLabel("Harvested area (ha)")).toHaveValue("4");
    await harvest.getByRole("radio", { name: "per hectare" }).click();
    await harvest.getByLabel(/Yield per hectare/).fill("8,2");
    await expect(harvest.getByText("Total: 32.8 t")).toBeVisible();
    await harvest.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Yield recorded" })).toBeVisible();
    await expect(page.getByRole("main").getByText("32.8 t")).toBeVisible();

    // The farm-wide log lists it, and the used product can no longer change its unit.
    await open(page, "Crops", isMobile);
    await page.getByRole("radio", { name: "Treatments" }).click();
    await expect(page.getByRole("main").getByText("Spraying · North field")).toBeVisible();
    await open(page, "Products", isMobile);
    await page.getByRole("main").getByRole("listitem").filter({ hasText: "Komplet 560 SC" }).getByRole("button", { name: "Edit" }).click();
    await expect(dialog(page, "Edit product").getByRole("combobox", { name: /^Unit/ })).toBeDisabled();
  });

  test("a finished field ticket asks the employee for the treatment, with the field, the day and the ticket filled in", async ({ farm }) => {
    const worker = await farm.addMember("employee");
    const field = (await farm.api.post("/assets", { kind: "field", name: "Meadow plot", type: "arable", details: { usableAreaHa: 2.5 } })).id as string;
    await farm.api.post("/products", { name: "Saletra 34", kind: "fertilizer", unit: "kg" });
    const ticket = await farm.api.post("/tickets", { title: "Spread nitrogen", status: "in_progress", assetIds: [field], assigneeIds: [worker.id] });
    const { page: phone } = await farm.signInAs(worker);

    await phone.goto(`/tickets?t=${ticket.id}`);
    const drawer = phone.getByRole("dialog");
    await drawer.getByRole("button", { name: "Mark done" }).click();
    await expect(drawer.getByText("The ticket is done. Record the treatment")).toBeVisible();
    await drawer.getByRole("button", { name: "Record a treatment: Meadow plot" }).click();

    const form = dialog(phone, "Record a treatment");
    await expect(form.getByText(`From ticket ${ticket.key}`)).toBeVisible();
    await expect(form.getByRole("combobox", { name: /^Field/ })).toHaveValue(field);
    await expect(form.getByLabel("Date")).toHaveValue(day());
    await expect(form.getByRole("combobox", { name: /^Done by/ })).toHaveValue(worker.id);
    await form.getByRole("radio", { name: "Fertilizing" }).click();
    await expect(form.getByLabel("Reason for the treatment")).toHaveCount(0);
    await pickProduct(phone, form, "Saletra 34 (kg)");
    await form.getByLabel("Saletra 34: Dose per ha").fill("150");
    await expect(form.getByLabel("Saletra 34: Total")).toHaveValue("375");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(phone).filter({ hasText: "Treatment recorded" })).toBeVisible();

    await expect(drawer.getByText("Fertilizing", { exact: true })).toBeVisible();
    await expect(drawer.getByText("150 kg/ha · 375 kg")).toBeVisible();
    await expect(drawer.getByRole("button", { name: /Record a treatment: Meadow plot/ })).toHaveCount(0);

    // Planning crops and keeping the product list are for managers; the employee only records.
    await phone.goto(`/assets/${field}`);
    await expect(phone.getByRole("main").getByRole("button", { name: "Record a treatment" })).toBeVisible();
    await expect(phone.getByRole("main").getByRole("button", { name: "Set the crop" })).toHaveCount(0);
    await phone.goto("/products");
    await expect(phone.getByRole("main").getByRole("button", { name: "Edit" })).toHaveCount(0);
  });

  test("editing a treatment keeps the recorded amounts; a new area recalculates the totals from the doses", async ({ page, farm }) => {
    const field = (await farm.api.post("/assets", { kind: "field", name: "Edited field", type: "arable" })).id as string;
    const adjuvant = (await farm.api.post("/products", { name: "Atpolan 80 EC", kind: "other", unit: "ml" })).id as string;
    await farm.api.post("/treatments", { fieldId: field, season: 2027, kind: "spraying", date: day(), areaHa: 5.5, products: [{ productId: adjuvant, quantity: 500 }] });
    const amounts = async () => (await farm.api.get(`/treatments?fieldId=${field}`))[0].products[0];

    await page.goto(`/assets/${field}`);
    await page.getByRole("main").getByRole("button", { name: /^Spraying/ }).click();
    const form = dialog(page, "Edit treatment");
    await expect(form.getByLabel("Atpolan 80 EC: Total")).toHaveValue("500");
    await form.getByLabel("BBCH stage").fill("14");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Treatment recorded" })).toBeVisible();
    expect(await amounts()).toMatchObject({ dose: 90.909091, quantity: 500 });

    await page.getByRole("main").getByRole("button", { name: /^Spraying/ }).click();
    await form.getByLabel("Treated area (ha)").fill("5");
    await expect(form.getByLabel("Atpolan 80 EC: Total")).toHaveValue("454.5455");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await amounts()).toMatchObject({ dose: 90.9091, quantity: 454.5455 });
  });

  test("with a long product list, a product is found by typing part of its name; kinds stay grouped, the likely one first", async ({ page, farm }) => {
    const field = (await farm.api.post("/assets", { kind: "field", name: "Long list field", type: "arable", details: { usableAreaHa: 2 } })).id as string;
    const list = [
      ["Mustang Forte 195 SE", "plant_protection", "l"],
      ["Komplet 560 SC", "plant_protection", "l"],
      ["Saletra amonowa 34%", "fertilizer", "kg"],
      ["Polifoska 6", "fertilizer", "kg"],
      ["Mocznik 46%", "fertilizer", "kg"],
      ["RGT Kilimanjaro C1", "seed", "kg"],
      ["Atpolan 80 EC", "other", "ml"],
      ["Stary oprysk", "plant_protection", "l"],
    ];
    for (const [name, kind, unit] of list) await farm.api.post("/products", { name, kind, unit });
    // A used product that was deleted is archived: old records keep it, new ones are not offered it.
    const old = (await farm.api.get("/products")).find((p: { name: string }) => p.name === "Stary oprysk").id as string;
    await farm.api.post("/treatments", { fieldId: field, season: 2027, kind: "spraying", date: day(-30), areaHa: 2, products: [{ productId: old, dose: 1 }] });
    await farm.api.delete(`/products/${old}`);

    await page.goto(`/assets/${field}`);
    await page.getByRole("main").getByRole("button", { name: "Record a treatment" }).click();
    const form = dialog(page, "Record a treatment");
    await form.getByRole("radio", { name: "Fertilizing" }).click();
    await form.getByRole("button", { name: "Pick a product…" }).click();
    const picker = dialog(page, "Add a product");
    const offered = picker.getByRole("radio");
    await expect(offered).toHaveCount(7);
    await expect(picker.getByRole("radio", { name: /Stary oprysk/ })).toHaveCount(0);
    // A fertilizing lists fertilizers first, each kind under its heading.
    await expect(offered.first()).toHaveAccessibleName("Mocznik 46% (kg)");
    await expect(picker.getByRole("listitem").first()).toContainText("Fertilizer");
    await expect(picker.getByText("Plant protection product", { exact: true })).toBeVisible();

    // Part of the name, in any case, is enough.
    await picker.getByRole("textbox", { name: "Search" }).fill("FOS");
    await expect(offered).toHaveCount(1);
    await offered.first().click();
    await expect(picker).toHaveCount(0);
    await expect(form.getByLabel("Polifoska 6: Dose per ha")).toBeVisible();

    // The next search starts empty; a name nobody has says so, and the product can still be added from the form.
    await form.getByRole("button", { name: "Pick a product…" }).click();
    await expect(picker.getByRole("textbox", { name: "Search" })).toHaveValue("");
    await expect(offered).toHaveCount(7);
    await picker.getByRole("textbox", { name: "Search" }).fill("kilim");
    await expect(offered).toHaveAccessibleName("RGT Kilimanjaro C1 (kg)");
    await picker.getByRole("textbox", { name: "Search" }).fill("no such product");
    await expect(picker.getByText("Nothing found")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);
    await expect(form).toBeVisible();
    await form.getByRole("button", { name: "New product" }).click();
    await expect(dialog(page, "New product").getByRole("combobox", { name: /^Kind/ })).toHaveValue("fertilizer");
    await dialog(page, "New product").getByRole("button", { name: "Cancel" }).click();

    await form.getByLabel("Polifoska 6: Dose per ha").fill("200");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Treatment recorded" })).toBeVisible();
    const saved = (await farm.api.get(`/treatments?fieldId=${field}`)).find((x: { kind: string }) => x.kind === "fertilizing");
    expect(saved.products).toMatchObject([{ productName: "Polifoska 6", dose: 200, quantity: 400 }]);
  });

  test("on a phone, what is tapped to record field work is big enough for a finger", async ({ page, farm, isMobile }) => {
    test.skip(!isMobile, "the desktop layout keeps its compact controls");
    const field = (await farm.api.post("/assets", { kind: "field", name: "Thumb field", type: "arable", details: { usableAreaHa: 3 } })).id as string;
    await farm.api.post("/assets", { kind: "machine", name: "Zetor", type: "tractor" });
    await farm.api.post("/crops", { fieldId: field, season: 2027, crop: "winter_wheat" });
    await farm.api.post("/products", { name: "Saletra 34", kind: "fertilizer", unit: "kg" });
    const ticket = await farm.api.post("/tickets", { title: "Spread nitrogen", status: "done", assetIds: [field] });
    const main = page.getByRole("main");

    await page.goto(`/tickets?t=${ticket.id}`);
    await expectTapTargets(page.getByRole("dialog").getByRole("button", { name: "Record a treatment: Thumb field" }));
    await farm.api.post("/treatments", { fieldId: field, season: 2027, kind: "tillage", date: day(), areaHa: 3, ticketId: ticket.id });

    await page.goto(`/assets/${field}`);
    const history = main.locator("section").filter({ has: page.getByRole("heading", { name: "Crops and treatments" }) });
    await expectTapTargets(
      history.getByRole("button", { name: "Record a treatment" }),
      history.getByRole("button", { name: "Record a yield" }),
      history.getByRole("button", { name: /Winter wheat/ }),
      history.getByRole("button", { name: "Add a crop" }),
      history.getByRole("button", { name: ticket.key }),
    );
    await history.getByRole("button", { name: "Record a treatment" }).click();
    await expectTapTargets(dialog(page, "Record a treatment").getByRole("button", { name: "Zetor" }), dialog(page, "Record a treatment").getByRole("button", { name: "Pick a product…" }));
    await dialog(page, "Record a treatment").getByRole("button", { name: "Pick a product…" }).click();
    await expectTapTargets(dialog(page, "Add a product").getByRole("radio", { name: "Saletra 34 (kg)" }));

    await page.goto("/crops?season=2027");
    const card = main.getByRole("listitem").filter({ hasText: "Thumb field" });
    await expectTapTargets(main.getByRole("radio", { name: "Treatments" }), main.getByRole("radio", { name: "Yields" }));
    await expectTapTargets(card.getByRole("link", { name: "Thumb field" }), card.getByRole("button", { name: /Winter wheat/ }), card.getByRole("button", { name: "Add a crop" }), card.getByRole("button", { name: "Record a treatment" }));

    await page.goto("/products");
    await expectTapTargets(main.getByRole("button", { name: "All", exact: true }), main.getByRole("button", { name: "Fertilizer", exact: true }));
  });

  test("the treatment is in the quick-add menu and needs a field and an area", async ({ page, farm }) => {
    void farm;
    await page.goto("/");
    await quickAdd(page, "Treatment");
    const form = dialog(page, "Record a treatment");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByText("This field is required.")).toBeVisible();
    await expect(form.getByText("Enter an area in hectares, e.g. 4.25.")).toBeVisible();
  });
});
