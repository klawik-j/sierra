import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { CropDto, ProductDto, RegisterEntryDto, RegisterInfoDto, RegisterProductDto } from "@sierra/shared";
import { startRegisterFake } from "./products-register-fake.js";
import { startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client, admin: Client, worker: Client, stranger: Client;
let a: string, b: string;
let fake: Awaited<ReturnType<typeof startRegisterFake>>;
let sync: () => Promise<{ result: string; dataDate: string | null }>;

before(async () => {
  fake = await startRegisterFake();
  await startApp({ SOR_API_URL: fake.url });
  ({ syncRegister: sync } = await import("../src/features/products/index.js"));
  const farms = await twoFarms();
  ({ ownerA: owner, adminA: admin, workerA: worker, ownerB: stranger } = farms);
  a = `/api/o/${farms.orgA}`;
  b = `/api/o/${farms.orgB}`;
});

after(stopApp);

const search = (q: string, c = owner, base = a) => c.ok<RegisterProductDto[]>("GET", `${base}/register/products?q=${encodeURIComponent(q)}`);
const entry = (id: string) => owner.ok<RegisterEntryDto>("GET", `${a}/register/products/${id}`);
const products = (c = owner, base = a) => c.ok<ProductDto[]>("GET", `${base}/products`);
const byName = async (name: string) => (await search(name)).find((p) => p.name === name)!;

describe("loading the register", () => {
  test("nothing is loaded until the first import; search answers nothing", async () => {
    const info = await owner.ok<RegisterInfoDto>("GET", `${a}/register`);
    assert.deepEqual(info, { dataDate: null, loadedAt: null, products: 0, uses: 0 });
    assert.deepEqual(await search("tebu"), []);
  });

  test("the newest month's two files are downloaded and loaded; the register says which day it describes", async () => {
    assert.deepEqual(await sync(), { result: "loaded", dataDate: "2026-11-30" });
    const info = await worker.ok<RegisterInfoDto>("GET", `${a}/register`);
    assert.equal(info.dataDate, "2026-11-30");
    assert.equal(info.products, 8);
    assert.equal(info.uses, 34);
    assert.ok(info.loadedAt);
    const before = fake.state.requests;
    assert.deepEqual(await sync(), { result: "current", dataDate: "2026-11-30" }, "the same month is not downloaded again");
    assert.equal(fake.state.requests - before, 1, "only the list of files was asked for");
  });

  test("an entry carries its dates, kind, substances and every use, with the dose read from the label", async () => {
    const found = await byName("3C-750");
    assert.equal(found.id, "d0578987-12ef-48e9-828d-fa76300ca5cb", "the register's own id, without braces");
    assert.equal(found.registrationNo, "R-16/2024 h.r.");
    assert.equal(found.kind, "Regulator wzrostu");
    assert.equal(found.substances, "chlorek chlormekwatu - 750 g");
    assert.equal(found.authorisedUntil, "2028-02-28");
    assert.equal(found.unit, "l");
    assert.equal(found.withdrawnOn, null);
    const full = await entry(found.id);
    assert.equal(full.uses.length, 6);
    const wheat = full.uses.find((u) => u.crops === "pszenica ozima")!;
    assert.equal(wheat.maxDose, 2);
    assert.equal(wheat.doseUnit, "l");
    assert.equal(wheat.pests, "wyleganie");
    assert.equal(wheat.method, "opryskiwanie średniokropliste");
    assert.equal(wheat.group, 1);
    assert.match(wheat.dose!, /^Maksymalna dawka dla jednorazowego zastosowania: 2,0 l\/ha\nZalecana/, "line breaks of the file come through as new lines");
    assert.equal((await byName("Lector Max 80 WG")).unit, "g", "a product dosed in grams per hectare is counted in grams");
    assert.equal((await owner.call("GET", `${a}/register/products/nope`)).status, 404);
  });

  test("search finds a product by part of its name, its active substance or its number, best matches first", async () => {
    const tebu = (await search("Tebu")).map((p) => p.name);
    assert.deepEqual(tebu.slice(0, 3), ["Tebu 250 EW", "Tebu-Pro", "Tebucur"], "names that start with the words come first");
    const ccc = (await search("chlormekwat")).map((p) => p.name);
    assert.deepEqual(ccc, ["3C-750", "Stabilan 750 SL", "Mepcy"], "found by substance; a product past its use-up date last");
    assert.deepEqual((await search("r-16/2024")).map((p) => p.name), ["3C-750"]);
    assert.deepEqual((await search("TRIBENURON florasulam")).map((p) => p.name), ["Lector Max 80 WG"], "every word must match, in any order");
    assert.deepEqual((await search("bulwa 1,4")).map((p) => p.name), ["1,4 Bulwa"]);
    assert.deepEqual(await search("   "), []);
    assert.deepEqual(await search("100%_"), [], "LIKE wildcards are taken literally");
  });

  test("a newer month replaces the data; a product that left the register stays, marked withdrawn, with its label", async () => {
    const mepcy = await byName("Mepcy");
    fake.state.month = "2026-12";
    assert.deepEqual(await sync(), { result: "loaded", dataDate: "2026-12-31" });
    assert.equal((await owner.ok<RegisterInfoDto>("GET", `${a}/register`)).products, 7);
    const gone = await entry(mepcy.id);
    assert.equal(gone.withdrawnOn, "2026-12-31");
    assert.equal(gone.uses.length, 1, "its last known label is kept");
    assert.equal((await byName("Tebu 250 EW")).authorisedUntil, "2028-08-15");
    assert.equal((await entry((await byName("3C-750")).id)).uses.length, 6, "uses are replaced, not added to");
  });

  test("a failed check keeps the register as it is", async () => {
    fake.state.broken = true;
    assert.deepEqual(await sync(), { result: "failed", dataDate: "2026-12-31" });
    fake.state.broken = false;
    fake.state.month = "bad";
    assert.deepEqual(await sync(), { result: "failed", dataDate: "2026-12-31" }, "a file without the expected columns is refused");
    assert.equal((await owner.ok<RegisterInfoDto>("GET", `${a}/register`)).dataDate, "2026-12-31");
    assert.equal((await search("tebu")).length >= 3, true);
    fake.state.month = "2026-12";
  });

  test("the register is read through a farm the caller belongs to", async () => {
    assert.equal((await stranger.call("GET", `${a}/register`)).status, 404);
    assert.equal((await stranger.call("GET", `${a}/register/products?q=tebu`)).status, 404);
    assert.equal((await search("tebu", stranger, b)).length >= 3, true, "the same register for every farm");
  });
});

describe("farm products linked to the register", () => {
  test("a product picked from the register keeps the link and shows the register's data", async () => {
    const tebu = await byName("Tebu 250 EW");
    const id = (await worker.ok("POST", `${a}/products`, { name: tebu.name, kind: "plant_protection", unit: tebu.unit, registrationNo: tebu.registrationNo, activeSubstance: tebu.substances, registerId: tebu.id })).id;
    const got = (await products()).find((p) => p.id === id)!;
    assert.equal(got.register?.id, tebu.id);
    assert.equal(got.register?.authorisedUntil, "2028-08-15");
    assert.equal(got.registerSuggestion, null);
    const unknown = await owner.call("POST", `${a}/products`, { name: "X", kind: "plant_protection", unit: "l", registerId: "nope" });
    assert.equal(unknown.status, 400);
    assert.equal(unknown.body.error, "invalid_reference");
    const fertilizer = (await owner.ok("POST", `${a}/products`, { name: "Saletra", kind: "fertilizer", unit: "kg", registerId: tebu.id })).id;
    assert.equal((await products()).find((p) => p.id === fertilizer)!.register, null, "only plant protection products link to the register");
  });

  test("an unlinked product is offered the entry with its number or its name; a manager links it later", async () => {
    const byNumber = (await owner.ok("POST", `${a}/products`, { name: "Tebucur fungicyd", kind: "plant_protection", unit: "l", registrationNo: "r-165/2020" })).id;
    const byNameOnly = (await owner.ok("POST", `${a}/products`, { name: " stabilan 750 sl ", kind: "plant_protection", unit: "l" })).id;
    const nothing = (await owner.ok("POST", `${a}/products`, { name: "Własna mieszanka", kind: "plant_protection", unit: "l" })).id;
    const list = await products();
    assert.equal(list.find((p) => p.id === byNumber)!.registerSuggestion?.name, "Tebucur");
    assert.equal(list.find((p) => p.id === byNameOnly)!.registerSuggestion?.name, "Stabilan 750 SL");
    assert.equal(list.find((p) => p.id === nothing)!.registerSuggestion, null);
    const suggestion = list.find((p) => p.id === byNumber)!.registerSuggestion!;
    const body = { name: "Tebucur", kind: "plant_protection", unit: "l", registrationNo: suggestion.registrationNo, registerId: suggestion.id };
    assert.equal((await worker.call("PUT", `${a}/products/${byNumber}`, body)).status, 403, "linking changes the product: managers only");
    await admin.ok("PUT", `${a}/products/${byNumber}`, body);
    const linked = (await products()).find((p) => p.id === byNumber)!;
    assert.equal(linked.register?.name, "Tebucur");
    assert.equal(linked.registerSuggestion, null);
    await admin.ok("PUT", `${a}/products/${byNumber}`, { ...body, registerId: null });
    assert.equal((await products()).find((p) => p.id === byNumber)!.register, null, "and unlinks it");
  });

  test("another farm sees neither the products nor their links, and cannot link them", async () => {
    const id = (await owner.ok("POST", `${a}/products`, { name: "3C-750", kind: "plant_protection", unit: "l" })).id;
    assert.equal((await products(stranger, b)).some((p) => p.id === id), false);
    const entryId = (await byName("3C-750")).id;
    assert.equal((await stranger.call("PUT", `${b}/products/${id}`, { name: "3C-750", kind: "plant_protection", unit: "l", registerId: entryId })).status, 404);
    assert.equal((await stranger.call("PUT", `${a}/products/${id}`, { name: "3C-750", kind: "plant_protection", unit: "l", registerId: entryId })).status, 404);
  });
});

describe("EPPO codes", () => {
  test("a crop carries its EPPO code; a catch crop and an own crop have none", async () => {
    const fieldId = (await owner.ok("POST", `${a}/assets`, { kind: "field", name: "Pole EPPO", type: "arable" })).id;
    await owner.ok("POST", `${a}/crops`, { fieldId, season: 2027, crop: "winter_wheat" });
    await owner.ok("POST", `${a}/crops`, { fieldId, season: 2027, crop: "catch_crop", role: "catch" });
    await owner.ok("POST", `${a}/crops`, { fieldId, season: 2028, crop: "other", name: "Konopie" });
    const crops = await owner.ok<CropDto[]>("GET", `${a}/crops?fieldId=${fieldId}`);
    assert.deepEqual(
      crops.map((c) => [c.crop, c.eppoCode]),
      [
        ["winter_wheat", "TRZAW"],
        ["catch_crop", null],
        ["other", null],
      ],
    );
  });
});
