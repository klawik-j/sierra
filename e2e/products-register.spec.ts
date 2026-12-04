import type { Page } from "@playwright/test";
import { day, dialog, expect, expectTapTargets, test, toast } from "./fixtures";

/** Map tiles and parcel lines come from GUGiK; the tests do not need them. */
const offline = (page: Page) => page.route(/^https:\/\/([a-z0-9-]+\.)*(gugik\.gov\.pl|geoportal\.gov\.pl|openstreetmap\.org)\//, (route) => route.abort());

/** The harvest year field work on today's date is for: from August on, next year's. */
const season = () => (Number(day().slice(5, 7)) < 8 ? Number(day().slice(0, 4)) : Number(day().slice(0, 4)) + 1);

// The server loads a cut of the November 2026 register from a stand-in when it starts (e2e/register.mjs).
test.describe("the official plant protection register", () => {
  test("a product is found in the register by its active substance, picked, and shows its status and label", async ({ page, farm, isMobile }) => {
    await offline(page);
    const field = (await farm.api.post("/assets", { kind: "field", name: "Wheat field", type: "arable", details: { usableAreaHa: 3 } })).id as string;
    await farm.api.post("/crops", { fieldId: field, season: season(), crop: "winter_wheat" });
    await page.goto("/products");
    await page.getByRole("main").getByRole("button", { name: "New product" }).first().click();
    const form = dialog(page, "New product");
    await expect(form.getByRole("combobox", { name: /^Kind/ })).toHaveValue("plant_protection");
    const search = form.getByRole("textbox", { name: "Search the register" });
    await expect(search).toBeFocused();
    await search.fill("chlormekwat");
    const results = form.getByRole("list", { name: "Products in the register" });
    await expect(results.getByRole("button")).toHaveCount(3);
    const hit = results.getByRole("button", { name: /3C-750/ });
    // The typed word is marked in the substance; the product past its use-up date comes last.
    await expect(hit.locator("mark")).toHaveText("chlormekwat");
    await expect(results.getByRole("button").last()).toContainText("Mepcy");
    await expect(results.getByRole("button").last()).toContainText("Past the use-up date");
    await expect(form.getByText(/Plant protection product register \(Ministry of Agriculture\), as of 30 Nov/)).toBeVisible();
    if (isMobile) await expectTapTargets(hit);
    await hit.click();

    // Picking fills the form and links the product.
    await expect(form.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("3C-750");
    await expect(form.getByRole("textbox", { name: /^Authorisation number/ })).toHaveValue("R-16/2024 h.r.");
    await expect(form.getByRole("textbox", { name: /^Active substance/ })).toHaveValue("chlorek chlormekwatu - 750 g");
    await expect(form.getByRole("combobox", { name: /^Unit/ })).toHaveValue("l");
    await expect(form.getByText("Authorised")).toBeVisible();
    if (isMobile) await expectTapTargets(form.getByRole("button", { name: "Change" }), form.getByRole("button", { name: "Unlink" }));
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Product added" })).toBeVisible();

    // The list shows the register's status; the product's page shows the register's data and its label by crop.
    const row = page.getByRole("main").getByRole("listitem").filter({ hasText: "3C-750" });
    await expect(row.getByText("Authorised")).toBeVisible();
    await row.getByRole("link", { name: /3C-750/ }).click();
    await expect(page.getByRole("heading", { name: "3C-750", level: 1 })).toBeVisible();
    const main = page.getByRole("main");
    await expect(main.getByText("Regulator wzrostu")).toBeVisible();
    await expect(main.getByText("Nufarm GmbH and Co. KG")).toBeVisible();
    const byCrop = main.getByRole("group", { name: "Uses by crop" });
    await byCrop.getByRole("button", { name: "Winter wheat (1)" }).click();
    await expect(main.getByText("pszenica ozima", { exact: true })).toBeVisible();
    await expect(main.getByText("pszenica jara", { exact: true })).toHaveCount(0);
    await expect(main.getByText(/Maksymalna dawka dla jednorazowego zastosowania: 2,0 l\/ha/)).toBeVisible();
    await byCrop.getByRole("button", { name: "All (6)" }).click();
    await expect(main.getByText("rzepak ozimy", { exact: true })).toBeVisible();
  });

  test("a spraying warns about a crop the label does not cover and a dose above it, without stopping the save", async ({ page, farm, isMobile }) => {
    await offline(page);
    const potatoes = (await farm.api.post("/assets", { kind: "field", name: "Potato field", type: "arable", details: { usableAreaHa: 2 } })).id as string;
    const wheat = (await farm.api.post("/assets", { kind: "field", name: "Wheat field", type: "arable", details: { usableAreaHa: 4 } })).id as string;
    await farm.api.post("/crops", { fieldId: potatoes, season: season(), crop: "potatoes" });
    await farm.api.post("/crops", { fieldId: wheat, season: season(), crop: "winter_wheat" });

    await page.goto(`/assets/${potatoes}`);
    await page.getByRole("main").getByRole("button", { name: "Record a treatment" }).first().click();
    const form = dialog(page, "Record a treatment");
    await expect(form.getByRole("combobox", { name: /^Crop/ })).toContainText("Potatoes");
    // The farm has no products yet: the picker finds one in the register and adds it on the spot.
    await form.getByRole("button", { name: "Find a product…" }).click();
    const picker = dialog(page, "Add a product");
    await picker.getByRole("textbox", { name: "Search" }).fill("tebu");
    const inRegister = picker.getByRole("list", { name: "Products in the register" });
    await expect(inRegister.getByRole("button").first()).toContainText("Tebu 250 EW");
    await inRegister.getByRole("button", { name: /Tebu 250 EW/ }).click();
    await expect(picker).toHaveCount(0);
    await expect(toast(page).filter({ hasText: "Product added" })).toBeVisible();

    const dose = form.getByLabel("Tebu 250 EW: Dose per ha");
    await dose.fill("3");
    const checks = form.getByTestId("label-check");
    await expect(checks.getByText("The label does not cover: Potatoes")).toBeVisible();
    await expect(checks.getByText("Dose above the label's highest: 1.25 l/ha")).toBeVisible();

    // The label is one tap away: nothing for potatoes, every use a tap further.
    const label = checks.getByRole("button", { name: "Label" });
    if (isMobile) await expectTapTargets(label);
    await label.click();
    const sheet = dialog(page, "Label: Tebu 250 EW");
    await expect(sheet.getByText("The label does not cover these crops.")).toBeVisible();
    await sheet.getByRole("button", { name: "All (7)" }).click();
    await expect(sheet.getByText("pszenica ozima", { exact: true })).toBeVisible();
    await expect(sheet.getByText("rdza brunatna", { exact: false })).toBeVisible();
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);

    // On wheat the crop is covered; the dose is checked against the wheat use.
    await form.getByRole("combobox", { name: /^Field/ }).selectOption(wheat);
    await expect(form.getByRole("combobox", { name: /^Crop/ })).toContainText("Winter wheat");
    await expect(checks.getByText("Dose above the label: max 1 l/ha (Winter wheat)")).toBeVisible();
    await expect(checks.getByText(/does not cover/)).toHaveCount(0);
    await dose.fill("1");
    await expect(checks.getByText("On the label: Winter wheat")).toBeVisible();
    await dose.fill("1,5");
    await expect(checks.getByText("Dose above the label: max 1 l/ha (Winter wheat)")).toBeVisible();
    // A warning, not a stop.
    await form.getByLabel("Reason for the treatment").fill("Rdza brunatna");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(toast(page).filter({ hasText: "Treatment recorded" })).toBeVisible();
    const saved = await farm.api.get(`/treatments?fieldId=${wheat}`);
    expect(saved[0].products).toMatchObject([{ productName: "Tebu 250 EW", dose: 1.5, quantity: 6 }]);
    const product = (await farm.api.get("/products"))[0];
    expect(product).toMatchObject({ name: "Tebu 250 EW", registrationNo: "R-60/2005", activeSubstance: "tebukonazol - 250 g", unit: "l", register: { name: "Tebu 250 EW" } });
  });
});
