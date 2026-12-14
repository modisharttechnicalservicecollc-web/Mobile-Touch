const L_CODES = [
  "0001101", "0011001", "0010011", "0111101", "0100011",
  "0110001", "0101111", "0111011", "0110111", "0001011",
];
const G_CODES = [
  "0100111", "0110011", "0011011", "0100001", "0011101",
  "0111001", "0000101", "0010001", "0001001", "0010111",
];
const R_CODES = [
  "1110010", "1100110", "1101100", "1000010", "1011100",
  "1001110", "1010000", "1000100", "1001000", "1110100",
];
const PARITY_PATTERNS = [
  "LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG",
  "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL",
];

export function computeEan13CheckDigit(body12: string): number {
  const digits = body12.replace(/\D/g, "");
  if (digits.length !== 12) return 0;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = Number(digits[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(code: string): boolean {
  const s = String(code || "").trim();
  if (!/^\d{13}$/.test(s)) return false;
  return Number(s[12]) === computeEan13CheckDigit(s.slice(0, 12));
}

export function isInternalBarcode(code: string | null | undefined): boolean {
  return /^2\d{12}$/.test(String(code || "").trim());
}

export function encodeEan13Bits(code: string): string | null {
  const s = String(code || "").trim();
  if (!isValidEan13(s)) return null;
  const first = Number(s[0]);
  const pattern = PARITY_PATTERNS[first];
  let bits = "101"; // Start guard
  for (let i = 1; i <= 6; i += 1) {
    const d = Number(s[i]);
    bits += pattern[i - 1] === "L" ? L_CODES[d] : G_CODES[d];
  }
  bits += "01010"; // Center guard
  for (let i = 7; i <= 12; i += 1) {
    const d = Number(s[i]);
    bits += R_CODES[d];
  }
  bits += "101"; // End guard
  return bits;
}

function encodeFallbackBits(code: string): string {
  // Deterministic Code-style binary bar pattern for non-EAN13 manufacturer barcodes
  const text = String(code || "").trim() || "0";
  let bits = "1010";
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    const b = c.toString(2).padStart(8, "0");
    for (let j = 0; j < 8; j += 1) {
      bits += b[j] === "1" ? "110" : "100";
    }
    bits += "0";
  }
  bits += "101";
  return bits;
}

export function renderBarcodeSvg(
  value: string,
  options?: { height?: number; barWidth?: number; showText?: boolean }
): string {
  const text = String(value || "").trim();
  if (!text) return "";
  const height = options?.height ?? 34;
  const barWidth = options?.barWidth ?? 1.4;
  const showText = options?.showText ?? true;

  const bits = encodeEan13Bits(text) || encodeFallbackBits(text);
  const quiet = 6;
  const width = Math.ceil((bits.length + quiet * 2) * barWidth);
  const totalHeight = showText ? height + 11 : height;

  const rects: string[] = [];
  let runStart = -1;
  for (let i = 0; i <= bits.length; i += 1) {
    const isOne = i < bits.length && bits[i] === "1";
    if (isOne && runStart < 0) {
      runStart = i;
    } else if (!isOne && runStart >= 0) {
      const x = ((runStart + quiet) * barWidth).toFixed(2);
      const w = ((i - runStart) * barWidth).toFixed(2);
      rects.push(`<rect x="${x}" y="0" width="${w}" height="${height}" fill="#000"/>`);
      runStart = -1;
    }
  }

  const escapedText = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${totalHeight}" width="100%" height="${totalHeight}" style="display:block;max-width:100%;background:#fff;">${rects.join("")}${
    showText
      ? `<text x="${(width / 2).toFixed(1)}" y="${height + 9}" text-anchor="middle" font-family="monospace" font-size="9" fill="#000">${escapedText}</text>`
      : ""
  }</svg>`;
}
