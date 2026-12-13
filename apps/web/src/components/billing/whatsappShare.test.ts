import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildWhatsAppShareUrl, normalizeWhatsAppPhone } from "./whatsappLink.ts";

describe("whatsappShare helpers", () => {
  it("normalizes 10-digit Indian mobile numbers with 91 prefix", () => {
    assert.equal(normalizeWhatsAppPhone("9876543210"), "919876543210");
    assert.equal(normalizeWhatsAppPhone("+91 98765-43210"), "919876543210");
    assert.equal(normalizeWhatsAppPhone("12345"), "");
  });

  it("builds wa.me URL with summary and share link", () => {
    const url = buildWhatsAppShareUrl({
      shopName: "Mobile Touch",
      invoiceNumber: "MT-0042",
      grandTotal: 1180,
      shareUrl: "https://example.com/bill/abc",
      customerMobile: "9876543210",
    });
    assert.ok(url.startsWith("https://wa.me/919876543210?text="));
    const decoded = decodeURIComponent(url.split("text=")[1]);
    assert.match(decoded, /Mobile Touch/);
    assert.match(decoded, /MT-0042/);
    assert.match(decoded, /https:\/\/example\.com\/bill\/abc/);
    assert.doesNotMatch(decoded, /Follow us on Instagram/);

    const urlWithIg = buildWhatsAppShareUrl({
      shopName: "Mobile Touch",
      invoiceNumber: "MT-0042",
      grandTotal: 1180,
      shareUrl: "https://example.com/bill/abc",
      customerMobile: "9876543210",
      instagramUrl: "https://www.instagram.com/mobiletouch",
    });
    const decodedIg = decodeURIComponent(urlWithIg.split("text=")[1]);
    const billPos = decodedIg.indexOf("https://example.com/bill/abc");
    const igPos = decodedIg.indexOf("https://www.instagram.com/mobiletouch");
    assert.ok(billPos > -1 && igPos > billPos);
    assert.match(decodedIg, /Follow us on Instagram: https:\/\/www\.instagram\.com\/mobiletouch/);
  });
});
