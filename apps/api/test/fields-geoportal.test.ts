import assert from "node:assert/strict";
import { beforeEach, describe, mock, test } from "node:test";
import { lookupParcel, lookupParcelAt, parseKieg, parseUldk, registryFromKieg, resetGeoportal, searchParcels, tidyName } from "../src/features/fields/geoportal.js";
import { fakeGeoportal, fixture, GOSLINOWO_64, MUNIAKOWICE_500, POINT_IN_64 } from "./fields-geoportal-fake.js";

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (err: { statusCode?: number; code?: string }) => `${err.statusCode} ${err.code}`,
  );

describe("ULDK answers", () => {
  test("status line, then rows of fields separated by |", () => {
    const rows = parseUldk(fixture("uldk-goslinowo-64.txt"));
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].slice(0, 6), [GOSLINOWO_64, "64", "Goślinowo", "Gniezno", "powiat gnieźnieński", "wielkopolskie"]);
    assert.match(rows[0][6], /^SRID=4326;POLYGON\(\(/);
  });

  test("a name search starts with the number of parcels found", () => {
    const rows = parseUldk(fixture("uldk-search-stara-wies-756.txt"));
    assert.equal(rows.length, 8);
    assert.equal(rows[1][0], "060606_2.0014.AR_3.756", "identifiers may carry a map sheet");
  });

  test("nothing found is an empty list, not an error; prose after the status is ignored", () => {
    assert.deepEqual(parseUldk(fixture("uldk-not-found.txt")), []);
    assert.deepEqual(parseUldk("-1 brak wyników - nie podano numeru działki\n"), []);
  });

  test("an answer that is not ULDK's format is an upstream failure", () => {
    for (const bad of ["", "<html>503 Service Unavailable</html>", "Przekroczono limit zapytań"]) {
      assert.throws(() => parseUldk(bad), (err: { code?: string }) => err.code === "geoportal_unavailable", bad);
    }
  });

  test("names shouted by a county register are shown like the others", () => {
    assert.equal(tidyName("KOSARZEW DOLNY-KOLONIA"), "Kosarzew Dolny-Kolonia");
    assert.equal(tidyName("OBRĘB 3"), "Obręb 3");
    assert.equal(tidyName("ŚRODA WIELKOPOLSKA (MIASTO)"), "Środa Wielkopolska (Miasto)");
    assert.equal(tidyName("Stara Wieś"), "Stara Wieś", "mixed case is left alone");
    assert.equal(tidyName("1-01-16"), "1-01-16", "a numbered precinct is left alone");
    assert.equal(tidyName("  "), null);
  });
});

describe("KIEG answers", () => {
  test("registered area and every class contour on an arable parcel", () => {
    const attrs = parseKieg(fixture("kieg-goslinowo-64.xml"));
    assert.equal(attrs.get("Identyfikator działki"), GOSLINOWO_64);
    assert.deepEqual(registryFromKieg(fixture("kieg-goslinowo-64.xml"), GOSLINOWO_64), { areaHa: 4.87, soilClasses: ["RIIIa", "RIIIb"] });
  });

  test("a county that publishes the parcel but no figures", () => {
    assert.deepEqual(registryFromKieg(fixture("kieg-muniakowice-500.xml"), MUNIAKOWICE_500), { areaHa: null, soilClasses: [] });
  });

  test("no data at the point, or data about a different parcel, is no data", () => {
    assert.equal(registryFromKieg(fixture("kieg-nothing.xml"), GOSLINOWO_64), null);
    assert.equal(registryFromKieg(fixture("kieg-goslinowo-69.xml"), GOSLINOWO_64), null, "the neighbour's figures must not be taken");
    assert.equal(registryFromKieg("<html>error</html>", GOSLINOWO_64), null);
  });

  test("class lists are trimmed and de-duplicated; a decimal comma is understood", () => {
    const xml = `<Layer><Attribute Name="Identyfikator działki">X</Attribute><Attribute Name="Pole pow. w ewidencji gruntów (ha)"> 17,5600 </Attribute><Attribute Name="Oznaczenie konturu">RIIIb, Br/RIIIb,RIVa,RIIIb,</Attribute></Layer>`;
    assert.deepEqual(registryFromKieg(xml, "X"), { areaHa: 17.56, soilClasses: ["RIIIb", "Br/RIIIb", "RIVa"] });
  });
});

describe("lookups", () => {
  let geoportal: ReturnType<typeof fakeGeoportal>;
  beforeEach(() => {
    mock.restoreAll();
    resetGeoportal();
    geoportal = fakeGeoportal();
  });

  test("by precinct name and number: candidates with commune and county, asked once", async () => {
    const found = await searchParcels({ precinct: "Stara Wieś", number: "756" });
    assert.equal(found.length, 8);
    assert.deepEqual(found[0], { teryt: "060405_2.0223.756", number: "756", precinct: "Stara Wieś", commune: "Mircze", county: "powiat hrubieszowski", voivodeship: "lubelskie" });
    assert.equal(geoportal.calls[0].searchParams.get("request"), "GetParcelByIdOrNr");
    assert.equal(geoportal.calls[0].searchParams.get("id"), "Stara Wieś 756");
    await searchParcels({ precinct: "stara  wieś", number: "756" });
    assert.equal(geoportal.count("uldk"), 1, "the second search is answered from the cache");
    assert.deepEqual(await searchParcels({ precinct: "Nigdzie", number: "1" }), []);
  });

  test("by full identifier", async () => {
    const found = await searchParcels({ precinct: null, number: GOSLINOWO_64 });
    assert.deepEqual(found.map((p) => p.teryt), [GOSLINOWO_64]);
    assert.equal("geometry" in found[0], false);
    assert.deepEqual(await searchParcels({ precinct: null, number: "300303_2.0006.99999" }), []);
  });

  test("a parcel with boundary, official area and classes", async () => {
    const parcel = await lookupParcel(GOSLINOWO_64);
    assert.equal(parcel.geometry.type, "Polygon");
    assert.deepEqual(
      { ...parcel, geometry: null },
      { teryt: GOSLINOWO_64, number: "64", precinct: "Goślinowo", commune: "Gniezno", county: "powiat gnieźnieński", voivodeship: "wielkopolskie", geometry: null, areaHa: 4.87, areaSource: "registry", computedAreaHa: 4.8752, soilClasses: ["RIIIa", "RIIIb"], registry: "ok" },
    );
    const kieg = geoportal.calls.find((u) => u.hostname.startsWith("integracja"))!;
    assert.equal(kieg.searchParams.get("REQUEST"), "GetFeatureInfo");
    assert.equal(kieg.searchParams.get("CRS"), "EPSG:4326");
    const [south, west] = kieg.searchParams.get("BBOX")!.split(",").map(Number);
    assert.ok(south > 52 && south < 53 && west > 17 && west < 18, "WMS 1.3.0 wants latitude first");

    await lookupParcel(GOSLINOWO_64);
    assert.equal(geoportal.calls.length, 2, "one ULDK and one KIEG request; the repeat is cached");
    await lookupParcel(GOSLINOWO_64, { fresh: true });
    assert.equal(geoportal.calls.length, 4, "a refresh asks both services again");
  });

  test("the parcel under a point; adding it afterwards needs no second ULDK request", async () => {
    const parcel = await lookupParcelAt(POINT_IN_64.lon, POINT_IN_64.lat);
    assert.equal(parcel.teryt, GOSLINOWO_64);
    assert.equal(parcel.areaSource, "registry");
    assert.equal(geoportal.calls[0].searchParams.get("xy"), "17.62,52.57,4326");
    await lookupParcel(GOSLINOWO_64);
    assert.equal(geoportal.count("uldk"), 1);
    assert.equal(await codeOf(lookupParcelAt(18.5, 54.85)), "404 parcel_not_found");
  });

  test("the register has no figures: boundary kept, area computed and labelled", async () => {
    const parcel = await lookupParcel(MUNIAKOWICE_500);
    assert.equal(parcel.registry, "no_data");
    assert.equal(parcel.areaSource, "computed");
    assert.equal(parcel.areaHa, parcel.computedAreaHa);
    assert.ok(parcel.areaHa > 22 && parcel.areaHa < 23);
    assert.deepEqual(parcel.soilClasses, []);
  });

  test("the register is down: computed area now, and the next lookup tries again", async () => {
    geoportal.kiegDown = true;
    const first = await lookupParcel(GOSLINOWO_64);
    assert.deepEqual([first.registry, first.areaSource, first.areaHa], ["unavailable", "computed", 4.8752]);
    geoportal.kiegDown = false;
    const second = await lookupParcel(GOSLINOWO_64);
    assert.deepEqual([second.registry, second.areaSource, second.areaHa], ["ok", "registry", 4.87]);
    assert.equal(geoportal.count("uldk"), 1, "the boundary was cached, only the register was asked again");
  });

  test("unknown parcel is 404; ULDK being down is 502", async () => {
    assert.equal(await codeOf(lookupParcel("300303_2.0006.99999")), "404 parcel_not_found");
    geoportal.uldkDown = true;
    assert.equal(await codeOf(lookupParcel(GOSLINOWO_64)), "502 geoportal_unavailable");
    assert.equal(await codeOf(searchParcels({ precinct: "Goślinowo", number: "64" })), "502 geoportal_unavailable");
  });

  test("lookups stop before ULDK's per-minute limit is reached", async () => {
    // 150 a minute by day, 30 at night (ULDK allows 200 and 40).
    let made = 0;
    let refused = "";
    for (let i = 0; i < 200 && !refused; i++) {
      const result = await codeOf(searchParcels({ precinct: "Nigdzie", number: String(i) }));
      if (result === "ok") made++;
      else refused = result;
    }
    assert.equal(refused, "429 geoportal_busy");
    assert.ok(made === 150 || made === 30, `${made} requests went out`);
    assert.equal(geoportal.count("uldk"), made, "a refused lookup does not reach ULDK");
  });
});
