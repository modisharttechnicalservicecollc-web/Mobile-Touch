import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeEan13CheckDigit,
  isInternalBarcode,
  isValidEan13,
  renderBarcodeSvg,
} from "./ean13Svg.ts";

describe("ean13Svg local barcode helpers", () => {
  it("validates EAN-13 check digits and internal 2-prefix codes", () => {
    const check = computeEan13CheckDigit("200000000001");
    const code = `200000000001${check}`;
    assert.equal(isValidEan13(code), true);
    assert.equal(isInternalBarcode(code), true);
    assert.equal(isValidEan13(`200000000001${(check + 1) % 10}`), false);
    assert.equal(isInternalBarcode("8901234567890"), false);
  });

  it("renders local inline SVG without any external URLs", () => {
    const check = computeEan13CheckDigit("200000000001");
    const svg = renderBarcodeSvg(`200000000001${check}`);
    assert.match(svg, /^<svg /);
    assert.match(svg, /<rect /);
    assert.equal(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/.test(svg), false);
  });
});
