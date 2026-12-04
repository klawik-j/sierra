import { randomBytes } from "node:crypto";
import { day, expect, expectTapTargets, open, test, toast, type Farm } from "./fixtures";

/** A made-up NIP with a valid checksum, so each test's farm has a KSeF account of its own in the stand-in (e2e/server.mjs). */
function nip() {
  for (;;) {
    const digits = Array.from(randomBytes(9), (b) => b % 10);
    const sum = [6, 5, 7, 2, 3, 4, 5, 6, 7].reduce((s, w, i) => s + w * digits[i]!, 0) % 11;
    if (sum !== 10 && digits[0] !== 0) return [...digits, sum].join("");
  }
}

/** A token as the ministry's app shows one, valid for a year from today. */
const expiry = () => day(365);
const token = (n: string) => `20261204-EC-${randomBytes(5).toString("hex").toUpperCase()}|nip-${n}|exp-${expiry().replace(/-/g, "")}|${randomBytes(32).toString("hex")}`;

async function products(farm: Farm) {
  await farm.api.post("/products", { name: "Saletra amonowa 34%", kind: "fertilizer", unit: "kg" });
  return (await farm.api.post("/products", { name: "Roundup 360 Plus", kind: "plant_protection", unit: "l" })).id as string;
}

test.describe("KSeF purchase invoices", () => {
  test("connect with a token, download, match lines with a pack size, approve, then the correction; the purchase is priced in economics and stock", async ({ page, farm, isMobile }) => {
    const roundup = await products(farm);
    const farmNip = nip();
    await page.goto("/");
    await open(page, "Settings", isMobile);
    const panel = page.locator("#ksef");
    await expect(panel.getByText("How to get a KSeF token")).toBeVisible();
    await expect(panel.getByRole("link", { name: /ap\.ksef\.mf\.gov\.pl/ })).toHaveAttribute("href", "https://ap.ksef.mf.gov.pl");
    await panel.getByRole("textbox", { name: "KSeF token" }).fill(token(farmNip));
    await expect(panel.getByRole("textbox", { name: "Farm's NIP" })).toHaveValue(farmNip);
    await expect(panel.getByText(`The token is valid until ${expiry()}.`)).toBeVisible();
    await expect(panel.getByRole("radio", { name: "Test (Ministry)" })).toBeVisible();
    await panel.getByRole("button", { name: "Connect to KSeF" }).click();
    await expect(toast(page).filter({ hasText: "Connected to KSeF" })).toBeVisible();
    await expect(panel.getByText(farmNip)).toBeVisible();
    await expect(panel.getByText(new Date(`${expiry()}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }))).toBeVisible();

    // The first sync runs by itself; the inbox fills.
    await page.goto("/economics?view=invoices");
    const main = page.getByRole("main");
    const agro = main.getByRole("link", { name: /^Agro-Hurt Testowy Sp\. z o\.o\. FV\/2026\/12\/0001/ });
    await expect(agro).toBeVisible({ timeout: 15_000 });
    await expect(main.getByRole("link", { name: /Stacja Paliw Testowa/ })).toBeVisible();
    await expect(main.getByRole("link", { name: /KOR\/2026\/12\/0001/ })).toContainText("Correction");
    await expect(main.getByRole("button", { name: "To approve (3)" })).toBeVisible();
    if (isMobile) await expectTapTargets(agro, main.getByRole("button", { name: "Download invoices" }));

    await agro.click();
    await expect(page.getByRole("heading", { level: 1, name: "Agro-Hurt Testowy Sp. z o.o." })).toBeVisible();
    const lines = main.getByTestId("ksef-line");
    await expect(lines).toHaveCount(4);
    await expect(lines.nth(0)).toContainText("Into stock: 2.5 t – Saletra amonowa 34%");
    await expect(lines.nth(1)).toContainText("Into stock: 20 l – Roundup 360 Plus");
    await expect(lines.nth(2).getByRole("combobox", { name: "Kind of cost" })).toHaveValue("fuel");
    await expect(main.getByText("To decide: 1 line")).toBeVisible();
    // The canister holds 5 l by its name; say 10 to see the line follow, then back.
    await lines.nth(1).getByRole("textbox", { name: "Per pack" }).fill("10");
    await expect(lines.nth(1)).toContainText("Into stock: 40 l");
    await lines.nth(1).getByRole("textbox", { name: "Per pack" }).fill("5");
    await lines.nth(3).getByRole("radio", { name: "Leave out" }).click();
    await expect(main.getByText("Ready to approve")).toBeVisible();
    if (isMobile) await expectTapTargets(main.getByRole("button", { name: "Approve" }));
    await main.getByRole("button", { name: "Approve" }).click();
    await expect(toast(page).filter({ hasText: "Approved" })).toBeVisible();
    await expect(main.getByText("Saletra amonowa 34%").first()).toBeVisible();
    await expect(main.getByRole("link", { name: "See the purchase" })).toBeVisible();

    // The correction takes one canister back.
    await page.goto("/economics?view=invoices");
    await main.getByRole("link", { name: /KOR\/2026\/12\/0001/ }).click();
    await expect(main.getByText(/Roundup 360 Plus 5L: -1 szt\./)).toBeVisible();
    await main.getByRole("button", { name: "Approve" }).click();
    await expect(toast(page).filter({ hasText: "Approved" })).toBeVisible();

    // The purchase is in economics, priced, and in stock in litres.
    await page.goto("/economics?view=purchases");
    await expect(main.getByRole("button", { name: /Saletra amonowa 34% 2\.5 t, Roundup 360 Plus 15 l/ })).toBeVisible();
    await page.goto(`/products/${roundup}`);
    await expect(main.getByText("15 l").first()).toBeVisible();
    await page.goto("/economics?view=costs");
    await expect(main.getByRole("button", { name: /Olej napędowy/ })).toContainText("PLN 1,918.80");
  });

  test("leaving out, taking back, an admin downloads, an employee sees nothing, the owner disconnects", async ({ page, farm, isMobile }) => {
    await products(farm);
    const farmNip = nip();
    await farm.api.put("/ksef", { nip: farmNip, token: token(farmNip), from: "2026-01-01" });
    await page.goto("/economics?view=invoices");
    const main = page.getByRole("main");
    const fuel = main.getByRole("link", { name: /Stacja Paliw Testowa/ });
    await expect(fuel).toBeVisible({ timeout: 15_000 });
    await fuel.click();
    await main.getByRole("button", { name: "Leave out the invoice" }).click();
    await expect(toast(page).filter({ hasText: "Invoice left out" })).toBeVisible();
    await main.getByRole("button", { name: "Back to the inbox" }).click();
    await expect(toast(page).filter({ hasText: "back in the inbox" })).toBeVisible();

    const admin = await farm.signInAs(await farm.addMember("admin"));
    await admin.page.goto("/economics?view=invoices");
    await expect(admin.page.getByRole("button", { name: "Download invoices" })).toBeVisible();
    await expect(admin.page.getByRole("link", { name: /Stacja Paliw Testowa/ })).toBeVisible();

    const worker = await farm.signInAs(await farm.addMember("employee"));
    await worker.page.goto("/economics?view=invoices");
    await expect(worker.page.getByText("For the owner and managers only")).toBeVisible();
    await worker.page.goto("/settings");
    await expect(worker.page.locator("#ksef")).toHaveCount(0);

    await page.goto("/");
    await open(page, "Settings", isMobile);
    const panel = page.locator("#ksef");
    await panel.getByRole("button", { name: "Disconnect" }).click();
    const sure = page.getByRole("dialog", { name: "Disconnect KSeF?" });
    await sure.getByText("Also remove the downloaded invoices").click();
    await sure.getByRole("button", { name: "Disconnect" }).click();
    await expect(toast(page).filter({ hasText: "KSeF disconnected" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Connect to KSeF" })).toBeVisible();
  });
});
