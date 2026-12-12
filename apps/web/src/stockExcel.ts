import { downloadXlsxWorkbook, type XlsxSheet } from "./accountingExport";

export type StockTemplateProduct = {
  product_code: string;
  barcode: string | null;
  product_name: string;
  quantity: number;
};

export type StockUploadRow = {
  row_number: number;
  product_code: string;
  barcode: string;
  branch_code: string;
  quantity_to_add: string;
  reason: string;
};

export function downloadStockTemplate(branchCode: string, products: StockTemplateProduct[]) {
  const sheets: XlsxSheet[] = [
    {
      name: "Stock Upload",
      rows: [
        ["Product Code", "Barcode", "Product Name", "Branch Code", "Current Stock (Reference)", "Quantity to Add", "Reason (Optional)"],
        ...products.map((product) => [
          product.product_code,
          product.barcode || "",
          product.product_name,
          branchCode,
          product.quantity,
          "",
          "",
        ]),
      ],
    },
    {
      name: "Instructions",
      rows: [
        ["MOBILE TOUCH - BULK STOCK UPDATE"],
        ["1. Use the Stock Upload sheet and keep its column headings unchanged."],
        ["2. Enter a positive whole number in Quantity to Add for each product to update."],
        ["3. Stock is added to the current quantity. The Current Stock column is for reference only."],
        ["4. Keep Product Code, Barcode, and Branch Code unchanged."],
        ["5. Reason is optional. Blank quantity rows are ignored."],
        ["6. Upload the saved .xlsx file, review the preview, then confirm the stock update."],
        ["7. Maximum upload: 500 products. Duplicate product codes are not allowed."],
        [],
        ["Selected branch", branchCode],
      ],
    },
  ];
  downloadXlsxWorkbook(sheets, `Mobile_Touch_Stock_Update_${branchCode}.xlsx`);
}

type ZipEntry = { method: number; compressedSize: number; size: number; offset: number };

function u16(view: DataView, offset: number) {
  return view.getUint16(offset, true);
}

function u32(view: DataView, offset: number) {
  return view.getUint32(offset, true);
}

async function unzipXlsx(file: File) {
  if (file.size > 10 * 1024 * 1024) throw new Error("Excel files must be 10 MB or smaller.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset -= 1) {
    if (u32(view, offset) === 0x06054b50) { end = offset; break; }
  }
  if (end < 0) throw new Error("This file is not a valid Excel workbook.");
  const count = u16(view, end + 10);
  let cursor = u32(view, end + 16);
  const decoder = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  let totalExpandedSize = 0;
  for (let index = 0; index < count; index += 1) {
    if (u32(view, cursor) !== 0x02014b50) throw new Error("The Excel workbook could not be read.");
    const method = u16(view, cursor + 10);
    const compressedSize = u32(view, cursor + 20);
    const size = u32(view, cursor + 24);
    totalExpandedSize += size;
    if (totalExpandedSize > 25 * 1024 * 1024) throw new Error("The expanded Excel workbook is too large to read safely.");
    const nameLength = u16(view, cursor + 28);
    const extraLength = u16(view, cursor + 30);
    const commentLength = u16(view, cursor + 32);
    const localOffset = u32(view, cursor + 42);
    const name = decoder.decode(bytes.slice(cursor + 46, cursor + 46 + nameLength));
    entries.set(name, { method, compressedSize, size, offset: localOffset });
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  async function read(name: string) {
    const entry = entries.get(name);
    if (!entry) return null;
    const local = entry.offset;
    if (u32(view, local) !== 0x04034b50) throw new Error("The Excel workbook could not be read.");
    const dataStart = local + 30 + u16(view, local + 26) + u16(view, local + 28);
    const compressed = bytes.slice(dataStart, dataStart + entry.compressedSize);
    if (entry.method === 0) return decoder.decode(compressed);
    if (entry.method !== 8 || typeof DecompressionStream === "undefined") {
      throw new Error("This Excel compression format is not supported. Save the file as a standard .xlsx workbook and retry.");
    }
    try {
      const compressedBuffer = compressed.buffer.slice(compressed.byteOffset, compressed.byteOffset + compressed.byteLength) as ArrayBuffer;
      const stream = new Blob([compressedBuffer]).stream().pipeThrough(new DecompressionStream("deflate-raw" as CompressionFormat));
      const output = new Uint8Array(await new Response(stream).arrayBuffer());
      if (output.length !== entry.size) throw new Error("Invalid entry size");
      return decoder.decode(output);
    } catch {
      throw new Error("Unable to open this Excel workbook. Save it as a standard .xlsx file and retry.");
    }
  }
  return { read };
}

function parseXml(text: string, name: string) {
  const document = new DOMParser().parseFromString(text, "application/xml");
  if (document.querySelector("parsererror")) throw new Error(`The workbook ${name} could not be read.`);
  return document;
}

function columnIndex(reference: string) {
  const letters = reference.match(/^[A-Z]+/i)?.[0]?.toUpperCase() || "A";
  let value = 0;
  for (const letter of letters) value = value * 26 + letter.charCodeAt(0) - 64;
  return value - 1;
}

export async function parseStockUpload(file: File): Promise<StockUploadRow[]> {
  if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error("Please upload an Excel .xlsx file.");
  const zip = await unzipXlsx(file);
  const workbookText = await zip.read("xl/workbook.xml");
  const relsText = await zip.read("xl/_rels/workbook.xml.rels");
  if (!workbookText || !relsText) throw new Error("The workbook is missing its sheet information.");
  const workbook = parseXml(workbookText, "sheet information");
  const relationships = parseXml(relsText, "sheet links");
  const sheet = Array.from(workbook.getElementsByTagNameNS("*", "sheet"))
    .find((item) => item.getAttribute("name") === "Stock Upload")
    || workbook.getElementsByTagNameNS("*", "sheet").item(0);
  if (!sheet) throw new Error("The workbook does not contain a worksheet.");
  const relationshipId = sheet.getAttribute("r:id") || sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
  const relationship = Array.from(relationships.getElementsByTagNameNS("*", "Relationship"))
    .find((item) => item.getAttribute("Id") === relationshipId);
  if (!relationship) throw new Error("The stock worksheet could not be located.");
  const target = relationship.getAttribute("Target") || "";
  const sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
  const sheetText = await zip.read(sheetPath);
  if (!sheetText) throw new Error("The stock worksheet is empty or missing.");
  const worksheet = parseXml(sheetText, "stock worksheet");
  const sharedText = await zip.read("xl/sharedStrings.xml");
  const shared = sharedText
    ? Array.from(parseXml(sharedText, "shared strings").getElementsByTagNameNS("*", "si"))
      .map((item) => Array.from(item.getElementsByTagNameNS("*", "t")).map((node) => node.textContent || "").join(""))
    : [];
  const rows = Array.from(worksheet.getElementsByTagNameNS("*", "row"));
  const matrix = rows.map((row) => {
    const values: string[] = [];
    for (const cell of Array.from(row.getElementsByTagNameNS("*", "c"))) {
      const index = columnIndex(cell.getAttribute("r") || "A");
      const type = cell.getAttribute("t");
      let value: string;
      if (type === "inlineStr") value = Array.from(cell.getElementsByTagNameNS("*", "t")).map((node) => node.textContent || "").join("");
      else {
        const raw = cell.getElementsByTagNameNS("*", "v").item(0)?.textContent || "";
        value = type === "s" ? shared[Number(raw)] || "" : raw;
      }
      values[index] = value;
    }
    return values;
  });
  const headers = (matrix[0] || []).map((value) => value.trim().toLowerCase());
  const required = ["product code", "barcode", "branch code", "quantity to add", "reason (optional)"];
  const positions = required.map((header) => headers.indexOf(header));
  if (positions.some((position) => position < 0)) {
    throw new Error("Required columns are missing. Download and use the Mobile Touch stock template.");
  }
  const [productColumn, barcodeColumn, branchColumn, quantityColumn, reasonColumn] = positions;
  return matrix.slice(1).flatMap((row, index) => {
    const quantity = String(row[quantityColumn] || "").trim();
    if (!quantity) return [];
    return [{
      row_number: index + 2,
      product_code: String(row[productColumn] || "").trim(),
      barcode: String(row[barcodeColumn] || "").trim(),
      branch_code: String(row[branchColumn] || "").trim(),
      quantity_to_add: quantity,
      reason: String(row[reasonColumn] || "").trim(),
    }];
  });
}
