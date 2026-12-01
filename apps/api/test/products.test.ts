import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { ProductDto } from "@sierra/shared";
import { startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client, admin: Client, worker: Client, stranger: Client;
let a: string, b: string;

before(async () => {
  await startApp();
  const farms = await twoFarms();
  ({ ownerA: owner, adminA: admin, workerA: worker, ownerB: stranger } = farms);
  a = `/api/o/${farms.orgA}`;
  b = `/api/o/${farms.orgB}`;
});

after(stopApp);

const list = (c = owner, base = a) => c.ok<ProductDto[]>("GET", `${base}/products`);
const field = async () => (await owner.ok("POST", `${a}/assets`, { kind: "field", name: "Pole", type: "arable" })).id as string;

describe("the product list", () => {
  test("managers keep the list; the unit can change while nothing uses the product", async () => {
    const id = (await admin.ok("POST", `${a}/products`, { name: "Saletra amonowa 34%", kind: "fertilizer", unit: "kg" })).id;
    await owner.ok("PUT", `${a}/products/${id}`, { name: "Saletra 34", kind: "fertilizer", unit: "t", registrationNo: null });
    const got = (await list()).find((p) => p.id === id)!;
    assert.equal(got.name, "Saletra 34");
    assert.equal(got.unit, "t");
    assert.equal(got.useCount, 0);
    assert.equal(got.archived, false);
    const gone = await owner.ok("DELETE", `${a}/products/${id}`);
    assert.equal(gone.archived, false, "an unused product is deleted");
    assert.equal((await list()).some((p) => p.id === id), false);
  });

  test("an employee may add a missing product while recording, but not change or remove one", async () => {
    const id = (await worker.ok("POST", `${a}/products`, { name: "Mospilan 20 SP", kind: "plant_protection", unit: "g" })).id;
    assert.equal((await worker.call("PUT", `${a}/products/${id}`, { name: "x", kind: "other", unit: "g" })).status, 403);
    assert.equal((await worker.call("DELETE", `${a}/products/${id}`)).status, 403);
    assert.equal((await list(worker)).some((p) => p.id === id), true);
  });

  test("a used product keeps its unit and is archived, not deleted, so old treatments still name it", async () => {
    const id = (await owner.ok("POST", `${a}/products`, { name: "Roundup 360 Plus", kind: "plant_protection", unit: "l", registrationNo: "R-12/2019" })).id;
    await owner.ok("POST", `${a}/treatments`, { fieldId: await field(), season: 2027, kind: "spraying", date: "2026-09-01", areaHa: 2, products: [{ productId: id, dose: 3 }] });
    const locked = await owner.call("PUT", `${a}/products/${id}`, { name: "Roundup", kind: "plant_protection", unit: "ml" });
    assert.equal(locked.status, 409);
    assert.equal(locked.body.error, "product_unit_locked");
    await owner.ok("PUT", `${a}/products/${id}`, { name: "Roundup 360 Plus 20L", kind: "plant_protection", unit: "l" });
    assert.equal((await owner.ok("DELETE", `${a}/products/${id}`)).archived, true);
    const got = (await list()).find((p) => p.id === id)!;
    assert.equal(got.archived, true);
    assert.equal(got.useCount, 1);
    assert.equal((await owner.call("DELETE", `${a}/products/${id}`)).status, 404, "already archived");
    const reuse = await owner.call("POST", `${a}/treatments`, { fieldId: await field(), season: 2027, kind: "spraying", date: "2026-09-02", areaHa: 2, products: [{ productId: id, dose: 3 }] });
    assert.equal(reuse.status, 400, "an archived product is not offered for new work");
    assert.equal(reuse.body.error, "invalid_reference");
  });

  test("another farm's products are invisible and untouchable", async () => {
    const id = (await owner.ok("POST", `${a}/products`, { name: "Nasiona", kind: "seed", unit: "su" })).id;
    assert.equal((await list(stranger, b)).length, 0);
    assert.equal((await stranger.call("PUT", `${b}/products/${id}`, { name: "x", kind: "seed", unit: "su" })).status, 404);
    assert.equal((await stranger.call("DELETE", `${b}/products/${id}`)).status, 404);
    assert.equal((await stranger.call("GET", `${a}/products`)).status, 404);
  });

  test("input is validated", async () => {
    const res = await owner.call("POST", `${a}/products`, { name: "", kind: "fuel", unit: "kg" });
    assert.equal(res.status, 400);
    assert.deepEqual(res.body.issues.map((i: { path: string }) => i.path).sort(), ["kind", "name"]);
  });
});
