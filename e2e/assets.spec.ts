import { day, dialog, expect, open, photo, quickAdd, test } from "./fixtures";

test.describe("machines and buildings", () => {
  test("a machine is added with its details and appears in the machine list", async ({ page, farm, isMobile }) => {
    await page.goto("/");
    await quickAdd(page, "Machine");
    const form = dialog(page, "New machine");
    await form.getByLabel("Name").fill("Claas Lexion 760");
    await form.getByLabel("Type").selectOption({ label: "Combine" });
    await form.getByLabel("Make").fill("Claas");
    await form.getByLabel("Registration plate").fill("PGN 4T21");

    // A two-digit year is pointed out under the field and nothing is saved.
    await form.getByLabel("Year").fill("15");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByRole("alert")).toHaveText("Enter a four-digit year (1900–2100), e.g. 2015.");
    expect(await farm.api.get("/assets")).toHaveLength(0);

    await form.getByLabel("Year").fill("2016");
    await form.getByRole("button", { name: "Save" }).click();

    // Saving opens the machine's own page.
    await expect(page.getByRole("heading", { level: 1, name: "Claas Lexion 760" })).toBeVisible();
    await expect(page).toHaveURL(/\/assets\/[0-9a-f-]+$/);
    await expect(page.getByRole("definition").filter({ hasText: "2016" })).toBeVisible();
    await expect(page.getByRole("definition").filter({ hasText: "PGN 4T21" })).toBeVisible();

    await open(page, "Machines", isMobile);
    await expect(page.getByText("1 machine", { exact: true })).toBeVisible();
    const card = page.getByRole("main").getByRole("link", { name: /Claas Lexion 760/ });
    await expect(card).toContainText("Combine");
    await expect(card.locator("svg.lucide-machine-combine")).toBeVisible();

    const [saved] = await farm.api.get("/assets");
    expect(saved).toMatchObject({ kind: "machine", type: "combine", name: "Claas Lexion 760", status: "operational" });
    expect(saved.details).toMatchObject({ make: "Claas", year: 2016, plate: "PGN 4T21" });
  });

  test("a building is added and listed under Buildings with its own icon", async ({ page, farm, isMobile }) => {
    await page.goto("/");
    await quickAdd(page, "Building");
    const form = dialog(page, "New building");
    await form.getByLabel("Name").fill("North cowshed");
    await form.getByLabel("Type").selectOption({ label: "Cowshed" });
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "North cowshed" })).toBeVisible();

    await open(page, "Buildings", isMobile);
    await expect(page.getByText("1 building", { exact: true })).toBeVisible();
    const card = page.getByRole("main").getByRole("link", { name: /North cowshed/ });
    await expect(card).toContainText("Cowshed");
    await expect(card.locator("svg.lucide-building-cowshed")).toBeVisible();
    expect(await farm.api.get("/assets")).toMatchObject([{ kind: "building", type: "cowshed", name: "North cowshed" }]);
  });

  test("condition, meter readings and a linked contact are kept on the machine's page", async ({ page, farm }) => {
    const { id } = await farm.api.post("/assets", { kind: "machine", name: "John Deere 6155R", type: "tractor" });
    await farm.api.post("/contacts", { name: "Agro Service", phone: "+48 600 100 200", category: "mechanic" });
    await page.goto(`/assets/${id}`);

    await page.getByLabel("Condition").selectOption({ label: "Needs attention" });
    await expect(page.getByRole("main").getByText("Needs attention").first()).toBeVisible();
    await expect.poll(async () => (await farm.api.get(`/assets/${id}`)).status).toBe("attention");

    await page.getByRole("button", { name: "Add reading" }).click();
    await page.getByLabel("Meter").selectOption({ label: "Engine hours" });
    await page.getByLabel("Value").fill("4388");
    await page.getByRole("main").getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("4,388 h").first()).toBeVisible();
    const detail = await farm.api.get(`/assets/${id}`);
    expect(detail.hours).toBe(4388);
    expect(detail.readings).toMatchObject([{ kind: "hours", value: 4388, recordedAt: day(0) }]);

    await page.getByRole("button", { name: "Link contact" }).click();
    const link = dialog(page, "Link contact");
    await link.getByLabel("Contact").selectOption({ label: "Agro Service – +48 600 100 200" });
    await link.getByLabel("Role").fill("Warranty service");
    await link.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("main").getByText("Warranty service")).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:+48600100200");
    expect((await farm.api.get(`/assets/${id}`)).contacts).toMatchObject([{ role: "Warranty service" }]);
  });

  test("a photo added to a machine becomes its picture in the list", async ({ page, farm }) => {
    const { id } = await farm.api.post("/assets", { kind: "machine", name: "Ursus C-360", type: "tractor" });
    await page.goto(`/assets/${id}`);

    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Add photo" }).click();
    await (await chooser).setFiles(photo("ursus.png"));
    await expect(page.getByRole("button", { name: "ursus.png" }).locator("img")).toHaveJSProperty("complete", true);
    const detail = await farm.api.get(`/assets/${id}`);
    expect(detail.files).toHaveLength(1);
    expect(detail.coverFileId).toBe(detail.files[0].id);

    await page.goto("/machines");
    const picture = page.getByRole("main").getByRole("link", { name: /Ursus C-360/ }).locator("img");
    await expect(picture).toHaveJSProperty("complete", true);
    expect(await picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  });

  test("a ticket started from a machine's page is linked to that machine", async ({ page, farm }) => {
    const { id } = await farm.api.post("/assets", { kind: "machine", name: "Ursus C-360", type: "tractor" });
    await page.goto(`/assets/${id}`);
    await page.getByRole("main").getByRole("button", { name: "New ticket" }).click();
    const form = dialog(page, "New ticket");
    await expect(form.getByText("Ursus C-360")).toBeVisible();
    await form.getByRole("textbox", { name: /^Title/ }).fill("Change the oil");
    await form.getByRole("button", { name: "Create ticket" }).click();
    await dialog(page, /Change the oil/).getByRole("button", { name: "Back" }).click();

    await expect(page.getByRole("main").getByRole("link", { name: /Change the oil/ })).toBeVisible();
    const [ticket] = await farm.api.get("/tickets");
    expect(ticket).toMatchObject({ title: "Change the oil", assetIds: [id] });
  });

  test("machines can be filtered by condition and found by name", async ({ page, farm }) => {
    await farm.api.post("/assets", { kind: "machine", name: "John Deere 6155R", type: "tractor" });
    const broken = await farm.api.post("/assets", { kind: "machine", name: "Amazone sprayer", type: "sprayer" });
    await farm.api.patch(`/assets/${broken.id}`, { status: "out_of_service" });
    await page.goto("/machines");
    const cards = page.getByRole("main").getByRole("link", { name: /John Deere|Amazone/ });
    await expect(cards).toHaveCount(2);

    await page.getByRole("button", { name: "Out of service" }).click();
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("Amazone sprayer");
    await page.getByRole("button", { name: "All", exact: true }).click();

    await page.getByRole("textbox", { name: "Search" }).fill("deere");
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("John Deere 6155R");
  });
});
