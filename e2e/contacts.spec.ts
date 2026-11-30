import { dialog, expect, test } from "./fixtures";

test.describe("contacts", () => {
  test("a contact is added and can be called, texted, e-mailed and navigated to with one tap", async ({ page, farm }) => {
    await page.goto("/contacts");
    await page.getByRole("button", { name: "New contact" }).first().click();
    const form = dialog(page, "New contact");
    await form.getByLabel("Name").fill("Dr Anna Vet");
    await form.getByLabel("Category").selectOption({ label: "Vet" });
    await form.getByLabel("Phone", { exact: true }).fill("+48 601 200 300");
    await form.getByLabel("E-mail").fill("anna.vet@example.com");
    await form.getByLabel("Address").fill("Polna 5, Gniezno");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toBeHidden();

    const card = page.getByRole("article").filter({ hasText: "Dr Anna Vet" });
    await expect(card).toContainText("Vet");
    await expect(card.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:+48601200300");
    await expect(card.getByRole("link", { name: "Text" })).toHaveAttribute("href", "sms:+48601200300");
    await expect(card.getByRole("link", { name: "E-mail", exact: true })).toHaveAttribute("href", "mailto:anna.vet@example.com");
    await expect(card.getByRole("link", { name: "Navigate" })).toHaveAttribute("href", "https://www.google.com/maps/dir/?api=1&destination=Polna%205%2C%20Gniezno");
    expect(await farm.api.get("/contacts")).toMatchObject([{ name: "Dr Anna Vet", category: "vet", phone: "+48 601 200 300", email: "anna.vet@example.com", address: "Polna 5, Gniezno" }]);
  });

  test("a wrong e-mail address is pointed out under the field and nothing is saved", async ({ page, farm }) => {
    await page.goto("/contacts");
    await page.getByRole("button", { name: "New contact" }).first().click();
    const form = dialog(page, "New contact");
    await form.getByLabel("Name").fill("Agro Service");
    await form.getByLabel("E-mail").fill("not-an-address");
    await form.getByRole("button", { name: "Save" }).click();

    await expect(form.getByRole("alert")).toBeVisible();
    await expect(form).toBeVisible();
    expect(await farm.api.get("/contacts")).toHaveLength(0);
  });

  test("contacts are found by name, renamed and deleted", async ({ page, farm }) => {
    await farm.api.post("/contacts", { name: "Agro Service", phone: "+48 600 100 200", category: "mechanic" });
    await farm.api.post("/contacts", { name: "Seed Supplies", category: "supplier" });
    await page.goto("/contacts");
    const cards = page.getByRole("article");
    await expect(cards).toHaveCount(2);

    await page.getByRole("textbox", { name: "Search" }).fill("seed");
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("Seed Supplies");
    await page.getByRole("textbox", { name: "Search" }).fill("");

    await page.getByRole("button", { name: "Edit: Agro Service" }).click();
    const form = dialog(page, /Agro Service|Edit contact/);
    await form.getByLabel("Name").fill("Agro Service Gniezno");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { name: "Agro Service Gniezno" })).toBeVisible();

    await page.getByRole("button", { name: "Edit: Seed Supplies" }).click();
    await dialog(page).getByRole("button", { name: "Delete" }).click();
    await dialog(page).getByRole("button", { name: "Delete" }).click();
    await expect(cards).toHaveCount(1);
    expect((await farm.api.get("/contacts")).map((c: { name: string }) => c.name)).toEqual(["Agro Service Gniezno"]);
  });
});
