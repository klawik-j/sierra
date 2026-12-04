import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { workSeason, type CostDto, type KsefInvoiceDto, type KsefInvoiceSummaryDto, type PurchaseDto, type StockDetailDto } from "@sierra/shared";
import { startKsefFake } from "./ksef-fake.js";
import { day, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let fake: Awaited<ReturnType<typeof startKsefFake>>;
let owner: Client, admin: Client, ownerB: Client;
let a: string, b: string;
let syncIdle: () => Promise<void>;
let seeded: Record<string, string>;
const NIP = "6278583439";

before(async () => {
  fake = await startKsefFake();
  await startApp({ ...fake.env, KSEF_SYNC_MIN_MINUTES: "0", KSEF_POLL_MS: "5", KSEF_RATE_LIMIT: "1000" });
  ({ syncIdle } = await import("../src/features/ksef/index.js"));
  const farms = await twoFarms();
  ({ ownerA: owner, adminA: admin, ownerB } = farms);
  a = `/api/o/${farms.orgA}`;
  b = `/api/o/${farms.orgB}`;
  seeded = fake.seed(NIP);
  await owner.ok("PUT", `${a}/ksef`, { nip: NIP, token: fake.token(NIP), from: day(-3) });
  await syncIdle();
});

after(async () => {
  fake.close();
  await stopApp();
});

const list = () => owner.ok<KsefInvoiceSummaryDto[]>("GET", `${a}/ksef/invoices`);
const byNumber = async (number: string) => (await list()).find((i) => i.number === number)!;
const detail = async (number: string, c: Client = owner) => c.ok<KsefInvoiceDto>("GET", `${a}/ksef/invoices/${(await byNumber(number)).id}`);
const product = async (name: string, unit: string, kind = "plant_protection", c: Client = owner, base = a) => (await c.ok("POST", `${base}/products`, { name, kind, unit })).id as string;
const approve = async (number: string, body: unknown, c: Client = admin) => c.call("POST", `${a}/ksef/invoices/${(await byNumber(number)).id}/approve`, body);
const purchases = () => owner.ok<PurchaseDto[]>("GET", `${a}/purchases`);
const costsNow = () => owner.ok<CostDto[]>("GET", `${a}/costs?season=${workSeason(day())}`);
const stockOf = (id: string) => owner.ok<StockDetailDto>("GET", `${a}/stock/${id}`);

let saletra: string, roundup: string;

describe("suggestions", () => {
  test("a product whose name is in the line, with a pack size from the text when the unit is pieces; fuel as a cost", async () => {
    saletra = await product("Saletra amonowa 34%", "kg", "fertilizer");
    roundup = await product("Roundup 360 Plus", "l");
    const inv = await detail("FV/2026/12/0001");
    assert.equal(inv.status, "new");
    assert.equal(inv.contactId, null);
    const [s, r, fuel, coffee] = inv.lines;
    assert.equal(s!.description, "Saletra amonowa 34% luz");
    assert.equal(s!.unit, "t");
    assert.equal(s!.quantity, 2.5);
    assert.equal(s!.netAmount, 462500);
    assert.equal(s!.grossAmount, 499500);
    assert.deepEqual([s!.suggestion?.source, s!.suggestion?.productId, s!.suggestion?.packSize], ["product_name", saletra, null], "tonnes convert to kg: no pack size");
    assert.deepEqual([r!.suggestion?.productId, r!.suggestion?.packSize, r!.suggestion?.packUnit], [roundup, 5, "l"], "4 szt. of a 5L canister");
    assert.deepEqual([fuel!.suggestion?.source, fuel!.suggestion?.action, fuel!.suggestion?.costCategory], ["keywords", "cost", "fuel"]);
    assert.equal(coffee!.suggestion, null);
  });

  test("the seller is suggested when it is one of the farm's contacts", async () => {
    const { id } = await owner.ok("POST", `${a}/contacts`, { name: "Jan Handlowiec", company: "AGRO-HURT Testowy Sp. z o.o.", category: "supplier" });
    assert.equal((await detail("FV/2026/12/0001")).contactId, id);
  });
});

describe("approving", () => {
  test("every line needs a decision a product can be counted by", async () => {
    const inv = await detail("FV/2026/12/0001");
    const [s, r, fuel, coffee] = inv.lines.map((l) => l.id);
    const good = [
      { lineId: s, action: "product", productId: saletra },
      { lineId: r, action: "product", productId: roundup, packSize: 5, packUnit: "l" },
      { lineId: fuel, action: "cost", category: "fuel" },
      { lineId: coffee, action: "ignore" },
    ];
    assert.equal((await approve(inv.number, { lines: good.slice(0, 3) })).body.error, "ksef_line_undecided");
    assert.equal((await approve(inv.number, { lines: [...good.slice(0, 3), { lineId: "nope", action: "ignore" }] })).body.error, "invalid_reference");
    assert.equal((await approve(inv.number, { lines: [good[0], { lineId: r, action: "product", productId: roundup }, ...good.slice(2)] })).body.error, "ksef_line_quantity", "pieces need a pack size");
    assert.equal((await approve(inv.number, { lines: [good[0], { ...good[1], packUnit: "kg" }, ...good.slice(2)] })).body.error, "ksef_line_quantity", "a pack size of another kind");
    const other = await product("Roundup 360 Plus", "l", "plant_protection", ownerB, b);
    assert.equal((await approve(inv.number, { lines: [good[0], { ...good[1], productId: other }, ...good.slice(2)] })).body.error, "invalid_reference", "another farm's product");
    assert.equal((await approve(inv.number, { lines: good, contactId: "nope" })).body.error, "invalid_reference");
    assert.equal((await approve(inv.number, { lines: good }, ownerB)).status, 404);
  });

  test("approval makes one purchase (source ksef) priced per unit, a cost per cost line, and stock in the product's unit", async () => {
    const inv = await detail("FV/2026/12/0001");
    const [s, r, fuel, coffee] = inv.lines.map((l) => l.id);
    const res = await approve(inv.number, {
      contactId: inv.contactId,
      lines: [
        { lineId: s, action: "product", productId: saletra },
        { lineId: r, action: "product", productId: roundup, packSize: 5, packUnit: "l" },
        { lineId: fuel, action: "cost", category: "fuel" },
        { lineId: coffee, action: "ignore" },
      ],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const [p] = (await purchases()).filter((x) => x.source === "ksef");
    assert.ok(p);
    assert.equal(p.sourceRef, inv.ksefNumber);
    assert.equal(p.counterparty, "Agro-Hurt Testowy Sp. z o.o.");
    assert.equal(p.contactId, inv.contactId);
    assert.equal(p.documentNo, "FV/2026/12/0001");
    assert.equal(p.date, day());
    assert.deepEqual(
      p.lines.map((l) => [l.productId, l.quantity, l.unit, l.netAmount, l.vatRate, l.grossAmount, l.description]),
      [
        [saletra, 2.5, "t", 462500, "8", 499500, "Saletra amonowa 34% luz"],
        [roundup, 20, "l", 75600, "8", 81648, "Roundup 360 Plus 5L"],
      ],
    );
    const cost = (await costsNow()).find((c) => c.documentNo === "FV/2026/12/0001")!;
    assert.equal(cost.category, "fuel");
    assert.equal(cost.netAmount, 156000);
    assert.equal(cost.grossAmount, 191880);
    assert.equal(cost.fieldId, null, "the whole farm");
    assert.equal(cost.counterparty, "Agro-Hurt Testowy Sp. z o.o.");
    assert.equal((await stockOf(roundup)).quantity, 20);
    assert.equal((await stockOf(saletra)).quantity, 2500);
    const after = await detail("FV/2026/12/0001");
    assert.equal(after.status, "approved");
    assert.equal(after.purchaseId, p.id);
    assert.deepEqual(after.costIds, [cost.id]);
    assert.deepEqual(
      after.lines.map((l) => [l.action, l.productName, l.packSize, l.costCategory, l.suggestion]),
      [
        ["product", "Saletra amonowa 34%", null, null, null],
        ["product", "Roundup 360 Plus", 5, null, null],
        ["cost", null, null, "fuel", null],
        ["ignore", null, null, null, null],
      ],
    );
    assert.equal((await approve(inv.number, { lines: [] })).body.error, "ksef_already_decided");
    assert.equal((await owner.call("POST", `${a}/ksef/invoices/${inv.id}/ignore`)).body.error, "ksef_already_decided");
  });

  test("the next invoice from the seller is suggested as decided before", async () => {
    fake.addInvoice(NIP, fake.render({ file: "fa3-vat-agro.xml", seller: "5735287530", number: "FV/2026/12/0002" }, NIP));
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    const lines = (await detail("FV/2026/12/0002")).lines;
    assert.deepEqual(
      lines.map((l) => [l.suggestion?.source, l.suggestion?.action, l.suggestion?.productId ?? l.suggestion?.costCategory ?? null, l.suggestion?.packSize ?? null]),
      [
        ["remembered", "product", saletra, null],
        ["remembered", "product", roundup, 5],
        ["remembered", "cost", "fuel", null],
        ["remembered", "ignore", null, null],
      ],
    );
  });

  test("leaving an invoice out, taking it back to the inbox, approving it with nothing but ignored lines", async () => {
    const inv = await byNumber("FV/2026/12/0002");
    await owner.ok("POST", `${a}/ksef/invoices/${inv.id}/ignore`);
    assert.equal((await byNumber("FV/2026/12/0002")).status, "ignored");
    await owner.ok("POST", `${a}/ksef/invoices/${inv.id}/reopen`);
    assert.equal((await byNumber("FV/2026/12/0002")).status, "new");
    const lines = (await detail(inv.number)).lines;
    assert.equal((await approve(inv.number, { remember: false, lines: lines.map((l) => ({ lineId: l.id, action: "ignore" })) })).status, 200);
    const after = await byNumber(inv.number);
    assert.equal(after.status, "approved");
    assert.equal(after.purchaseId, null);
    assert.equal((await purchases()).filter((p) => p.source === "ksef").length, 1);
  });

  test("reopening an approved invoice removes its purchase and costs", async () => {
    const fuel = await detail("PAR/2026/12/0042");
    assert.deepEqual(
      fuel.lines.map((l) => l.suggestion?.costCategory),
      ["fuel", "fuel"],
      "diesel and AdBlue are fuel",
    );
    assert.equal((await approve(fuel.number, { lines: fuel.lines.map((l) => ({ lineId: l.id, action: "cost", category: "fuel" })) })).status, 200);
    assert.equal((await costsNow()).filter((c) => c.documentNo === "PAR/2026/12/0042").length, 2);
    await owner.ok("POST", `${a}/ksef/invoices/${fuel.id}/reopen`);
    assert.equal((await costsNow()).filter((c) => c.documentNo === "PAR/2026/12/0042").length, 0);
    const back = await detail("PAR/2026/12/0042");
    assert.equal(back.status, "new");
    assert.ok(back.lines.every((l) => l.action === null && l.costId === null));
  });
});

describe("corrections", () => {
  test("a correction shows what it changes in the original", async () => {
    const kor = await detail("KOR/2026/12/0001");
    assert.equal(kor.kind, "KOR");
    assert.match(kor.correctionReason!, /Zwrot 1 szt/);
    assert.equal(kor.correction!.original!.number, "FV/2026/12/0001");
    assert.deepEqual(kor.correction!.changes.map((c) => [c.description, c.action, c.quantity, c.netAmount, c.grossAmount]), [["Roundup 360 Plus 5L", "product", -1, -18900, -20412]]);
    assert.deepEqual(kor.correction!.unmatched, []);
    assert.ok(kor.lines.every((l) => l.suggestion === null), "nothing to suggest: it changes lines decided before");
    assert.deepEqual((await detail("FV/2026/12/0001")).correctedBy.map((c) => c.number), ["KOR/2026/12/0001"]);
  });

  test("approving it changes the purchase: one canister less", async () => {
    assert.equal((await approve("KOR/2026/12/0001", { lines: [] })).status, 200);
    const [p] = (await purchases()).filter((x) => x.source === "ksef");
    const line = p!.lines.find((l) => l.productId === roundup)!;
    assert.deepEqual([line.quantity, line.netAmount, line.grossAmount], [15, 56700, 61236]);
    assert.equal((await stockOf(roundup)).quantity, 15);
    assert.equal((await byNumber("KOR/2026/12/0001")).purchaseId, p!.id);
  });

  test("an approved correction is final, and its original cannot be reopened", async () => {
    const kor = await byNumber("KOR/2026/12/0001");
    assert.equal((await owner.call("POST", `${a}/ksef/invoices/${kor.id}/reopen`)).body.error, "ksef_correction_final");
    const original = await byNumber("FV/2026/12/0001");
    assert.equal((await owner.call("POST", `${a}/ksef/invoices/${original.id}/reopen`)).body.error, "ksef_corrected");
  });

  test("a correction of an invoice not approved yet waits for it; a new item in it is decided like a line", async () => {
    const original = fake.addInvoice(NIP, fake.render({ file: "fa3-vat-agro.xml", seller: "5735287530", number: "FV/2026/12/0003" }, NIP));
    const xml = fake
      .render({ file: "fa3-kor-agro.xml", seller: "5735287530", number: "KOR/2026/12/0003", corrects: "FV/2026/12/0003" }, NIP, { CORRECTED_KSEF: original })
      .replace("<FaWiersz>\n\t\t\t<NrWierszaFa>1</NrWierszaFa>", "<FaWiersz>\n\t\t\t<NrWierszaFa>9</NrWierszaFa>\n\t\t\t<P_7>Mospilan 20 SP 0,5 kg</P_7>\n\t\t\t<P_8A>szt.</P_8A>\n\t\t\t<P_8B>2</P_8B>\n\t\t\t<P_11>300.00</P_11>\n\t\t\t<P_12>8</P_12>\n\t\t</FaWiersz>\n\t\t<FaWiersz>\n\t\t\t<NrWierszaFa>1</NrWierszaFa>");
    fake.addInvoice(NIP, xml);
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    assert.equal((await approve("KOR/2026/12/0003", { lines: [] })).body.error, "ksef_original_not_approved");
    const fv = await detail("FV/2026/12/0003");
    assert.equal((await approve(fv.number, { lines: fv.lines.map((l) => ({ lineId: l.id, action: l.suggestion!.action, ...(l.suggestion!.productId ? { productId: l.suggestion!.productId, packSize: l.suggestion!.packSize, packUnit: l.suggestion!.packUnit } : {}), ...(l.suggestion!.costCategory ? { category: l.suggestion!.costCategory } : {}) })) })).status, 200);
    const kor = await detail("KOR/2026/12/0003");
    assert.deepEqual(kor.correction!.unmatched.map((u) => [u.description, u.quantity, u.netAmount]), [["Mospilan 20 SP 0,5 kg", 2, 30000]]);
    const newRow = kor.correction!.unmatched[0]!.lineId;
    assert.equal((await approve(kor.number, { lines: [] })).body.error, "ksef_line_undecided");
    const mospilan = await product("Mospilan 20 SP", "kg");
    assert.equal((await approve(kor.number, { lines: [{ lineId: newRow, action: "product", productId: mospilan, packSize: 0.5, packUnit: "kg" }] })).status, 200);
    const p = (await purchases()).find((x) => x.sourceRef === fv.ksefNumber)!;
    assert.deepEqual(
      p.lines.map((l) => [l.productId, l.quantity, l.unit]),
      [
        [saletra, 2.5, "t"],
        [roundup, 15, "l"],
        [mospilan, 1, "kg"],
      ],
    );
  });

  test("a correction taking back a whole line removes it, and costs change too", async () => {
    const original = fake.addInvoice(NIP, fake.render({ file: "fa3-vat-fuel.xml", seller: "4124260808", number: "PAR/2026/12/0070" }, NIP), "4124260808");
    const xml = `<?xml version="1.0" encoding="UTF-8"?><Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Naglowek><KodFormularza kodSystemowy="FA (3)" wersjaSchemy="1-0E">FA</KodFormularza></Naglowek><Podmiot1><DaneIdentyfikacyjne><NIP>4124260808</NIP><Nazwa>Stacja Paliw Testowa s.c.</Nazwa></DaneIdentyfikacyjne></Podmiot1><Podmiot2><DaneIdentyfikacyjne><NIP>${NIP}</NIP></DaneIdentyfikacyjne></Podmiot2><Fa><KodWaluty>PLN</KodWaluty><P_1>${day()}</P_1><P_2>KOR/PAR/0070</P_2><P_15>-110.70</P_15><RodzajFaktury>KOR</RodzajFaktury><DaneFaKorygowanej><NrKSeFFaKorygowanej>${original}</NrKSeFFaKorygowanej></DaneFaKorygowanej><FaWiersz><NrWierszaFa>1</NrWierszaFa><P_7>Olej napędowy ON</P_7><P_8A>l</P_8A><P_8B>-10</P_8B><P_11>-54.50</P_11><P_12>23</P_12></FaWiersz><FaWiersz><NrWierszaFa>2</NrWierszaFa><P_7>AdBlue 10L</P_7><P_8A>szt.</P_8A><P_8B>-1</P_8B><P_11>-45.00</P_11><P_12>23</P_12></FaWiersz></Fa></Faktura>`;
    fake.addInvoice(NIP, xml, "4124260808");
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    const fuel = await detail("PAR/2026/12/0070");
    await approve(fuel.number, { lines: fuel.lines.map((l) => ({ lineId: l.id, action: "cost", category: "fuel" })) });
    assert.equal((await approve("KOR/PAR/0070", { lines: [] })).status, 200);
    const left = (await costsNow()).filter((c) => c.documentNo === "PAR/2026/12/0070");
    assert.deepEqual(
      left.map((c) => [c.description, c.netAmount, c.grossAmount]),
      [["Olej napędowy ON", 59950, 73738]],
      "diesel 10 l less (54.50 net, 67.04 gross off 804.42), AdBlue gone",
    );
  });

  test("a correction taking off more than was there is refused", async () => {
    const original = fake.addInvoice(NIP, fake.render({ file: "fa3-vat-fuel.xml", seller: "4124260808", number: "PAR/2026/12/0080" }, NIP), "4124260808");
    const xml = `<Faktura><Podmiot1><DaneIdentyfikacyjne><NIP>4124260808</NIP><Nazwa>Stacja</Nazwa></DaneIdentyfikacyjne></Podmiot1><Fa><KodWaluty>PLN</KodWaluty><P_1>${day()}</P_1><P_2>KOR/PAR/0080</P_2><RodzajFaktury>KOR</RodzajFaktury><DaneFaKorygowanej><NrKSeFFaKorygowanej>${original}</NrKSeFFaKorygowanej></DaneFaKorygowanej><FaWiersz><P_7>AdBlue 10L</P_7><P_11>-100.00</P_11><P_12>23</P_12></FaWiersz><FaWiersz><P_7>Kawa</P_7><P_8B>-1</P_8B><P_11>-5.00</P_11><P_12>23</P_12></FaWiersz></Fa></Faktura>`;
    fake.addInvoice(NIP, xml, "4124260808");
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    const fuel = await detail("PAR/2026/12/0080");
    await approve(fuel.number, { lines: fuel.lines.map((l) => ({ lineId: l.id, action: "cost", category: "fuel" })) });
    const kor = await detail("KOR/PAR/0080");
    assert.deepEqual(kor.correction!.unmatched.map((u) => u.description), ["Kawa"]);
    const coffee = kor.correction!.unmatched[0]!.lineId;
    assert.equal((await approve(kor.number, { lines: [{ lineId: coffee, action: "cost", category: "other" }] })).body.error, "ksef_line_negative", "taking off something never recorded can only be left out");
    assert.equal((await approve(kor.number, { lines: [{ lineId: coffee, action: "ignore" }] })).body.error, "ksef_correction_invalid");
  });
});

describe("invoices that cannot be approved", () => {
  test("an invoice Sierra cannot read, and one in euro, can only be left out", async () => {
    fake.addInvoice(NIP, `<?xml version="1.0"?><FakturaRR><Fa><P_2>RR/1</P_2></Fa></FakturaRR>`, "1234563218");
    fake.addInvoice(NIP, fake.render({ file: "fa3-vat-fuel.xml", seller: "4124260808", number: "EUR/1" }, NIP).replace("<KodWaluty>PLN</KodWaluty>", "<KodWaluty>EUR</KodWaluty>"), "4124260808");
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    const rr = (await list()).find((i) => !i.readable)!;
    assert.equal(rr.kind, "other");
    const rrDetail = await owner.ok<KsefInvoiceDto>("GET", `${a}/ksef/invoices/${rr.id}`);
    assert.match(rrDetail.readError!, /FakturaRR/);
    assert.equal((await owner.call("POST", `${a}/ksef/invoices/${rr.id}/approve`, { lines: [] })).body.error, "ksef_unreadable");
    await owner.ok("POST", `${a}/ksef/invoices/${rr.id}/ignore`);
    const eur = await detail("EUR/1");
    assert.equal(eur.currency, "EUR");
    assert.ok(eur.lines.every((l) => l.suggestion === null));
    assert.equal((await approve("EUR/1", { lines: [] })).body.error, "ksef_currency");
  });

  test("a line taking money off cannot become a product or a cost", async () => {
    fake.addInvoice(NIP, fake.render({ file: "fa3-vat-fuel.xml", seller: "4124260808", number: "RAB/1" }, NIP).replace("<P_11>45.00</P_11>", "<P_11>-45.00</P_11>"), "4124260808");
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    const inv = await detail("RAB/1");
    assert.equal((await approve(inv.number, { lines: inv.lines.map((l) => ({ lineId: l.id, action: "cost", category: "fuel" })) })).body.error, "ksef_line_negative");
    assert.equal(seeded["FV/2026/12/0001"]!.length > 0, true);
  });
});
