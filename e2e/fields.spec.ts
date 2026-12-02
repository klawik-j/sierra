import type { Page } from "@playwright/test";
import { dialog, expect, expectTapTargets, open, quickAdd, test, toast } from "./fixtures";

// Parcel lookups reach a stand-in with answers recorded from GUGiK (e2e/geoportal.mjs). Map tiles would come from
// GUGiK; they are refused (as is OpenStreetMap's own server, which the app must not use), so the tests do not depend on
// the internet and the map draws only outlines.
const offline = (page: Page) => page.route(/^https:\/\/([a-z0-9-]+\.)*(gugik\.gov\.pl|geoportal\.gov\.pl|openstreetmap\.org)\//, (route) => route.abort());

test.beforeEach(async ({ page }) => {
  await offline(page);
});

const precinct = /^Precinct/;
const parcelNumber = /^Parcel number/;

test.describe("fields", () => {
  test("a field is created and a parcel is added by precinct name and number, with its official area", async ({ page, farm, isMobile }) => {
    await page.goto("/");
    await quickAdd(page, "Field");
    const form = dialog(page, "New field");
    await form.getByLabel("Name").fill("North field");
    await form.getByLabel("Type").selectOption({ label: "Arable land" });
    await expect(form.getByLabel("Condition")).toHaveCount(0);
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "North field" })).toBeVisible();
    await expect(page.getByText("This field has no parcels yet")).toBeVisible();

    await page.getByRole("main").getByRole("button", { name: "Add parcel" }).click();
    const add = dialog(page, "Add parcel");

    // A precinct name repeats across Poland: the candidates say where each one is.
    await add.getByRole("textbox", { name: precinct }).fill("Stara Wieś");
    await add.getByRole("textbox", { name: parcelNumber }).fill("756");
    await add.getByRole("button", { name: "Search" }).click();
    await expect(add.getByText("More than one precinct has this name. Pick the right parcel (8):")).toBeVisible();
    await expect(add.getByRole("button", { name: /Mircze commune · powiat hrubieszowski · lubelskie/ })).toBeVisible();

    // A number alone is not enough unless it is a full identifier.
    await add.getByRole("textbox", { name: precinct }).fill("");
    await add.getByRole("textbox", { name: parcelNumber }).fill("64");
    await add.getByRole("button", { name: "Search" }).click();
    await expect(add.getByRole("alert")).toHaveText("Enter the precinct name. A number alone is enough only when it is a full parcel identifier.");

    await add.getByRole("textbox", { name: precinct }).fill("Goślinowo");
    await add.getByRole("button", { name: "Search" }).click();
    await expect(add.getByText("Parcel 64 · Goślinowo")).toBeVisible();
    await expect(add.getByText("4.87 ha")).toBeVisible();
    await expect(add.getByText("from the land register")).toBeVisible();
    await expect(add.getByText("RIIIa")).toBeVisible();
    await add.getByRole("button", { name: "Add to field" }).click();
    await expect(toast(page).filter({ hasText: "Parcel 64 added" })).toBeVisible();
    await add.getByRole("button", { name: "Done" }).click();

    const land = page.getByRole("main");
    await expect(land.getByText("Parcel 64 · Goślinowo")).toBeVisible();
    await expect(land.getByText("300303_2.0006.64")).toBeVisible();
    await expect(land.getByText("sum of parcels")).toBeVisible();
    await expect(land.locator(".leaflet-container path").first()).toBeAttached();

    await open(page, "Fields", isMobile);
    await expect(page.getByText("1 field · 4.87 ha in total")).toBeVisible();
    const row = page.getByRole("main").getByRole("link", { name: /North field/ });
    await expect(row).toContainText("Arable land · 4.87 ha");
    await expect(row).toContainText("RIIIb");

    const [field] = await farm.api.get("/fields");
    expect(field).toMatchObject({ parcelCount: 1, parcelsAreaHa: 4.87, parcelsAreaOfficial: true, areaHa: 4.87, areaBasis: "parcels", soilClasses: ["RIIIa", "RIIIb"] });
    expect(field.boundary.type).toBe("Polygon");
  });

  test("a parcel is added by tapping it on the map, and one parcel can lie on two fields", async ({ page, farm }) => {
    const { id: first } = await farm.api.post("/assets", { kind: "field", name: "East strip", type: "arable" });
    await farm.api.post(`/fields/${first}/parcels`, { teryt: "300303_2.0006.64" });
    const { id: second } = await farm.api.post("/assets", { kind: "field", name: "West strip", type: "arable" });

    await page.goto(`/assets/${second}`);
    await page.getByRole("main").getByRole("button", { name: "Add parcel" }).click();
    const add = dialog(page, "Add parcel");
    await add.getByRole("radio", { name: "On the map" }).click();
    // A field without land opens the map on the farm's other fields; the middle of it is inside parcel 64.
    const map = add.locator(".leaflet-container");
    await expect(map.locator("path").first()).toBeAttached();
    await map.click();
    await expect(add.getByText("Parcel 64 · Goślinowo")).toBeVisible();
    await add.getByRole("button", { name: "Add to field" }).click();
    await expect(toast(page).filter({ hasText: "Parcel 64 added" })).toBeVisible();
    await add.getByRole("button", { name: "Done" }).click();

    await expect(page.getByRole("main").getByText("Also in field: East strip")).toBeVisible();
    const detail = await farm.api.get(`/fields/${second}`);
    expect(detail.parcels).toMatchObject([{ teryt: "300303_2.0006.64", otherFieldIds: [first] }]);
  });

  test("after adding a parcel by number, the map opens on the field, and a tap's answer can be put away", async ({ page, farm, isMobile }) => {
    const { id } = await farm.api.post("/assets", { kind: "field", name: "Corner field", type: "arable" });
    await page.goto(`/assets/${id}`);
    await page.getByRole("main").getByRole("button", { name: "Add parcel" }).click();
    const add = dialog(page, "Add parcel");
    await add.getByRole("textbox", { name: precinct }).fill("Goślinowo");
    await add.getByRole("textbox", { name: parcelNumber }).fill("64");
    await add.getByRole("button", { name: "Search" }).click();
    await add.getByRole("button", { name: "Add to field" }).click();
    await expect(toast(page).filter({ hasText: "Parcel 64 added" })).toBeVisible();
    // Look at a parcel far away, then go to the map: it opens on the field's parcel, not on what was looked at last.
    await add.getByRole("textbox", { name: precinct }).fill("");
    await add.getByRole("textbox", { name: parcelNumber }).fill("120612_5.0009.500");
    await add.getByRole("button", { name: "Search" }).click();
    await expect(add.getByText("Parcel 500 · Muniakowice")).toBeVisible();
    await add.getByRole("radio", { name: "On the map" }).click();
    await expect(add.getByText("Parcel 500 · Muniakowice")).toHaveCount(0);
    const map = add.locator(".leaflet-container");
    await expect(map.locator("path").first()).toBeAttached();
    await map.click();
    const answer = add.getByText("This parcel is already in this field.");
    await expect(answer).toBeVisible();

    // On a larger screen the answer sits under the map; on a phone over it, and it can be closed to reach what is below.
    const card = add.getByText("Parcel 64 · Goślinowo");
    if (!isMobile) {
      const [cardBox, mapBox] = [await card.boundingBox(), await map.boundingBox()];
      expect(cardBox!.y).toBeGreaterThanOrEqual(mapBox!.y + mapBox!.height);
    }
    await add.getByRole("button", { name: "Close" }).last().click();
    await expect(answer).toHaveCount(0);
    await expect(add).toBeVisible();
    await map.click();
    await expect(answer).toBeVisible();
  });

  test("a parcel the land register has no figures for keeps its boundary and is marked as computed", async ({ page, farm }) => {
    const { id } = await farm.api.post("/assets", { kind: "field", name: "Hill field", type: "meadow" });
    await page.goto(`/assets/${id}`);
    await page.getByRole("main").getByRole("button", { name: "Add parcel" }).click();
    const add = dialog(page, "Add parcel");
    await add.getByRole("textbox", { name: parcelNumber }).fill("120612_5.0009.500");
    await add.getByRole("button", { name: "Search" }).click();
    await expect(add.getByText("Parcel 500 · Muniakowice")).toBeVisible();
    await expect(add.getByText("computed from boundary")).toBeVisible();
    await expect(add.getByText(/The land register gives no area for this parcel/)).toBeVisible();
    await add.getByRole("button", { name: "Add to field" }).click();
    await expect(toast(page).filter({ hasText: "Parcel 500 added" })).toBeVisible();
    await add.getByRole("button", { name: "Done" }).click();

    await expect(page.getByRole("main").getByText("partly computed from boundaries")).toBeVisible();
    const [field] = await farm.api.get("/fields");
    expect(field).toMatchObject({ parcelsAreaOfficial: false, soilClasses: [] });
    expect(field.parcelsAreaHa).toBeGreaterThan(22);
  });

  test("the usable area set by hand is the area to calculate with", async ({ page, farm }) => {
    const { id } = await farm.api.post("/assets", { kind: "field", name: "Long field", type: "arable" });
    await farm.api.post(`/fields/${id}/parcels`, { teryt: "300303_2.0006.64" });
    await page.goto(`/assets/${id}`);
    await page.getByRole("button", { name: "Edit" }).click();
    const form = dialog(page, "Edit");
    await form.getByLabel(/^Usable area \(ha\)/).fill("abc");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByRole("alert")).toHaveText("Enter an area in hectares, e.g. 4.25.");
    await form.getByLabel(/^Usable area \(ha\)/).fill("4,5");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("usable, entered by hand")).toBeVisible();
    expect(await farm.api.get("/fields")).toMatchObject([{ areaHa: 4.5, areaBasis: "usable", parcelsAreaHa: 4.87 }]);
  });

  test("the map with names is the OpenStreetMap base map served by GUGiK, and credits both", async ({ page, farm }) => {
    const { id } = await farm.api.post("/assets", { kind: "field", name: "Field without land", type: "arable" });
    const asked: URL[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (/(gugik\.gov\.pl|geoportal\.gov\.pl|openstreetmap\.org)$/.test(url.hostname)) asked.push(url);
    });
    await page.goto(`/assets/${id}`);
    await page.getByRole("main").getByRole("button", { name: "Add parcel" }).click();
    const add = dialog(page, "Add parcel");
    await add.getByRole("radio", { name: "On the map" }).click();

    // A farm without land sees the whole country: too far out for aerial photos, so the map with names is shown.
    const names = () => asked.filter((url) => url.pathname === "/wss/ext/OSM/BaseMap/service");
    await expect.poll(() => names().length).toBeGreaterThan(0);
    for (const url of names()) {
      expect(url.hostname).toBe("mapy.geoportal.gov.pl");
      expect([url.searchParams.get("LAYER"), url.searchParams.get("TILEMATRIXSET")]).toEqual(["osm_3857", "GLOBAL_WEBMERCATOR"]);
      expect(url.searchParams.get("TILEMATRIX"), "the service names zoom levels with two digits").toMatch(/^0\d$/);
    }
    expect(asked.filter((url) => url.hostname.endsWith("openstreetmap.org"))).toEqual([]);
    const credit = add.locator(".leaflet-control-attribution");
    await expect(credit.getByRole("link", { name: "OpenStreetMap" })).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
    await expect(credit).toContainText("© OpenStreetMap, GUGiK");
    await expect(credit.getByRole("link", { name: "GUGiK" }).last()).toHaveAttribute("href", "https://www.geoportal.gov.pl");
    // It is also a choice of its own, next to the aerial photos.
    await add.getByRole("button", { name: "Layers" }).click();
    await expect(add.getByRole("radio", { name: "Map with names" })).toBeVisible();
  });

  test("on a phone, the controls of the map and of the parcels are big enough for a finger", async ({ page, farm, isMobile }) => {
    test.skip(!isMobile, "the desktop layout keeps its compact controls");
    const { id } = await farm.api.post("/assets", { kind: "field", name: "Thumb field", type: "arable" });
    await farm.api.post(`/fields/${id}/parcels`, { teryt: "300303_2.0006.64" });
    await page.goto(`/assets/${id}`);
    const main = page.getByRole("main");
    await expectTapTargets(main.getByRole("button", { name: "Add parcel" }), main.getByRole("button", { name: "Fetch again from Geoportal" }), main.getByRole("button", { name: "Remove from field" }));
    const map = main.locator(".land-map");
    await expectTapTargets(map.getByRole("button", { name: "Layers" }), map.getByRole("button", { name: "My location" }), map.getByRole("button", { name: "Zoom in", exact: true }), map.getByRole("button", { name: "Zoom out", exact: true }));
    await map.getByRole("button", { name: "Layers" }).click();
    await expectTapTargets(...["Aerial photos", "Map with names", "Parcel boundaries", "Soil class contours"].map((name) => map.locator("label").filter({ hasText: name })));

    // The answer to a tap on the map lies over the map; its close button was the smallest of all.
    await main.getByRole("button", { name: "Add parcel" }).click();
    const add = dialog(page, "Add parcel");
    await expectTapTargets(add.getByRole("radio", { name: "By number" }), add.getByRole("radio", { name: "On the map" }));
    await add.getByRole("radio", { name: "On the map" }).click();
    await expect(add.locator(".leaflet-container path").first()).toBeAttached();
    await add.locator(".leaflet-container").click();
    const card = add.getByText("Parcel 64 · Goślinowo");
    await expect(card).toBeVisible();
    const close = add.getByRole("button", { name: "Close" }).last();
    await expectTapTargets(close);
    const [cardBox, closeBox] = [(await card.boundingBox())!, (await close.boundingBox())!];
    expect(closeBox.x, "the button does not cover the parcel's name and area").toBeGreaterThanOrEqual(cardBox.x + cardBox.width);
    await close.click();
    await expect(card).toHaveCount(0);
    await add.getByRole("button", { name: "Done" }).click();

    await open(page, "Fields", isMobile);
    await expectTapTargets(main.getByRole("radio", { name: "Buildings" }), main.getByRole("radio", { name: "List" }), main.getByRole("radio", { name: "Map" }));
    await main.getByRole("radio", { name: "Map" }).click();
    // A label that was redrawn stays for a moment while it fades out.
    await expect(main.locator(".land-map-label")).toHaveCount(1);
    await main.locator(".land-map-label").click();
    await expectTapTargets(main.getByRole("link", { name: "Open", exact: true }), main.getByRole("button", { name: "Close" }));
  });

  test("an employee sees fields and their parcels but cannot change them", async ({ farm }) => {
    const { id } = await farm.api.post("/assets", { kind: "field", name: "Pond field", type: "pasture" });
    await farm.api.post(`/fields/${id}/parcels`, { teryt: "300303_2.0006.69" });
    const worker = await farm.signInAs(await farm.addMember("employee"));
    await offline(worker.page);
    await worker.page.goto(`/assets/${id}`);
    await expect(worker.page.getByText("Parcel 69 · Goślinowo")).toBeVisible();
    await expect(worker.page.getByRole("button", { name: "Add parcel" })).toHaveCount(0);
    await expect(worker.page.getByRole("button", { name: "Remove from field" })).toHaveCount(0);
  });
});
