import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { mailHref, mapsHref, smsHref, telHref, webHref } from "../src/components/ContactActions";

describe("telHref and smsHref", () => {
  const cases: [phone: string, digits: string][] = [
    ["601234567", "601234567"],
    ["601 234 567", "601234567"],
    ["+48 601 234 567", "+48601234567"],
    ["(22) 123-45-67", "221234567"],
    ["+48 (22) 123.45.67", "+48221234567"],
    [" 601-234-567 ", "601234567"],
  ];
  for (const [phone, digits] of cases) {
    test(`"${phone}" dials ${digits}`, () => {
      assert.equal(telHref(phone), `tel:${digits}`);
      assert.equal(smsHref(phone), `sms:${digits}`);
    });
  }
});

describe("mailHref", () => {
  test("links to the address", () => {
    assert.equal(mailHref("jan@example.pl"), "mailto:jan@example.pl");
  });

  test("adds an encoded subject when there is one", () => {
    assert.equal(mailHref("jan@example.pl", "ALP-12 Naprawa bramy & płotu?"), "mailto:jan@example.pl?subject=ALP-12%20Naprawa%20bramy%20%26%20p%C5%82otu%3F");
  });

  test("leaves an empty subject out", () => {
    assert.equal(mailHref("jan@example.pl", ""), "mailto:jan@example.pl");
  });
});

describe("mapsHref", () => {
  test("opens directions to the encoded address", () => {
    assert.equal(mapsHref("ul. Polna 3, 05-500 Żabieniec"), "https://www.google.com/maps/dir/?api=1&destination=ul.%20Polna%203%2C%2005-500%20%C5%BBabieniec");
    assert.equal(mapsHref("A&B #1"), "https://www.google.com/maps/dir/?api=1&destination=A%26B%20%231");
  });
});

describe("webHref", () => {
  const cases: [url: string, href: string][] = [
    ["example.com", "https://example.com"],
    ["www.example.com/cennik?x=1", "https://www.example.com/cennik?x=1"],
    ["https://example.com", "https://example.com"],
    ["http://example.com/a", "http://example.com/a"],
    ["HTTPS://Example.com", "HTTPS://Example.com"],
    ["httpbin.org", "https://httpbin.org"],
  ];
  for (const [url, href] of cases) {
    test(`"${url}" opens ${href}`, () => {
      assert.equal(webHref(url), href);
    });
  }
});
