import { downloadXlsxWorkbook, type XlsxSheet } from "./accountingExport";
import { readXlsxSheetMatrix } from "./stockExcel";

export type ImportBranch = {
  id: string;
  branch_code: string;
  branch_name: string;
};

export type ParsedProductImportRow = {
  row_number: number;
  product_code: string;
  product_name: string;
  brand: string;
  model: string;
  category: string;
  barcode: string;
  selling_price: string;
  purchase_price: string;
  gst_rate: string;
  price_includes_gst: string;
  low_stock_level: string;
  opening_stocks: Record<string, string>;
};

export type EvaluatedProductImportRow = {
  row_number: number;
  action: "new" | "update" | "error";
  reason: string;
  unknown_category: boolean;
  product_code: string;
  product_name: string;
  brand: string;
  model: string;
  category: string;
  barcode: string;
  selling_price: number;
  purchase_price: number | null;
  gst_rate: number;
  price_includes_gst: boolean;
  low_stock_level: number;
  opening_stocks: Record<string, number>;
};

function stockColName(branchCode: string): string {
  const cleaned = String(branchCode || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  return `opening_stock_${cleaned}`;
}

export function downloadProductImportTemplate(
  branches: ImportBranch[],
  categories: Array<{ category_name: string }>
) {
  const stockHeaders = branches.map((b) => stockColName(b.branch_code));
  const sampleCategory = categories[0]?.category_name || "Accessories";

  const header = [
    "product_code",
    "product_name*",
    "brand",
    "model",
    "category*",
    "barcode",
    "selling_price*",
    "purchase_price",
    "gst_rate",
    "price_includes_gst",
    "low_stock_level",
    ...stockHeaders,
  ];

  const sampleRow = [
    "CAB-001",
    "USB-C Fast Cable 1m",
    "Anker",
    "PowerLine",
    sampleCategory,
    "",
    499,
    250,
    18,
    "Yes",
    5,
    ...branches.map(() => 0),
  ];

  const sheets: XlsxSheet[] = [
    {
      name: "Products Import",
      rows: [header, sampleRow],
    },
    {
      name: "Instructions",
      rows: [
        ["MOBILE TOUCH - PRODUCT EXCEL IMPORT"],
        ["1. Required columns: product_name*, category*, selling_price*."],
        ["2. product_code is optional (auto-generated for new products if blank)."],
        ["3. barcode is optional (if blank, an internal EAN-13 barcode starting with 2 is generated)."],
        ["4. gst_rate must be 0, 5, 12, 18, or 28 (default 18). price_includes_gst: Yes or No (default Yes)."],
        ["5. Opening stock columns match active branch codes (e.g. opening_stock_BR001)."],
        ["6. Maximum 2,000 rows per upload."],
      ],
    },
  ];

  downloadXlsxWorkbook(sheets, "Mobile_Touch_Products_Import_Template.xlsx");
}

function normalizeHeader(h: string): string {
  return String(h || "")
    .trim()
    .toLowerCase()
    .replace(/\*+$/, "")
    .replace(/\s+/g, "_");
}

export async function parseProductImportFile(
  file: File,
  branches: ImportBranch[]
): Promise<ParsedProductImportRow[]> {
  const matrix = await readXlsxSheetMatrix(file, "Products Import");
  if (!matrix || matrix.length < 2) {
    throw new Error("The Excel file has no product rows.");
  }

  const rawHeaders = (matrix[0] || []).map(normalizeHeader);
  const idxOf = (name: string) => rawHeaders.indexOf(name);

  const nameCol = idxOf("product_name");
  const catCol = idxOf("category");
  const priceCol = idxOf("selling_price");
  if (nameCol < 0 || catCol < 0 || priceCol < 0) {
    throw new Error(
      "Missing required columns (product_name*, category*, selling_price*). Use the downloadable template."
    );
  }

  const codeCol = idxOf("product_code");
  const brandCol = idxOf("brand");
  const modelCol = idxOf("model");
  const barcodeCol = idxOf("barcode");
  const purchaseCol = idxOf("purchase_price");
  const gstCol = idxOf("gst_rate");
  const inclCol = idxOf("price_includes_gst");
  const lowCol = idxOf("low_stock_level");

  const branchCols = branches
    .map((b) => ({
      branchCode: b.branch_code,
      colIndex: idxOf(stockColName(b.branch_code).toLowerCase()),
    }))
    .filter((x) => x.colIndex >= 0);

  const rows: ParsedProductImportRow[] = [];
  for (let i = 1; i < matrix.length; i += 1) {
    const row = matrix[i] || [];
    const hasAnyValue = row.some((cell) => String(cell ?? "").trim() !== "");
    if (!hasAnyValue) continue;

    const opening_stocks: Record<string, string> = {};
    for (const bc of branchCols) {
      const val = String(row[bc.colIndex] ?? "").trim();
      if (val !== "") {
        opening_stocks[bc.branchCode] = val;
      }
    }

    rows.push({
      row_number: i + 1,
      product_code: codeCol >= 0 ? String(row[codeCol] ?? "").trim() : "",
      product_name: String(row[nameCol] ?? "").trim(),
      brand: brandCol >= 0 ? String(row[brandCol] ?? "").trim() : "",
      model: modelCol >= 0 ? String(row[modelCol] ?? "").trim() : "",
      category: String(row[catCol] ?? "").trim(),
      barcode: barcodeCol >= 0 ? String(row[barcodeCol] ?? "").trim() : "",
      selling_price: String(row[priceCol] ?? "").trim(),
      purchase_price: purchaseCol >= 0 ? String(row[purchaseCol] ?? "").trim() : "",
      gst_rate: gstCol >= 0 ? String(row[gstCol] ?? "").trim() : "",
      price_includes_gst: inclCol >= 0 ? String(row[inclCol] ?? "").trim() : "",
      low_stock_level: lowCol >= 0 ? String(row[lowCol] ?? "").trim() : "",
      opening_stocks,
    });
  }

  if (rows.length > 2000) {
    throw new Error("A single import file can include at most 2,000 rows.");
  }

  return rows;
}

export function downloadImportErrorReport(errorRows: EvaluatedProductImportRow[]) {
  const header = [
    "Row #",
    "Product Code",
    "Product Name",
    "Barcode",
    "Category",
    "Selling Price",
    "Error Reason",
  ];
  const body = errorRows.map((r) => [
    r.row_number,
    r.product_code,
    r.product_name,
    r.barcode,
    r.category,
    r.selling_price,
    r.reason,
  ]);
  downloadXlsxWorkbook(
    [{ name: "Import Errors", rows: [header, ...body] }],
    "Mobile_Touch_Product_Import_Errors.xlsx"
  );
}
