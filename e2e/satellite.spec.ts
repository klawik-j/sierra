import type { Page } from "@playwright/test";
import { expect, expectTapTargets, test } from "./fixtures";

// Satellite images come from a stand-in with recorded catalogue entries and image windows (e2e/satellite.mjs);
// map tiles from GUGiK are refused, so the map draws only the outline and the index map.
test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/([a-z0-9-]+\.)*(gugik\.gov\.pl|geoportal\.gov\.pl|openstreetmap\.org)\//, (route) => route.abort());
});

/** Pixels of the index map drawn on the map's canvases: how many, and how many of them are not grey. */
const rasterPixels = (page: Page) =>
  page.evaluate(() => {
    let drawn = 0;
    let coloured = 0;
    for (const canvas of document.querySelectorAll<HTMLCanvasElement>(".land-map-raster canvas")) {
      const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < data.length; i += 4) {
        if (!data[i + 3]) continue;
        drawn++;
        if (Math.max(data[i]!, data[i + 1]!, data[i + 2]!) - Math.min(data[i]!, data[i + 1]!, data[i + 2]!) > 30) coloured++;
      }
    }
    return { drawn, coloured };
  });

test.describe("satellite layers", () => {
  test("the vegetation and moisture maps of a field: newest usable date first, other dates, legend, scale and the value under a finger", async ({ page, farm, isMobile }) => {
    const { id } = await farm.api.post("/assets", { kind: "field", name: "Pole za lasem", type: "arable" });
    await farm.api.post(`/fields/${id}/parcels`, { teryt: "300303_2.0006.64" });
    await farm.api.post(`/fields/${id}/parcels`, { teryt: "300303_2.0006.69" });
    await farm.api.post("/crops", { fieldId: id, season: 2027, crop: "winter_wheat" });

    await page.goto(`/assets/${id}`);
    const main = page.getByRole("main");
    await main.getByRole("button", { name: "Layers" }).click();
    await expect(main.getByText("Satellite images", { exact: true })).toBeVisible();
    await main.getByRole("radio", { name: "Vegetation (NDVI)" }).check();
    await main.getByRole("button", { name: "Layers" }).click();

    const panel = page.getByTestId("satellite-panel");
    await expect(panel).toBeVisible();
    // The recorded images are of autumn 2026: season 2027 (harvest year), which starts on 1 August 2026.
    await panel.getByRole("combobox", { name: "Season" }).selectOption({ label: "Harvest 2027" });
    await expect(panel.getByText("Crop: Winter wheat")).toBeVisible();
    const dates = panel.getByRole("group", { name: "Image dates" });
    await expect(dates.getByRole("button")).toHaveText([/^29 Nov/, /^27 Aug/, /^1 Aug/]);
    await expect(dates.getByRole("button", { name: /^29 Nov/ })).toHaveAttribute("aria-pressed", "true");
    await expect(panel.getByText("Left out 2 dates with cloud over the field.")).toBeVisible();

    await expect(panel.getByText(/^Image of 29 Nov/)).toBeVisible();
    await expect(panel.getByTestId("satellite-legend")).toContainText("weaker");
    await expect(panel.getByText(/^Field average: 0\.\d\d$/)).toBeVisible();
    await expect(panel.getByText("Contains modified Copernicus Sentinel data 2026")).toBeVisible();
    await expect(main.locator(".leaflet-control-attribution")).toContainText("Contains modified Copernicus Sentinel data 2026");
    await expect.poll(async () => (await rasterPixels(page)).coloured).toBeGreaterThan(500);

    // A summer date, and a partly cloudy one whose hidden pixels are grey and say so.
    await dates.getByRole("button", { name: /^27 Aug/ }).click();
    await expect(panel.getByText(/^Image of 27 Aug/)).toBeVisible();
    await expect(dates.getByRole("button", { name: /^1 Aug/ })).toContainText("60% of the field visible");
    await dates.getByRole("button", { name: /^1 Aug/ }).click();
    await expect(panel.getByText(/^No value \(cloud, shadow\): \d+% of the field$/)).toBeVisible();

    // The fixed scale is the same for every field: 0 to 0.9 for NDVI.
    await dates.getByRole("button", { name: /^27 Aug/ }).click();
    await panel.getByRole("radio", { name: "Fixed scale" }).click();
    await expect(panel.getByTestId("satellite-legend")).toContainText("0.000.450.90");

    // The value under a finger: the middle of the map is inside the field.
    await expect(panel.getByText("Tap the field on the map to see the value there.")).toBeVisible();
    await main.locator(".leaflet-container").scrollIntoViewIfNeeded();
    const box = (await main.locator(".leaflet-container").boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(panel.getByText(/^At the tapped spot: 0\.\d\d$/)).toBeVisible();

    await panel.getByRole("radio", { name: "Moisture" }).click();
    await expect(panel.getByTestId("satellite-legend")).toContainText("drier");
    await panel.getByText("How to read this map").click();
    await expect(panel.getByText(/^NDMI shows how much water the crop's leaves hold/)).toBeVisible();

    if (isMobile) {
      await expectTapTargets(dates.getByRole("button").first(), panel.getByRole("button", { name: "Turn the satellite layer off" }), panel.getByRole("radio", { name: "This field" }), panel.getByText("How to read this map"));
      const width = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(width, "no sideways scrolling").toBeLessThanOrEqual(0);
    }

    // The choice is remembered on this device.
    await page.reload();
    await expect(page.getByTestId("satellite-panel")).toBeVisible();
    await page.getByTestId("satellite-panel").getByRole("button", { name: "Turn the satellite layer off" }).click();
    await expect(page.getByTestId("satellite-panel")).toHaveCount(0);
    await expect(main.locator(".land-map-raster")).toHaveCount(0);
  });

  test("a field without an outline says why it has no satellite map", async ({ page, farm }) => {
    const { id } = await farm.api.post("/assets", { kind: "field", name: "Łąka pod lasem", type: "meadow", details: { usableAreaHa: 2.5 } });
    await page.goto(`/assets/${id}`);
    await expect(page.getByText("Satellite maps (vegetation, moisture) appear once the field has a boundary from its parcels. A typed area alone is not enough.")).toBeVisible();
  });
});
