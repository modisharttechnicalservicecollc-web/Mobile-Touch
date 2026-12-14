function computeEan13CheckDigit(body12) {
  const digits = String(body12 || "").replace(/\D/g, "");
  if (digits.length !== 12) {
    throw new Error("EAN-13 body must be exactly 12 digits.");
  }
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = Number(digits[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return (10 - (sum % 10)) % 10;
}

function formatInternalEan13(seqNum) {
  const n = Number(seqNum);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 99999999999) {
    throw new Error("Sequence number out of range for internal EAN-13.");
  }
  const body12 = `2${String(n).padStart(11, "0")}`;
  return `${body12}${computeEan13CheckDigit(body12)}`;
}

function isValidEan13(code) {
  const s = String(code || "").trim();
  if (!/^\d{13}$/.test(s)) return false;
  return Number(s[12]) === computeEan13CheckDigit(s.slice(0, 12));
}

function isInternalBarcode(code) {
  return /^2\d{12}$/.test(String(code || "").trim());
}

async function nextInternalEan13(supabaseAdmin) {
  try {
    const { data, error } = await supabaseAdmin.rpc("generate_internal_ean13");
    if (!error && typeof data === "string" && /^\d{13}$/.test(data)) {
      return data;
    }
  } catch {
    // Fallback if RPC is not yet migrated or mocked
  }

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const rand11 = Math.floor(10000000000 + Math.random() * 89999999999);
    const candidate = formatInternalEan13(rand11);
    const { data: existing } = await supabaseAdmin
      .from("products")
      .select("id")
      .eq("barcode", candidate)
      .maybeSingle();
    if (!existing) return candidate;
  }
  throw new Error("Unable to generate a unique internal barcode.");
}

module.exports = {
  computeEan13CheckDigit,
  formatInternalEan13,
  isValidEan13,
  isInternalBarcode,
  nextInternalEan13,
};
