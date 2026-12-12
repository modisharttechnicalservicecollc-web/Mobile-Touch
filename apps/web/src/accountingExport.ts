export type AccountingExportBranch = {
  branch_id: string;
  branch_code: string;
  branch_name: string;
  is_active: boolean;
  completed_bills: number;
  cancelled_bills: number;
  sales_total: number;
  expenses_total: number;
  pre_cost_balance: number;
};

export type AccountingExportCategory = {
  category_id: string | null;
  category_name: string;
  total: number;
  count: number;
};

export type AccountingExportReport = {
  summary: {
    completed_sales: number;
    completed_bills: number;
    cancelled_bills: number;
    expenses: number;
    pre_cost_balance: number;
  };
  branches: AccountingExportBranch[];
  expense_categories: AccountingExportCategory[];
};

export type AccountingExportFilters = {
  from: string;
  to: string;
  branchLabel: string;
};

export type XlsxCell = string | number;
export type XlsxSheet = { name: string; rows: XlsxCell[][] };
type SheetCell = XlsxCell;
type Sheet = XlsxSheet;

const currency = (value: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 2,
}).format(Number(value) || 0);

function stripInvalidXmlControlChars(value: string) {
  return Array.from(value)
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 32 || code === 9 || code === 10 || code === 13;
    })
    .join("");
}

function xmlEscape(value: string) {
  return stripInvalidXmlControlChars(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function columnName(index: number) {
  let result = "";
  let value = index + 1;
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function worksheetXml(rows: SheetCell[][]) {
  const xmlRows = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const reference = `${columnName(columnIndex)}${rowIndex + 1}`;
      if (typeof value === "number" && Number.isFinite(value)) {
      return `<c r="${reference}"${rowIndex === 0 ? ' s="1"' : ""}><v>${value}</v></c>`;
      }
      return `<c r="${reference}" t="inlineStr"${rowIndex === 0 ? ' s="1"' : ""}><is><t xml:space="preserve">${xmlEscape(String(value ?? ""))}</t></is></c>`;
    }).join("");
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetData>${xmlRows}</sheetData></worksheet>`;
}

function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u16(target: number[], value: number) {
  target.push(value & 0xff, (value >>> 8) & 0xff);
}

function u32(target: number[], value: number) {
  target.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
}

function concat(parts: Uint8Array[]) {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function zipStore(files: Array<{ name: string; content: string }>) {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const contentBytes = encoder.encode(file.content);
    const crc = crc32(contentBytes);
    const local: number[] = [];
    u32(local, 0x04034b50); u16(local, 20); u16(local, 0x0800); u16(local, 0);
    u16(local, dosTime); u16(local, dosDate); u32(local, crc);
    u32(local, contentBytes.length); u32(local, contentBytes.length);
    u16(local, nameBytes.length); u16(local, 0);
    const localHeader = new Uint8Array(local);
    localParts.push(localHeader, nameBytes, contentBytes);

    const central: number[] = [];
    u32(central, 0x02014b50); u16(central, 20); u16(central, 20); u16(central, 0x0800); u16(central, 0);
    u16(central, dosTime); u16(central, dosDate); u32(central, crc);
    u32(central, contentBytes.length); u32(central, contentBytes.length);
    u16(central, nameBytes.length); u16(central, 0); u16(central, 0);
    u16(central, 0); u16(central, 0); u32(central, 0); u32(central, offset);
    centralParts.push(new Uint8Array(central), nameBytes);
    offset += localHeader.length + nameBytes.length + contentBytes.length;
  }

  const centralDirectory = concat(centralParts);
  const end: number[] = [];
  u32(end, 0x06054b50); u16(end, 0); u16(end, 0);
  u16(end, files.length); u16(end, files.length);
  u32(end, centralDirectory.length); u32(end, offset); u16(end, 0);
  return concat([...localParts, centralDirectory, new Uint8Array(end)]);
}

function buildSheets(report: AccountingExportReport, filters: AccountingExportFilters): Sheet[] {
  return [
    {
      name: "Summary",
      rows: [
        ["Mobile Touch Accounting Report"],
        ["Report period", `${filters.from} to ${filters.to}`],
        ["Branch filter", filters.branchLabel],
        [],
        ["Metric", "Value"],
        ["Completed sales", report.summary.completed_sales],
        ["Recorded expenses", report.summary.expenses],
        ["Profit / loss (sales - expenses)", report.summary.pre_cost_balance],
        ["Completed bills", report.summary.completed_bills],
        ["Cancelled bills", report.summary.cancelled_bills],
        [],
        ["Note", "Product purchase costs are not included because they are not yet linked to sale records."],
      ],
    },
    {
      name: "Branch Summary",
      rows: [
        ["Branch code", "Branch", "Status", "Completed bills", "Cancelled bills", "Sales (INR)", "Expenses (INR)", "Profit / loss before product cost (INR)"],
        ...report.branches.map((branch) => [
          branch.branch_code,
          branch.branch_name,
          branch.is_active ? "Active" : "Inactive",
          branch.completed_bills,
          branch.cancelled_bills,
          branch.sales_total,
          branch.expenses_total,
          branch.pre_cost_balance,
        ]),
      ],
    },
    {
      name: "Expense Categories",
      rows: [
        ["Category", "Entries", "Total (INR)"],
        ...report.expense_categories.map((category) => [category.category_name, category.count, category.total]),
      ],
    },
  ];
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function filenamePeriod(filters: AccountingExportFilters) {
  return `${filters.from}_to_${filters.to}`;
}

export function downloadXlsxWorkbook(sheets: XlsxSheet[], filename: string) {
  const files = [
    {
      name: "[Content_Types].xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    },
    { name: "_rels/.rels", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sheet, index) => `<sheet name="${xmlEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF243E70"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFDCE5F0"/></left><right style="thin"><color rgb="FFDCE5F0"/></right><top style="thin"><color rgb="FFDCE5F0"/></top><bottom style="thin"><color rgb="FFDCE5F0"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` },
    ...sheets.map((sheet, index) => ({ name: `xl/worksheets/sheet${index + 1}.xml`, content: worksheetXml(sheet.rows) })),
  ];

  const workbook = zipStore(files);
  const blob = new Blob([workbook], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  triggerDownload(blob, filename);
}

export function downloadAccountingExcel(report: AccountingExportReport, filters: AccountingExportFilters) {
  downloadXlsxWorkbook(buildSheets(report, filters), `Mobile_Touch_Accounting_${filenamePeriod(filters)}.xlsx`);
}

function htmlEscape(value: unknown) {
  return xmlEscape(String(value ?? ""));
}

export function printAccountingPdf(report: AccountingExportReport, filters: AccountingExportFilters) {
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    throw new Error("Your browser blocked the report window. Allow pop-ups for this app and try again.");
  }

  const branchRows = report.branches.map((branch) => `<tr><td>${htmlEscape(branch.branch_name)}<small>${htmlEscape(branch.branch_code)}</small></td><td>${branch.completed_bills}</td><td>${branch.cancelled_bills}</td><td>${currency(branch.sales_total)}</td><td>${currency(branch.expenses_total)}</td><td>${currency(branch.pre_cost_balance)}</td></tr>`).join("");
  const categoryRows = report.expense_categories.map((category) => `<tr><td>${htmlEscape(category.category_name)}</td><td>${category.count}</td><td>${currency(category.total)}</td></tr>`).join("");
  const categoryBody = categoryRows || `<tr><td colspan="3">No recorded expenses for this period.</td></tr>`;
  const branchBody = branchRows || `<tr><td colspan="6">No accounting activity for this period.</td></tr>`;

  printWindow.document.open();
  printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Mobile Touch Accounting Report</title><style>
    @page{size:A4 landscape;margin:14mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#172033;margin:0}h1{font-size:22px;margin:0 0 5px}h2{font-size:15px;margin:0 0 5px}.muted{color:#64748b;margin:0}.meta{display:flex;justify-content:space-between;margin:18px 0}.cards{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin:16px 0 22px}.card{border:1px solid #dbe3ed;border-radius:7px;padding:12px}.card span{display:block;color:#64748b;font-size:10px;margin-bottom:8px}.card strong{font-size:15px}table{width:100%;border-collapse:collapse;margin:10px 0 20px}th,td{text-align:left;padding:8px;border-bottom:1px solid #dce2ea}th{background:#f3f6fa;color:#475569}td small{display:block;color:#64748b;margin-top:3px}.note{border:1px solid #e7d8ac;background:#fff9eb;color:#705719;padding:10px;border-radius:6px;line-height:1.5}.section{margin-top:20px}.no-print{margin-bottom:15px;padding:9px 14px;background:#243e70;color:white;border:0;border-radius:5px;cursor:pointer}@media print{.no-print{display:none}}
    </style></head><body><button class="no-print" onclick="window.print()">Print / Save as PDF</button><h1>Mobile Touch Accounting Report</h1><p class="muted">Sales and recorded expenses summary</p><div class="meta"><span><strong>Period:</strong> ${htmlEscape(filters.from)} to ${htmlEscape(filters.to)}</span><span><strong>Branch:</strong> ${htmlEscape(filters.branchLabel)}</span></div><div class="cards"><div class="card"><span>Completed Sales</span><strong>${currency(report.summary.completed_sales)}</strong></div><div class="card"><span>Recorded Expenses</span><strong>${currency(report.summary.expenses)}</strong></div><div class="card"><span>Profit / Loss*</span><strong>${currency(report.summary.pre_cost_balance)}</strong></div><div class="card"><span>Completed Bills</span><strong>${report.summary.completed_bills}</strong></div><div class="card"><span>Cancelled Bills</span><strong>${report.summary.cancelled_bills}</strong></div></div><section class="section"><h2>Branch Summary</h2><table><thead><tr><th>Branch</th><th>Completed Bills</th><th>Cancelled Bills</th><th>Sales</th><th>Expenses</th><th>Profit / Loss*</th></tr></thead><tbody>${branchBody}</tbody></table></section><section class="section"><h2>Expenses by Category</h2><table><thead><tr><th>Category</th><th>Entries</th><th>Total</th></tr></thead><tbody>${categoryBody}</tbody></table></section><p class="note"><strong>*Current formula:</strong> Profit / Loss = completed sales minus recorded expenses. Product purchase costs are not included because they are not yet linked to sale records.</p></body></html>`);
  printWindow.document.close();
  window.setTimeout(() => {
    printWindow.focus();
    printWindow.print();
  }, 250);
}

export function accountingFilterLabel(branchName: string, branchCode: string) {
  return branchName ? `${branchName} (${branchCode})` : "All branches";
}

